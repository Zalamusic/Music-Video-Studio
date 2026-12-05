// Variable owner qualification never uses the legacy unscoped model request.
// Worker: reuse exact receipt-bound picture, review local/trusted evidence.
// Optional named operator: request a separately scoped sampled opinion. The
// worker never calls that port, and sampled opinions never qualify a shot.
import {footageBoundaryAbsence,footageDimensions,validFootageQualityPolicy} from './intelligence/oacaa/footage-quality-policy.mjs';
import {compareContinuityMedia} from './intelligence/oacaa/continuity-media.mjs';
import {normalizeContinuityIntent,writeContinuityState} from './intelligence/oacaa/continuity-state.mjs';
import {createShotEvidenceConsensus} from './intelligence/oacaa/shot-evidence-consensus.mjs';
import {createShotSemanticQa} from './intelligence/oacaa/live-shot-semantic-qa.mjs';
import {collectMediaEvidence} from './intelligence/oacaa/media-evidence.mjs';
import {requireVariableRenderSnapshot,variableCorrectionNotes} from './customer-variable-production.mjs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {mkdir,mkdtemp,lstat,realpath,open,chmod,link,rm,copyFile} from 'node:fs/promises';
import {fingerprint,sha256,stageId,supportedKeys} from './intelligence/oacaa/canonical.mjs';

