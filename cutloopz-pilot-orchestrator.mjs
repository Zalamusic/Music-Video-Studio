import {protectedVocalWindow} from './customer-worker-vocals.mjs';
import {requireVariableRenderSnapshot,variableClipEdit,variableCorrectionNotes} from './customer-variable-production.mjs';
import {fingerprint,sha256} from './intelligence/oacaa/canonical.mjs';
import {buildContextV21} from './intelligence/ocme-v2/context-v21.mjs';
import {ocmeShotTask} from './intelligence/ocme.mjs';
import {productionMap} from './intelligence/ocme-v2/director.mjs';
import {validateEdit} from './intelligence/obin-editing.mjs';
import {cinematographyGuidance} from './intelligence/cinematography.mjs';
import {realismGuidance} from './intelligence/photorealism.mjs';
import {selectAmbience} from './intelligence/ambience.mjs';
import {ensembleGuidance} from './intelligence/ensemble.mjs';
import {compileScenePrompt} from './intelligence/prompt-intelligence.mjs';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Persistent, single-flight coordinator. The adapter uses the existing pilot routes.
// An uncertain submission is NEVER automatically repeated: this prevents double billing.
const terminal = new Set(['ready','failed','dry-run']);
const allowed = new Set(['created','submitting','submitted','processing','ready','failed','needs-review']);
// Only shots with no unfinished predecessor may enter the paid queue. State
// mutations for a particular job are still single-flight and persisted in order.
export function nextProductionClip(job,window=1){
 const clips=job.clips??[];
 if(clips.some(c=>['submitting','needs-review','failed'].includes(c.status)))return clips.find(c=>['submitting','needs-review','failed'].includes(c.status));
 const running=clips.filter(c=>c.status==='submitted'||c.status==='processing');
 if(running.length<window){
  const next=clips.find((c,i)=>c.status==='created'&&
   (!(c.frameContinuation||c.continuation||c.variableEndingFrame)||clips[i-1]?.status==='ready'));
  if(next)return next;
 }
 if(!running.length)return clips.find(c=>c.status!=='ready');
 return running.reduce((next,clip)=>(clip.lastPolledAt??0)<(next.lastPolledAt??0)?clip:next);
}
export function createPilotOrchestrator({baseDir,adapter,ocme,clock=()=>new Date().toISOString(),unitPriceUSD=0.5,pricingVerified=false,variableClips=false,allReferences=false,continuationPriceUSD=0,enginePrices=null,ambienceCatalog=[],resolveContinuityFrame,resolveVariableEndingFrame,validatePerformanceAudio,authorizeVariable,authorizeVariableCorrection,attestVariable,retryEnabled=true,sceneWindow=1}={}){
 if(!path.isAbsolute(baseDir||'')||!adapter?.submit||!adapter?.status)throw Error('Missing orchestrator dependencies');
 if(!Number.isFinite(unitPriceUSD)||unitPriceUSD<=0)throw Error('Clip price must be a finite positive number');
 if(!Number.isSafeInteger(sceneWindow)||sceneWindow<1||sceneWindow>3)throw Error('Scene concurrency must be from 1 to 3');
 const nextScene=job=>nextProductionClip(job,sceneWindow);
 const inFlight=new Set();
 const file=id=>{if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Invalid job ID');return path.join(baseDir,id,'job.json')};
 async function write(job){const p=file(job.id);await fs.mkdir(path.dirname(p),{recursive:true});const tmp=p+'.'+randomUUID()+'.tmp';await fs.writeFile(tmp,JSON.stringify(job,null,2));await fs.rename(tmp,p);return job;}
 async function read(id){return JSON.parse(await fs.readFile(file(id),'utf8'))}
 async function create({durationSeconds,approved,photoPath,songPath,maximumEstimatedUSD=0,format='landscape',creativeDirection='',scenePrompts=[],photoPaths=[],referenceIndices=[],continuationScenes=[],sceneEngines=[],sceneFrames=[],genre='',sceneIntelligence=[],frameContinuationScenes=[],lookFramePaths=[],directionMethod,performanceAudioPath,ocmeIntentMode,oacaaVariable,variableOrder,strictOwnerFootage}={}){
  if(!['landscape','vertical'].includes(format))throw Error('Video orientation must be landscape or vertical');
  if(!Number.isInteger(durationSeconds)||durationSeconds<10||durationSeconds>360||durationSeconds%5)throw Error('Duration must be 10–360 seconds in five-second increments');
  if(!path.isAbsolute(photoPath||'')||!path.isAbsolute(songPath||''))throw Error('Absolute input paths required');
  if(oacaaVariable){
   const snap=requireVariableRenderSnapshot(oacaaVariable,{prices:enginePrices,maximumUSD:maximumEstimatedUSD});
   if(!pricingVerified||!enginePrices||approved!==true||snap.durationSeconds!==durationSeconds||snap.format!==format||
      typeof authorizeVariable!=='function'||typeof attestVariable!=='function'||!variableOrder?.id||!variableOrder.userId||
      fingerprint(await attestVariable({songPath,photoPaths,performanceAudioPath}))!==fingerprint(snap.mediaProof))
    throw Error('No exact variable production preparation and quote');
   if(snap.shots.some(c=>c.singing)){
    if(typeof validatePerformanceAudio!=='function'||!performanceAudioPath)throw Error('Variable vocals require independent validation');
    await validatePerformanceAudio(performanceAudioPath);
   }
   const grant=await authorizeVariable({ownerUserId:variableOrder.userId,orderId:variableOrder.id,snapshot:snap,claim:true});
   if(grant?.allow!==true||Math.round(maximumEstimatedUSD*1e6)!==snap.estimatedMicros+(grant.correctionReserveMicros??0))
    throw Error('Variable authorization held');
   const endingFrameTargets=grant.endingFrameTargets??[];
   if(endingFrameTargets.length&&typeof resolveVariableEndingFrame!=='function')throw Error('Exact ending-frame authority not installed');
   const clips=snap.shots.map((q,i)=>({number:i+1,pilotId:null,status:'created',engine:q.engine,variableRenderKey:q.renderKey,
    ...(endingFrameTargets.includes(q.id)?{variableEndingFrame:true}:{}),startSeconds:q.startMs/1000,durationSeconds:q.sourceMs/1000,estimatedUSD:q.nominalCostMicros/1e6,
    photoPath:photoPaths[q.refIndices[0]],photoPaths:q.refIndices.map(j=>photoPaths[j]),sceneFramePath:q.frame===null?null:photoPaths[q.frame],
    intelligence:{edit:variableClipEdit(q),singing:q.singing,directing:{purpose:q.purpose,phase:q.phase},
     ...(q.camera?{cinematography:q.camera}:{}),blocking:q.extras?.length?{extras:q.extras}:null}
   }));
   return write({id:randomUUID(),createdAt:clock(),pricingVerified:true,unitPriceUSD,durationSeconds,format,photoPath,photoPaths,songPath,
    ...(performanceAudioPath?{performanceAudioPath}:{}),variableOrder,...(endingFrameTargets.length?{variableEndingFrameTargets:endingFrameTargets}:{}),variableCorrectionReserveMicros:grant.correctionReserveMicros??0,oacaaVariable:snap,directionMethod:'obin-oacaa-variable',
    status:'created',estimatedUSD:snap.estimatedMicros/1e6,maximumEstimatedUSD,clips});
  }
  if(performanceAudioPath!==undefined){
   if(typeof validatePerformanceAudio!=='function'||!sceneEngines.includes('ltx'))throw Error('Isolated vocals require a validated singing route');
   await validatePerformanceAudio(performanceAudioPath);
  }
  const step=variableClips&&durationSeconds===60?7.5:5;
  const refs=photoPaths.length?photoPaths:[photoPath];
  if(refs.length>6||refs.some(p=>!path.isAbsolute(p)))throw Error("Invalid reference paths");
  if(referenceIndices.length && (referenceIndices.length!==durationSeconds/step||referenceIndices.some(i=>!Number.isInteger(i)||i<0||i>=refs.length)))throw Error("Invalid shot reference selection");
  if(!Array.isArray(continuationScenes)||new Set(continuationScenes).size!==continuationScenes.length||continuationScenes.some(n=>!Number.isInteger(n)||n<2||n>durationSeconds/step))throw Error('Invalid continuation scenes');
  if(continuationScenes.length&&(!allReferences||!Number.isFinite(continuationPriceUSD)||continuationPriceUSD<=0))throw Error('Verified continuation surcharge required');
  const count=durationSeconds/step;
  if(!Array.isArray(lookFramePaths)||(lookFramePaths.length!==0&&lookFramePaths.length!==count)||lookFramePaths.some(p=>p!==null&&!path.isAbsolute(p)))throw Error('Invalid wardrobe references');
  if(!Array.isArray(frameContinuationScenes)||new Set(frameContinuationScenes).size!==frameContinuationScenes.length||frameContinuationScenes.some(n=>!Number.isInteger(n)||n<2||n>count||continuationScenes.includes(n))||(frameContinuationScenes.length&&typeof resolveContinuityFrame!=='function'))throw Error('Invalid frame continuation plan');
  if(enginePrices){
   if(sceneEngines.length!==count||sceneEngines.some(e=>!['minimax','ltx','kling'].includes(e)||!Number.isFinite(enginePrices[e])||enginePrices[e]<=0))throw Error('Verified engine plan required');
   if(sceneEngines.some((e,i)=>['ltx','kling'].includes(e)&&!frameContinuationScenes.includes(i+1)&&!path.isAbsolute(sceneFrames[i]||'')))throw Error('Prepared start frames required');
   if(continuationScenes.some(n=>sceneEngines[n-1]!=='minimax'||sceneEngines[n-2]!=='minimax'))throw Error('Invalid cross-engine video continuation');
  }
  if(!Array.isArray(sceneIntelligence)||sceneIntelligence.length>count)throw Error('Invalid scene intelligence');
  const intelligence=Array.from({length:count},(_,i)=>{
   const data=sceneIntelligence[i]||{};
   const assets=selectAmbience({genre,environment:data.environment,mood:data.mood,excludedTags:data.excludedTags||[],identityCount:referenceIndices.length?1:refs.length,catalog:ambienceCatalog});
   return {edit:validateEdit(data.edit),singing:data.cinematography?.singing??null,blocking:data.blocking??null,routing:data.routing??null,...(data.directing?{directing:data.directing}:{}),...(ocme?.enabled&&data.cinematography?{ocmeCamera:{size:data.cinematography.size,angle:data.cinematography.angle,movement:data.cinematography.movement}}:{}),blockingText:typeof data.blockingText==='string'?data.blockingText.slice(0,1800):'',cinematography:cinematographyGuidance(data.cinematography),realism:realismGuidance({genre,explicitStyle:Boolean(creativeDirection||scenePrompts.length)}),ambience:assets.map(a=>({id:a.id,imageUrl:a.imageUrl,environment:a.environment,mood:a.mood})),ensemble:ensembleGuidance(data.cast||[])};
  });
  if(directionMethod==='obin-short-film-director'&&(!enginePrices||sceneEngines.includes('ltx')||intelligence.some(c=>c.singing!==false||!['setup','pressure','choice','consequence'].includes(c.directing?.phase))))throw Error('Short-film plan requires exclusively verified dramatic coverage');
  const estimate=(enginePrices?sceneEngines.reduce((sum,e)=>sum+enginePrices[e]*step/5,0):durationSeconds/5*unitPriceUSD)+continuationScenes.length*continuationPriceUSD;
  if(approved!==true || !Number.isFinite(maximumEstimatedUSD) || maximumEstimatedUSD<=0 || maximumEstimatedUSD+1e-8<estimate)throw Error('Explicit finite budget approval required');
  if(strictOwnerFootage!==undefined&&(!strictOwnerFootage||!['orderId','userId'].every(k=>typeof strictOwnerFootage[k]==='string'&&
   /^[A-Za-z0-9_-]{4,128}$/.test(strictOwnerFootage[k]))))throw Error('Invalid private owner footage review scope');
  const job={id:randomUUID(),createdAt:clock(),...(strictOwnerFootage?{strictOwnerFootage}:{}),...(ocme?.enabled&&['obin','collaborative','vision'].includes(ocmeIntentMode)?{ocmeIntentMode,ocmeGenre:String(genre||'').slice(0,100)}:{}),...(['obin-local-director','obin-executive-director','obin-short-film-director'].includes(directionMethod)?{directionMethod}:{}),durationSeconds,format,estimatedUSD:estimate,maximumEstimatedUSD,unitPriceUSD,continuationPriceUSD,pricingVerified,photoPath,songPath,...(performanceAudioPath?{performanceAudioPath}:{}),creativeDirection:String(creativeDirection||'').slice(0,2000),scenePrompts:Array.isArray(scenePrompts)?scenePrompts.slice(0,72):[],status:'created',clips:Array.from({length:durationSeconds/step},(_,i)=>({number:i+1,frameContinuation:frameContinuationScenes.includes(i+1),intelligence:intelligence[i],...(lookFramePaths[i]?{lookFramePath:lookFramePaths[i]}:{}),...(enginePrices?{engine:sceneEngines[i],sceneFramePath:sceneFrames[i],estimatedUSD:enginePrices[sceneEngines[i]]*step/5}:{}),continuation:continuationScenes.includes(i+1),startSeconds:i*step,durationSeconds:step,photoPath:refs[referenceIndices[i]??0],...(allReferences?{photoPaths:referenceIndices.length?[refs[referenceIndices[i]]]:refs}:{}),status:'created',pilotId:null}))};
  if(ocme?.enabled&&job.ocmeIntentMode)job.ocmeProduction=productionMap(job);
  return write(job);
 }
 async function advance(id,{approvePrevious=false}={}){
  if(inFlight.has(id))throw Error('Job is already being advanced');inFlight.add(id);
  try{
   const job=await read(id);if(job.status==='failed'||job.status==='ready'||job.status==='needs-review')return job;
   const clip=nextScene(job);
   if(!clip){job.status='ready';return write(job)}
   if(clip.status==='submitting'){job.status='needs-review';return write(job)}
   if(clip.status==='needs-review'||clip.status==='failed'){job.status=clip.status;return write(job)}
   if(clip.status==='created'){
    if(!pricingVerified || job.pricingVerified!==true || !Number.isFinite(unitPriceUSD) || unitPriceUSD<=0 || job.unitPriceUSD!==unitPriceUSD)throw Error('Paid generation blocked: verified provider price required');
    const isVariable=!!job.oacaaVariable;
    if(isVariable){
     const v=requireVariableRenderSnapshot(job.oacaaVariable,{prices:enginePrices,maximumUSD:job.maximumEstimatedUSD});
     if(v.shots.length!==job.clips.length||v.shots.some((s,i)=>{
       const c=job.clips[i];
       const alternate=c.variableCorrection?.fallback===true?s.fallback:null;
       return (c.variableCorrection?.fallback===true&&!alternate)||c.variableRenderKey!==s.renderKey||c.engine!==(alternate?.engine??s.engine)||c.startSeconds!==s.startMs/1000||
        c.durationSeconds!==s.sourceMs/1000||c.estimatedUSD!==(alternate?.costMicros??s.nominalCostMicros)/1e6||
        fingerprint(c.photoPaths)!==fingerprint(s.refIndices.map(j=>job.photoPaths[j]))||
        c.sceneFramePath!==((alternate?alternate.frame:s.frame)===null?null:job.photoPaths[alternate?alternate.frame:s.frame])||c.continuation||c.frameContinuation||(c.variableEndingFrame===true)!==(job.variableEndingFrameTargets??[]).includes(s.id)||
        c.intelligence?.singing!==s.singing||fingerprint(c.intelligence?.edit??null)!==fingerprint(variableClipEdit(s))||fingerprint(c.intelligence?.cinematography??null)!==fingerprint(s.camera??null)||
        fingerprint(c.intelligence?.blocking?.extras??[])!==fingerprint(s.extras??[])||
        (c.variableCorrection?(!Object.hasOwn(variableCorrectionNotes,c.variableCorrection.code)||
          c.correctionPrompt!==variableCorrectionNotes[c.variableCorrection.code]||c.retryHistory?.length!==1):
          (c.correctionPrompt||c.retryHistory?.length));
      })||fingerprint(await attestVariable(job))!==fingerprint(v.mediaProof))
      throw Error('Protected variable route or private assets changed');
     const grant=await authorizeVariable({ownerUserId:job.variableOrder.userId,orderId:job.variableOrder.id,snapshot:v,claim:true});
     if(grant?.allow!==true||fingerprint(grant.endingFrameTargets??[])!==fingerprint(job.variableEndingFrameTargets??[])||job.variableCorrectionReserveMicros!==(grant.correctionReserveMicros??0)||
        Math.round(job.maximumEstimatedUSD*1e6)!==v.estimatedMicros+job.variableCorrectionReserveMicros)throw Error('Variable authorization held');
     if(clip.variableCorrection){
      const corrected=await authorizeVariableCorrection({job,clip:{...clip,engine:v.shots[clip.number-1].engine,pilotId:clip.retryHistory[0].pilotId},issues:[clip.variableCorrection.code]});
      if(corrected?.allow!==true||corrected.approvalDigest!==clip.variableCorrection.approvalDigest||!!corrected.fallback!==(clip.variableCorrection.fallback===true))throw Error('Variable correction approval expired or changed');
     }
    }
    const submittedSeconds=job.clips.filter(c=>c.status!=='created').reduce((n,c)=>n+(c.durationSeconds??5),0);
    const previous=job.clips[clip.number-2];
    if(clip.continuation&&(!approvePrevious||previous?.status!=='ready'||!previous.pilotId||job.continuationPriceUSD!==continuationPriceUSD||continuationPriceUSD<=0))throw Error('Continuation requires explicit approval of preceding footage and verified surcharge');
    const extra=job.clips.filter(c=>c.continuation&&(c.status!=='created'||c===clip)).length*continuationPriceUSD;
    if(!isVariable&&enginePrices&&job.clips.some(c=>!Number.isFinite(enginePrices[c.engine])||enginePrices[c.engine]<=0||c.estimatedUSD!==enginePrices[c.engine]*c.durationSeconds/5))throw Error('Engine pricing changed; approval required');
    if(clip.frameContinuation){
     if(previous?.status!=='ready'||!previous.pilotId||typeof resolveContinuityFrame!=='function')throw Error('Ready preceding scene required');
     const frame=await resolveContinuityFrame({jobId:job.id,sceneIndex:clip.number-1,sourceSceneIndex:clip.number-2,sourcePilotId:previous.pilotId});
     if(frame?.approved!==true||frame.orderId!==job.id||frame.sceneIndex!==clip.number-1||frame.sourceSceneIndex!==clip.number-2||!path.isAbsolute(frame.path||''))throw Error('Approved continuity frame required');
     const {validateReferenceImage}=await import('./customer-media-validation.mjs');
     await validateReferenceImage(frame.path);
     clip.sceneFramePath=frame.path;
    }
    let approvedSceneFrame=clip.sceneFramePath,sceneFrameSha256;
    if(isVariable&&clip.variableEndingFrame===true){
     if(clip.engine!=='kling'||previous?.status!=='ready'||typeof resolveVariableEndingFrame!=='function')
      throw Error('Approved retained ending frame required before dispatch');
     const frame=await resolveVariableEndingFrame({job,clip});
     if(frame?.approved!==true||typeof frame.path!=='string'||!path.isAbsolute(frame.path)||!sha256(frame.candidateDigest)||!sha256(frame.frameDigest))
      throw Object.assign(Error('Exact ending-frame approval is pending.'),{code:'OBIN_ENDING_FRAME_WAITING'});
     approvedSceneFrame=frame.path;sceneFrameSha256=frame.frameDigest;clip.variableEndingFrameDigest=frame.candidateDigest;
    }
    if(enginePrices&&['ltx','kling'].includes(clip.engine)&&!(await fs.stat(approvedSceneFrame)).isFile())throw Error('Missing prepared scene frame');
    const spend=enginePrices?job.clips.filter(c=>c.status!=='created'||c===clip).reduce((n,c)=>n+c.estimatedUSD,0):(submittedSeconds+(clip.durationSeconds??5))/5*unitPriceUSD;
    if(spend+extra+(job.retryReservedUSD??0)>job.maximumEstimatedUSD+1e-8)throw Error('Paid generation blocked: approved budget exceeded');
    // Save before calling provider. On network uncertainty, require manual reconciliation.
    const basePrompt=isVariable?job.oacaaVariable.shots[clip.number-1].prompt:clip.intelligence?.blocking?job.scenePrompts.find(s=>s.startSeconds===clip.startSeconds)?.prompt:compileScenePrompt({creativeDirection:job.creativeDirection,scenePrompts:job.scenePrompts||[],startSeconds:clip.startSeconds}).prompt;
    let creativePrompt=[basePrompt,clip.intelligence?.blockingText,clip.intelligence?.ensemble,clip.intelligence?.cinematography,clip.intelligence?.realism,clip.correctionPrompt].filter(Boolean).join('\n');
    if(creativePrompt.length>5000)throw Error('Scene prompt exceeds supported limit');
    if(ocme?.enabled&&job.ocmeIntentMode){
     const shot=clip.intelligence?.blocking;
     const sceneIntent=job.scenePrompts.find(s=>s.startSeconds===clip.startSeconds)?.prompt;
     const originalIntent=[job.creativeDirection,sceneIntent].filter(Boolean).join('\n');
     const task=ocmeShotTask(clip);
     const edge=job.ocmeProduction?.shots?.[clip.number-1];
     const hasRequestedExtras=Array.isArray(shot?.extras)&&shot.extras.length>0;
     const shotText=[sceneIntent,shot?.body,shot?.start,shot?.finish,edge?.continuityFrom?'carry forward same mark':null,
      edge?.backgroundBeatsMissing.length?'background extras and crowd reactions need individual timing':null].filter(Boolean).join(' ');
     const input={engine:clip.engine,format:job.format,genre:job.ocmeGenre,task,authorization:job.ocmeIntentMode,
       singing:clip.intelligence?.singing,brief:job.creativeDirection,originalIntent,shotText,hasRequestedExtras,
       phase:edge?.phase,sequence:edge,shot:{cinema:clip.intelligence?.ocmeCamera},contextV21:buildContextV21(job,clip.number-1)};
     const decision=typeof ocme.considerV2==='function'?ocme.considerV2(creativePrompt,input):ocme.consider(creativePrompt,input);
     creativePrompt=decision.prompt;
     clip.ocme={version:decision.version??1,mode:decision.mode,recipeIds:decision.recipeIds,proposedRecipeIds:decision.proposedRecipeIds,task,
       ...(decision.contextualContinuity?{contextualContinuity:true}:{}),...(decision.intentReviewNeeded?{intentReviewNeeded:true}:{}),
       ...(decision.intentFingerprint?{intentFingerprint:decision.intentFingerprint}:{}),
       modelRevision:ocme.modelRevisionFor(clip.engine)??'endpoint-label'};
    }
    const vocalWindow=protectedVocalWindow(job,clip);
    if(vocalWindow&&(!job.performanceAudioPath||typeof validatePerformanceAudio!=='function'))
     throw Error('The approved isolated vocal is required; the mastered mix cannot substitute');
    const motionAudio=clip.engine==='ltx'&&clip.intelligence?.singing===true&&job.performanceAudioPath
     ?await validatePerformanceAudio(job.performanceAudioPath,vocalWindow?{
      expectedSha256:vocalWindow.stemSha256,durationSeconds:job.durationSeconds,requireAligned:true}:undefined):job.songPath;
    clip.status='submitting';job.status='submitting';await write(job);
    try{const submitted=await adapter.submit({engine:clip.engine,sceneFramePath:approvedSceneFrame,...(sceneFrameSha256?{sceneFrameSha256}:{}),lookFramePath:clip.lookFramePath,songPath:motionAudio,...(vocalWindow?{vocalWindow}:{}),photoPath:clip.photoPath||job.photoPath,photoPaths:clip.photoPaths,durationSeconds:clip.durationSeconds??5,startSeconds:clip.startSeconds,format:job.format||'landscape',creativePrompt,ambienceImageUrls:clip.engine==='minimax'?(clip.intelligence?.ambience||[]).map(a=>a.imageUrl):[],previousId:clip.continuation?previous.pilotId:undefined,approvedContinuation:clip.continuation&&approvePrevious,allowPaidTest:'yes'});
     if(!submitted?.id || (isVariable&&job.clips.some(c=>c.pilotId===submitted.id||c.retryHistory?.some(r=>r.pilotId===submitted.id))) ||
      !['queued','processing'].includes(submitted.status))throw Error('Pilot did not return a confirmed paid request');
     clip.pilotId=submitted.id;clip.status='submitted';job.status='processing';return write(job);
    }catch(e){clip.status='needs-review';clip.error=String(e.message||e);if(typeof e.providerReceipt==='string'&&/^[\w-]{1,160}$/.test(e.providerReceipt))clip.reconciliationReceipt=e.providerReceipt;job.status='needs-review';return write(job)}
   }
   if(clip.status==='submitted'||clip.status==='processing'){
    try{const status=await adapter.status(clip.pilotId);
     clip.lastPolledAt=Date.now();
     if(status.status==='ready'){clip.status='ready';clip.videoReady=true;job.status=job.clips.every(c=>c.status==='ready')?'ready':'processing'}
     else if(status.status==='failed'){clip.status='failed';job.status='failed';clip.error=status.error||'Provider failed'}
     else {clip.status='processing';job.status='processing'}
     return write(job);
    }catch(e){job.status='needs-review';clip.status='needs-review';clip.error=String(e.message||e);return write(job)}
   }
   return job;
  }finally{inFlight.delete(id)}
 }
 async function retryRejected(id,{scene,pilotId,issues}={}){
  if(inFlight.has(id))throw Error('Job is already being advanced');inFlight.add(id);
  try{const job=await read(id);const clip=job.clips[scene-1];
   if(job.oacaaVariable){
    if(!retryEnabled||job.status!=='ready'||!clip||clip.status!=='ready'||clip.pilotId!==pilotId||!pricingVerified||
      job.clips.some(c=>c.variableCorrection||c.retryHistory?.length)||!Number.isSafeInteger(job.variableCorrectionReserveMicros)||
      typeof authorizeVariableCorrection!=='function'||
      !Array.isArray(issues)||issues.length!==1||!Object.hasOwn(variableCorrectionNotes,issues[0]))
     throw Error('No reserved variable retry available');
    let consent;
    try{consent=await authorizeVariableCorrection({job,clip,issues});}
    catch{throw Object.assign(Error('Awaiting exact targeted correction authorization'),{code:'OBIN_VARIABLE_QA_WAITING'});}
    if(consent?.allow!==true||consent.code!==issues[0])throw Error('Variable retry approval held');
    const original=job.oacaaVariable.shots[clip.number-1];
    const alternate=consent.fallback;
    const nextCost=alternate?.costMicros??original.nominalCostMicros;
    if((alternate&&fingerprint(alternate)!==fingerprint(original.fallback??null))||
      job.variableCorrectionReserveMicros<nextCost||
      job.estimatedUSD+nextCost/1e6>job.maximumEstimatedUSD+1e-8)throw Error('No reserved variable retry available');
    clip.retryHistory=[{pilotId,cost:clip.estimatedUSD,issues:[...issues],at:clock()}];
    clip.variableCorrection={code:consent.code,approvalDigest:consent.approvalDigest,...(alternate?{fallback:true}:{})};
    clip.correctionPrompt=variableCorrectionNotes[consent.code];job.retryReservedUSD=clip.estimatedUSD;
    if(alternate){
     clip.engine=alternate.engine;
     clip.sceneFramePath=alternate.frame===null?null:job.photoPaths[alternate.frame];
     clip.estimatedUSD=nextCost/1e6;
    }
    clip.pilotId=null;clip.videoReady=false;clip.status='created';job.status='processing';return write(job);
   }
   if(job.strictOwnerFootage)throw Object.assign(Error('Fixed-grid footage correction requires a new exact review; no retry submitted'),{code:'OBIN_VARIABLE_QA_WAITING'});
   if(!retryEnabled||job.status!=='ready'||!clip||clip.status!=='ready'||clip.pilotId!==pilotId||job.clips.some(c=>c.retryHistory?.length)||!pricingVerified||job.pricingVerified!==true||!enginePrices||job.clips.some(c=>c.estimatedUSD!==enginePrices[c.engine]*c.durationSeconds/5)||!Array.isArray(issues)||!issues.length||issues.some(x=>typeof x!=='string'||x.length>500))throw Error('Retry not eligible');
   if(job.clips[scene]?.continuation||job.clips[scene]?.frameContinuation||clip.continuation||clip.frameContinuation)throw Error('Continuity-dependent retry requires review');
   const cost=clip.estimatedUSD;if(!Number.isFinite(cost)||cost<=0||!Number.isFinite(job.estimatedUSD)||!Number.isFinite(job.maximumEstimatedUSD)||job.estimatedUSD+(job.retryReservedUSD??0)+cost>job.maximumEstimatedUSD+1e-8)throw Error('Insufficient approved retry budget');
   job.retryReservedUSD=(job.retryReservedUSD??0)+cost;clip.retryHistory=[{pilotId,cost,issues,at:clock()}];clip.correctionPrompt='Correct visible defects while preserving original direction: '+issues.join('; ').slice(0,1000);clip.pilotId=null;clip.videoReady=false;clip.status='created';job.status='processing';return await write(job);
  }finally{inFlight.delete(id)}
 }
 return {create,read,advance,retryRejected,nextScene};
}