const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const receipt=x=>typeof x==='string'&&/^(minimax:max:|kling:|ltx:)[A-Za-z0-9_-]{1,160}$/.test(x);
const modes=['reference-pair','temporal-pair'], bytesLimit=120*1024*1024, jsonLimit=8192;
const hold=()=>Object.assign(Error('Variable production is waiting for exact private footage quality approval.'),{code:'OBIN_VARIABLE_QA_WAITING'});
const exists=e=>{if(e.code!=='EEXIST')throw e;};
const missing=e=>{if(e.code!=='ENOENT')throw e;return null;};
const safePrivate=(root,file)=>typeof file==='string'&&file.startsWith(root+path.sep)&&path.resolve(file)===file;
const sameStat=(a,b)=>['dev','ino','nlink','size','mtimeNs','ctimeNs'].every(k=>a[k]===b[k]);
async function directory(root,parts){
 let p=root;
 for(const part of ['.',...parts]){
  p=path.join(p,part);
  if(part!=='.')await mkdir(p,{recursive:false,mode:0o700}).catch(exists);
  const s=await lstat(p);
  if(await realpath(p)!==p||!s.isDirectory()||(s.mode&0o077)!==0)throw Error('Unsafe variable quality directory');
 }
 return p;
}
async function checked(file,{json=false}={}){
 if(await realpath(file)!==file)throw Error('Unsafe variable quality file');
 const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=await f.stat({bigint:true}),max=json?jsonLimit:bytesLimit;
  if(!st.isFile()||st.nlink!==1n||(st.mode&0o077n)!==0n||st.size<1n||st.size>BigInt(max))throw Error('Unsafe variable quality file');
  let result;
  if(json){
   const bytes=Buffer.alloc(max+1),{bytesRead}=await f.read(bytes,0,max+1,0);
   if(bytesRead>max||BigInt(bytesRead)!==st.size)throw Error('Unsafe variable quality packet');
   result=JSON.parse(bytes.subarray(0,bytesRead).toString('utf8'));
  }else{
   const h=createHash('sha256');
   for await(const x of f.createReadStream({autoClose:false}))h.update(x);
   result=h.digest('hex');
  }
  if(!sameStat(st,await f.stat({bigint:true}))||!sameStat(st,await lstat(file,{bigint:true})))throw Error('Variable evidence changed during review');
  return result;
 }finally{await f.close();}
}
async function writeOnce(folder,name,value){
 const dest=path.join(folder,name),tmp=await mkdtemp(path.join(folder,'packet-'));
 try{
  const file=path.join(tmp,'packet.json'),f=await open(file,'wx',0o600);
  try{await f.writeFile(JSON.stringify(value,null,2));await f.sync();}finally{await f.close();}
  // Do not replace a prior receipt, ticket, or candidate, including after restart.
  await link(file,dest).catch(exists);
 }finally{await rm(tmp,{recursive:true,force:true});}
 return checked(dest,{json:true});
}
export const variableQualityDimensions=Object.freeze(['identity','wardrobe','environment','camera','human-motion','background-purpose','physical-interaction','original-score','editorial']);
export const fixedOwnerFootageSnapshotKind='obin-fixed-owner-footage-v1';
function assertFixedQualityOnly(snapshot){
 const {reviewDigest,...body}=snapshot??{};
 if(body.kind!==fixedOwnerFootageSnapshotKind||!supportedKeys(body,['kind','shots'])||!sha256(reviewDigest)||fingerprint(body)!==reviewDigest||
  !Array.isArray(body.shots)||body.shots.length<1||body.shots.length>72||new Set(body.shots.map(x=>x?.id)).size!==body.shots.length||
  body.shots.some((x,i)=>!supportedKeys(x,['id','renderKey','continuity','footageQuality'])||typeof x.id!=='string'||
   !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x.id)||!sha256(x.renderKey)||
   x.footageQuality?.expectedLeadCount!==1||!validFootageQualityPolicy(x.footageQuality,body.shots[i-1]?.footageQuality)||
   (x.continuity!==undefined&&(x.continuity?.sceneId!==x.id||fingerprint(normalizeContinuityIntent(x.continuity))!==fingerprint(x.continuity)||
    (i?x.continuity.mode==='opening'||x.continuity.previousSceneId!==body.shots[i-1].id:x.continuity.mode!=='opening')))))
  throw Error('Unbound fixed-grid owner footage qualification');
}
export function createVariableQuality({root,adapter,clock=Date.now,inspectors=[],semanticReview,qualityOnlySnapshot=false}={}){
 if(!path.isAbsolute(root||'')||path.resolve(root)!==root||typeof adapter?.download!=='function')throw Error('Private variable quality tools required');
 if(typeof qualityOnlySnapshot!=='boolean'||qualityOnlySnapshot&&semanticReview!==undefined)throw Error('Fixed owner footage QA supports private local and exact qualified inspector evidence only');
 if(semanticReview!==undefined&&(!supportedKeys(semanticReview,['coordinator','ledger','authorize'])||
  typeof semanticReview.authorize!=='function'||!semanticReview.ledger||!semanticReview.coordinator))
  throw Error('Semantic review requires separately scoped operator authority and reasoning budget');
 const consensus=createShotEvidenceConsensus({inspectors,clock});
 function context(job,clip){
  if(qualityOnlySnapshot){
   assertFixedQualityOnly(job?.oacaaVariable);
   if(job.oacaaVariable.shots.length!==job.clips?.length||job.oacaaVariable.shots[clip.number-1]?.renderKey!==clip.variableRenderKey)
    throw Error('Unbound fixed-grid owner clip');
  }else if(job?.oacaaVariable?.kind===fixedOwnerFootageSnapshotKind)throw Error('Fixed owner QA is not a variable dispatch snapshot');
  if(!uuid(job.id)||!uuid(job.variableOrder?.id)||!receipt(clip.pilotId)||!sha256(clip.variableRenderKey)||
     !sha256(job.oacaaVariable?.reviewDigest)||!Number.isSafeInteger(clip.number)||clip.number<1||clip.number>72)
   throw Error('Unknown variable shot quality scope');
  const matches=job.clips?.filter(x=>x.number===clip.number);
  const stored=matches?.[0];
  if(matches?.length!==1||['pilotId','variableRenderKey','engine','startSeconds','durationSeconds'].some(k=>stored[k]!==clip[k])||
   stored.intelligence?.singing!==clip.intelligence?.singing)throw Error('Shot quality candidate changed');
  return {jobId:job.id,orderId:job.variableOrder.id,reviewDigest:job.oacaaVariable.reviewDigest,shot:clip.number,
   renderKey:clip.variableRenderKey,receipt:clip.pilotId};
 }
 async function shotFolder(job,clip){
  const x=context(job,clip);return directory(root,['oacaa-variable-footage',x.jobId,fingerprint(x)]);
 }
 function specFor(clip,file,assetDigest){
  const duration=Math.round(clip.durationSeconds*1000);
  if(!safePrivate(root,file)||path.extname(file).toLowerCase()!=='.mp4'||!Number.isSafeInteger(duration)||
   duration<2000||duration>10000||!sha256(assetDigest))throw Error('Shot needs bounded local MP4 evidence');
  return {id:'candidate',path:file,kind:'video',expectedSha256:assetDigest,expectedDurationMs:duration};
 }
 async function confirmLocal(file,clip,job,assetDigest){
  const spec=specFor(clip,file,assetDigest);
  const duration=spec.expectedDurationMs;
  const proof=await collectMediaEvidence({root,assets:[{...spec,timestampMs:[Math.round(duration*.2),Math.round(duration*.76)]}]});
  const row=proof.assets[0],v=row?.observed?.video;
  if(row?.sha256!==assetDigest||!v||!Number.isFinite(v.fps)||v.fps<1||v.fps>240||
   !Number.isSafeInteger(v.width)||!Number.isSafeInteger(v.height)||v.width<16||v.height<16||
   row.observed.frames.length!==2||row.observed.frames[1].observedMs<=row.observed.frames[0].observedMs)
   throw Error('Variable candidate does not meet local duration and sample checks');
  return {kind:'exact-local-candidate-decode',fileHash:assetDigest,durationMs:row.durationMs,width:v.width,height:v.height,
   observedMs:row.observed.frames.map(x=>x.observedMs),retainedCoverage:'two-local-samples-no-semantic-proof',semanticQualityVerified:false};
 }
 function requiredFor(clip){
  return clip.intelligence?.singing?[...variableQualityDimensions,'artist-lip-sync']:variableQualityDimensions;
 }
 function policyFor(job,clip){
  const s=job.oacaaVariable?.shots?.[clip.number-1];
  if(s?.footageQuality===undefined)return null;
  if(s.renderKey!==clip.variableRenderKey)throw hold();
  if(!qualityOnlySnapshot)requireVariableRenderSnapshot(job.oacaaVariable);
  return s.footageQuality;
 }
 function fullRequest(x,clip,assetDigest,policy){
  const required=[...requiredFor(clip),...footageDimensions(policy)];
  const binding=policy?{footagePolicyDigest:fingerprint(policy)}:{};
  const requestDigest=fingerprint({...x,assetDigest,required,...binding});
  return {version:1,requestDigest,assetDigest,required,...x,...binding};
 }
 async function ensureExactCopy(file,cached,assetDigest){
  if(!safePrivate(root,file)||await checked(file)!==assetDigest||await checked(cached)!==assetDigest)throw hold();
 }
 async function prepareAdvisory(job,clip,mode,operation){
  if(!semanticReview||!modes.includes(mode)||!stageId(job.variableOrder?.userId))throw Error('Private sampled review is unavailable');
  const x=context(job,clip),scope={tenantId:job.variableOrder.userId,projectId:job.id};
  if(await semanticReview.authorize({scope,job,clip,mode,phase:operation})!==true)throw Error('Sampled footage review scope is not authorized');
  const snapshot=requireVariableRenderSnapshot(job.oacaaVariable),shot=snapshot.shots[clip.number-1];
  if(shot?.renderKey!==clip.variableRenderKey)throw Error('Approved snapshot does not bind this shot');
  const folder=await shotFolder(job,clip),cached=path.join(folder,'render.mp4'),assetDigest=await checked(cached);
  const policy=policyFor(job,clip),request=fullRequest(x,clip,assetDigest,policy),video=specFor(clip,cached,assetDigest);
  const paths=job.photoPaths?.length?job.photoPaths:[job.photoPath];
  const refIndex=shot.frame??shot.refIndices[0];
  const refId='ref-'+(refIndex+1);
  const reference={id:refId,path:paths[refIndex],kind:'reference',expectedSha256:snapshot.mediaProof.references[refIndex]};
  if(!safePrivate(root,reference.path)||!sha256(reference.expectedSha256))throw Error('Missing exact approved shot reference');
  const mediaEvidence=await collectMediaEvidence({root,assets:[{...video,timestampMs:[Math.round(shot.sourceMs*.5)]},
   ...(mode==='reference-pair'?[reference]:[])]});
  const prepared={qualificationOnly:true,paidGenerationAllowed:false,approvalDigest:request.requestDigest,
   footageReview:{status:'owner-review-required',timelineFingerprint:snapshot.timelineFingerprint},mediaEvidence,
   executive:{stagingOnly:true,dispatchAllowed:false,checkpoint:{revisionDigest:snapshot.reviewDigest},
    contract:{kind:'oacaa-variable-timeline',sendAllowed:false,contractFingerprint:snapshot.timelineFingerprint,
     shots:[{id:shot.id,renderKey:shot.renderKey,referenceIds:[refId],firstFrameReferenceId:refId,trimInMs:0,
      startMs:shot.startMs,endMs:shot.endMs,lipSync:shot.singing?'isolated-vocal':'none'}]},
    preview:{plan:{scenes:[{id:shot.id,camera:clip.intelligence?.cinematography,extras:clip.intelligence?.blocking?.extras??[],
      ...(policy?{maximumLeadInstances:policy.expectedLeadCount}: {})}]},
      planningInput:{references:[{id:refId,privateFingerprint:reference.expectedSha256}]}}}};
  const input={planning:{order:{plan:{photoPaths:paths}}},assets:[video],
   observedShots:[{assetId:video.id,shotId:shot.id,expectedSha256:assetDigest}]};
  const qa=createShotSemanticQa({root,coordinator:semanticReview.coordinator,ledger:semanticReview.ledger,
   authorize:q=>q.scope===scope&&q.prepared===prepared&&q.input===input&&q.shotId===shot.id&&q.mode===mode&&q.phase===operation});
  return {qa,args:{scope,prepared,input,shotId:shot.id,mode},folder,request,cached,assetDigest};
 }
 async function activeSampledConcerns(folder,requestDigest,assetDigest){
  const advisories=await Promise.all(modes.map(async mode=>{
   const row=await checked(path.join(folder,'first-sampled-concern-'+mode+'.json'),{json:true}).catch(missing);
   if(row&&(row.requestDigest!==requestDigest||row.assetDigest!==assetDigest||row.mode!==mode||row.sampledOnly!==true||
    !Array.isArray(row.concerns)||!row.concerns.length))throw hold();
   return row;
  }));
  return advisories.filter(Boolean);
 }
 async function retain(job,c){
   const folder=await shotFolder(job,c),cached=path.join(folder,'render.mp4');
   let proof=await checked(cached).catch(missing);
   if(!proof){
    const tmp=await mkdtemp(path.join(folder,'new-'));
    try{
     const f=path.join(tmp,'download.mp4');
     await adapter.download(c.pilotId,f);
     if(await realpath(f)!==f||!(await lstat(f)).isFile())throw Error('Unverified private footage');
     await chmod(f,0o600);
     const h=await checked(f);
     if(!sha256(h))throw Error('Unverified private footage');
     await link(f,cached).catch(exists);
    }finally{await rm(tmp,{recursive:true,force:true});}
    proof=await checked(cached);
   }
   return {folder,cached,proof};
 }
 async function checkBoundary(job,clip,{folder,cached,proof}){
   const index=clip.number-1,shot=job.oacaaVariable?.shots?.[index],prior=job.clips[index-1]??null;
   const intended=shot?.continuity??normalizeContinuityIntent({mode:prior?'cut':'opening',
    sceneId:shot?.id??'shot-'+clip.number,...(prior?{previousSceneId:job.oacaaVariable?.shots?.[index-1]?.id??'shot-'+index}:{})});
   const current={renderKey:clip.variableRenderKey,receipt:clip.pilotId,assetDigest:proof};
   let previous=null,priorFile=null,observed=null;
   if(prior){
    const priorFolder=await shotFolder(job,prior);
    priorFile=path.join(priorFolder,'render.mp4');
    previous={renderKey:prior.variableRenderKey,receipt:prior.pilotId,assetDigest:await checked(priorFile)};
    const name='continuity-observation-'+fingerprint({current,previous,mode:intended.mode})+'.json';
    observed=await checked(path.join(folder,name),{json:true}).catch(missing);
    if(!observed){
     const result=await compareContinuityMedia({previousFile:priorFile,currentFile:cached,
      previousDurationMs:Math.round(prior.durationSeconds*1000),currentDurationMs:Math.round(clip.durationSeconds*1000),
      previousDigest:previous.assetDigest,currentDigest:current.assetDigest,mode:intended.mode});
     observed=await writeOnce(folder,name,result);
    }
    if(observed.previousDigest!==previous.assetDigest||observed.currentDigest!==proof||observed.mode!==intended.mode)throw hold();
   }
   const state=await writeContinuityState({root,jobId:job.id,shotNumber:clip.number,reviewDigest:job.oacaaVariable.reviewDigest,
    intended,current,previous,observed});
   return {state,priorFile};
 }
 const prepare=job=>({
  async download(pilotId,dest){
   const matches=job.clips.filter(x=>x.pilotId===pilotId),c=matches[0];
   if(matches.length!==1||!safePrivate(root,dest))throw Error('Unbound variable footage receipt');
   const {cached,proof}=await retain(job,c);
   await copyFile(cached,dest,constants.COPYFILE_EXCL);
   await chmod(dest,0o600);
   await ensureExactCopy(dest,cached,proof);
   return dest;
  },
  async prepareSampledReview({clip,mode}={}){
   const p=await prepareAdvisory(job,clip,mode,'prepare');
   return p.qa.prepare(p.args);
  },
  async reviewSamples({clip,mode,approvalId,approvedDigest}={}){
   const p=await prepareAdvisory(job,clip,mode,'review');
   const opinion=await p.qa.review({...p.args,approvalId,approvedDigest});
   await ensureExactCopy(p.cached,p.cached,p.assetDigest);
   const concerns=opinion.checks.filter(x=>x.status==='model-concern').map(x=>x.dimension);
   const receipt={version:1,requestDigest:p.request.requestDigest,assetDigest:p.assetDigest,mode,
    opinionStatus:opinion.providerStatus,sampledOnly:true,concerns};
   if(opinion.providerStatus==='accepted'){
    const saved=await writeOnce(p.folder,'sampled-'+mode+'-'+fingerprint(receipt)+'.json',receipt);
    if(fingerprint(saved)!==fingerprint(receipt))throw hold();
    // An exact earlier concern remains visible even after a favorable
    // advisory; a later concern is not hidden by an earlier abstention.
    if(concerns.length)await writeOnce(p.folder,'first-sampled-concern-'+mode+'.json',receipt);
   }
   const pending=await activeSampledConcerns(p.folder,p.request.requestDigest,p.assetDigest);
   return {...opinion,sampledConcernDigest:pending.length?fingerprint(pending):null};
  },
  async reviewQuality({file,clip}){
   const folder=await shotFolder(job,clip),x=context(job,clip),cached=path.join(folder,'render.mp4');
   const assetDigest=await checked(cached);
   await ensureExactCopy(file,cached,assetDigest);
   const policy=policyFor(job,clip);
   const request=fullRequest(x,clip,assetDigest,policy),{requestDigest,required}=request;
   const ticket=await writeOnce(folder,'quality-request.json',request);
   if(fingerprint(ticket)!==fingerprint(request))throw hold();
   await confirmLocal(file,clip,job,assetDigest).catch(()=>{throw hold();});
   const {state:boundary,priorFile}=await checkBoundary(job,clip,{folder,cached,proof:assetDigest}).catch(()=>{throw hold();});
   const continuing=boundary.intended.mode==='continue';
   const crossShot=[...(continuing?['action-continuity','spatial-continuity','screen-direction','emotional-progression']:[]),
    ...(policy&&priorFile?footageDimensions(policy,{adjacent:true}).filter(d=>!required.includes(d)):[])];
   const previousPolicy=job.oacaaVariable?.shots?.[clip.number-2]?.footageQuality??null;
   const policyBinding=policy?{footagePolicyDigest:fingerprint([previousPolicy,policy])}:{};
   if(crossShot.length){
    const pairRequest={version:1,stateDigest:boundary.stateDigest,previousAssetDigest:boundary.previous.assetDigest,currentAssetDigest:assetDigest,required:crossShot,...policyBinding};
    const saved=await writeOnce(folder,'continuity-request-'+boundary.stateDigest+'.json',pairRequest);
    if(fingerprint(saved)!==fingerprint(pairRequest))throw hold();
   }
   const boundaryReport={stateDigest:boundary.stateDigest,mode:boundary.intended.mode,
    observed:boundary.observed?.status??'opening-no-predecessor',previousFootageCompared:!!priorFile,
    semanticQualification:'not-measured-by-pixel-test'};
   if(continuing&&boundary.observed?.status==='confirmed-reset'){
    if(!['minimax','kling'].includes(clip.engine))throw hold();
    return {verdict:'review',issues:['action-continuity'],proof:'exact-decoded-opening-replay',boundary:boundaryReport};
   }
   const advisories=await activeSampledConcerns(folder,requestDigest,assetDigest);
   const concerns=advisories.flatMap(x=>x.concerns);
   const semantic=[...required.filter(k=>!['original-score','editorial'].includes(k)),...crossShot];
   const inspectorScope={...x,intended:boundary.intended,...(priorFile?{previousFile:priorFile,previousAssetDigest:boundary.previous.assetDigest,
     continuityStateDigest:boundary.stateDigest}:{}),
    ...(policy?{approvedFootagePolicy:policy,previousApprovedFootagePolicy:previousPolicy}: {})};
   const auto=await consensus.evaluate({file,clip,job,scope:inspectorScope,assetDigest,required:semantic,
    requestDigest:fingerprint({...x,assetDigest,required:semantic,...policyBinding,...(priorFile?{continuityStateDigest:boundary.stateDigest}:{})})});
   await ensureExactCopy(file,cached,assetDigest);
   if(priorFile&&await checked(priorFile)!==boundary.previous.assetDigest)throw hold();
   if(auto.verdict==='pass'||auto.verdict==='review'){
    const data={version:1,requestDigest,assetDigest,consensusReceiptDigest:auto.receiptDigest,issues:auto.issues,
     verdict:auto.verdict,proof:auto.proof,scope:'shot-only-final-mux-still-required'};
    const saved=await writeOnce(folder,'machine-'+auto.receiptDigest+'.json',data);
    if(fingerprint(saved)!==fingerprint(data))throw hold();
   }
   if(auto.verdict==='pass'&&!concerns.length)
    return {verdict:'pass',issues:[],proof:auto.proof,requestDigest,consensusReceiptDigest:auto.receiptDigest,scope:'shot-only-final-mux-still-required',boundary:boundaryReport};
   if(auto.verdict==='review'){
    const issue=auto.issues.length===1&&auto.issues[0];
    if(issue&&Object.hasOwn(variableCorrectionNotes,issue)&&['minimax','kling'].includes(clip.engine))
     return {verdict:'review',issues:[issue],proof:auto.proof,consensusReceiptDigest:auto.receiptDigest};
    throw hold(); // out-of-scope semantic defects never pass.
   }
   if(auto.checks?.some(x=>x.reason==='conflicting-evidence'))throw hold();
   const packet=await checked(path.join(folder,'quality-approval.json'),{json:true}).catch(missing);
   if(packet?.version!==1||packet.requestDigest!==requestDigest||packet.assetDigest!==assetDigest||(policy&&packet.footagePolicyDigest!==request.footagePolicyDigest)||
    packet.independentFullFootageReview!==true||typeof packet.reviewer!=='string'||!/^[a-zA-Z0-9_-]{4,128}$/.test(packet.reviewer)||
    !Number.isSafeInteger(packet.expiresAt)||packet.expiresAt<=clock())throw hold();
   if(packet.verdict==='reject'&&['minimax','kling'].includes(clip.engine)&&Object.hasOwn(variableCorrectionNotes,packet.defect)&&required.includes(packet.defect))
    return {verdict:'review',issues:[packet.defect],proof:'independent-exact-clip-rejected'};
   if(!packet.checks||Object.keys(packet.checks).length!==required.length||required.some(k=>!['pass','not-applicable'].includes(packet.checks[k]))||
    ['identity','wardrobe','environment','camera','human-motion','original-score','editorial',...footageDimensions(policy),...(clip.intelligence?.singing?['artist-lip-sync']:[])]
     .some(k=>packet.checks[k]!=='pass'))throw hold();
   if(crossShot.length){
    const pair=await checked(path.join(folder,'continuity-approval-'+boundary.stateDigest+'.json'),{json:true}).catch(missing);
    if(pair?.version!==1||pair.stateDigest!==boundary.stateDigest||pair.previousAssetDigest!==boundary.previous.assetDigest||
     pair.currentAssetDigest!==assetDigest||pair.independentFullBoundaryReview!==true||typeof pair.reviewer!=='string'||!/^[a-zA-Z0-9_-]{4,128}$/.test(pair.reviewer)||
     (policy&&pair.footagePolicyDigest!==policyBinding.footagePolicyDigest)||
     !Number.isSafeInteger(pair.expiresAt)||pair.expiresAt<=clock())throw hold();
    if(pair.verdict==='reject'&&crossShot.includes(pair.defect)&&['minimax','kling'].includes(clip.engine)&&Object.hasOwn(variableCorrectionNotes,pair.defect))
     return {verdict:'review',issues:[pair.defect],proof:'independent-exact-adjacent-footage-rejected'};
    if(crossShot.some(d=>pair.checks?.[d]!=='pass'&&!(Object.hasOwn(footageBoundaryAbsence,d)&&
      pair.checks?.[d]==='not-applicable'&&pair.absence?.[d]===footageBoundaryAbsence[d])))throw hold();
   }
   if(concerns.length&&packet.sampledConcernDigest!==fingerprint(advisories))throw hold();
   await ensureExactCopy(file,cached,assetDigest);
   return {verdict:'pass',issues:[],proof:'independent-exact-clip-operator-review',requestDigest,boundary:boundaryReport};
  },
 });
 return Object.freeze({prepare,context,shotFolder,retain});
}
