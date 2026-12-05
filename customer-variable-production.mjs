// Server-owned bridge between one exact OACAA preparation and the existing order,
// pilot worker and Cinema. HTTP bodies never supply executable timelines/prices.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open, lstat, realpath} from 'node:fs/promises';
import path from 'node:path';
import {footageQualityPolicy,validFootageQualityPolicy} from './intelligence/oacaa/footage-quality-policy.mjs';
import {normalizeContinuityIntent} from './intelligence/oacaa/continuity-state.mjs';
import {fingerprint,sha256} from './intelligence/oacaa/canonical.mjs';

export const variableRenderer='oacaa-variable-production-v1';
const mimeAllow=new Set(['minimax','kling','ltx']);
const cents=x=>Number.isSafeInteger(x)&&x>0&&x<=40_000_000;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const cost=(rate,source)=>Math.ceil(Math.round(rate*1e6)*Math.ceil(source/5000));
const safe=(ok,msg)=>{if(!ok)throw Error(msg);};
const typedBody=x=>x&&typeof x==='object'&&!Array.isArray(x);
const validLockedFade=(ms,shotMs,nextMs)=>Number.isSafeInteger(ms)&&ms>0&&ms<=2000&&
 ms*2<=Math.min(shotMs,nextMs);
export const variableClipEdit=s=>({entry:s.entry,exit:s.exit,...(s.exitFadeMs===undefined?{}:{exitFadeMs:s.exitFadeMs})});

async function openMedia(root,file,limit){
 safe(typeof file==='string'&&file.startsWith(root+path.sep)&&await realpath(file)===file,'Variable assets require private canonical files');
 const d=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await d.stat();
  safe(s.isFile()&&s.nlink===1&&s.size>0&&s.size<=limit,'Variable media outside the approved size bounds');
  const hash=createHash('sha256');for await(const chunk of d.createReadStream({autoClose:false}))hash.update(chunk);
  const after=await d.stat();
  safe(s.mtimeMs===after.mtimeMs&&s.ctimeMs===after.ctimeMs&&s.size===after.size,'Variable media changed during attestation');
  return hash.digest('hex');
 }finally{await d.close();}
}
export async function attestVariableInputs(root,{songPath,photoPaths,performanceAudioPath}){
 safe(path.isAbsolute(root)&&await realpath(root)===root&&(await lstat(root)).isDirectory()&&((await lstat(root)).mode&0o077)===0,'Private staging root required');
 safe(Array.isArray(photoPaths)&&photoPaths.length>=1&&photoPaths.length<=6,'Invalid variable references');
 return {score:await openMedia(root,songPath,100*1024*1024),references:await Promise.all(photoPaths.map(p=>openMedia(root,p,20*1024*1024))),
  ...(performanceAudioPath?{isolatedVocal:await openMedia(root,performanceAudioPath,100*1024*1024)}:{})};
}

/** Only the live pilot subset supported by all existing delivery gates.
 * More complex trims, overlays and dissolves remain supported by local OACAA
 * editing but are not silently converted into direct cuts for paid production.
 */
export function makeVariableRenderSnapshot({executive,mediaProof,prices,durationSeconds,format,preparationId,vocalCandidateDigest}){
 safe(uuid(preparationId)&&executive?.review?.status==='owner-review-required'&&executive?.contract?.kind==='oacaa-variable-timeline','No qualified variable timeline');
 const t=executive.contract;
 safe(t.format===format&&t.durationMs===durationSeconds*1000&&t.soundtrack?.preserve===true&&!t.inserts?.length,'Timeline exceeds supported paid editorial subset');
 safe(sha256(mediaProof?.score)&&Array.isArray(mediaProof.references)&&mediaProof.references.length<=6&&mediaProof.references.every(sha256),'Missing exact asset proof');
 const body={kind:variableRenderer,preparationId,timelineFingerprint:t.contractFingerprint,mediaProof,durationSeconds,format,...(vocalCandidateDigest?{vocalCandidateDigest}:{}),shots:[]};
 for(const [i,s] of t.shots.entries()){
  const refIndices=(s.referenceIds??[]).map(x=>/^ref-[1-6]$/.test(x)?Number(x.slice(4))-1:-1);
  const frame=s.firstFrameReferenceId==null?null:Number(s.firstFrameReferenceId.slice(4))-1;
  const ds=s.endMs-s.startMs;
  safe(mimeAllow.has(s.engine)&&s.sourceMs===ds&&s.trimInMs===0&&s.trimOutMs===0&&
   ['cut','fade-out','match-cut'].includes(s.editorial?.type)&&(!s.continuityFromShotId||
    (i>0&&s.continuityFromShotId===t.shots[i-1].id&&s.editorial.type!=='fade-out')),'Unsupported continuation or picture handle');
  // The customer Kling integration is pinned to exactly 5 seconds. MiniMax
  // integer and LTX aligned windows must also fit their existing adapters.
  safe(Number.isInteger(ds)&&ds>=2000&&ds<=10000&&ds%1000===0&&(s.engine!=='kling'||ds===5000),'Unsupported paid engine duration');
  safe(refIndices.length>0&&refIndices.every(r=>r>=0&&r<mediaProof.references.length)&&new Set(refIndices).size===refIndices.length&&
    (frame===null||refIndices.includes(frame))&&(!['ltx','kling'].includes(s.engine)||frame!==null),'Missing exact qualified start reference');
  const singing=s.lipSync==='isolated-vocal';
  safe(singing===(s.engine==='ltx')&&(!singing||sha256(mediaProof.isolatedVocal)),'Singing requires an exact approved isolated vocal');
  safe(typedBody(prices)&&Number.isFinite(prices[s.engine])&&prices[s.engine]>0&&cents(cost(prices[s.engine],ds)), 'Variable provider rate unavailable');
  safe(typeof s.generatorPrompt==='string'&&s.generatorPrompt.trim()&&s.generatorPrompt.length<=5000&&sha256(s.renderKey),'Shot prompt is not qualified');
  const old=executive.preview?.plan?.scenes?.[i];safe(old?.id===s.id,'Shot direction changed');
  const b=executive.preview?.visual?.board?.[i], canon=executive.preview?.visual?.bible?.shots?.find(x=>x.id===s.id);
  const mode=i===0?'opening':s.continuityFromShotId?'continue':old.continuity?.mode==='approved-change'?'approved-change':'cut';
  const cast=new Map();
  const add=(id,row)=>{if(typeof id==='string')cast.set(id,{...cast.get(id),...row,id});};
  for(const c of canon?.cast??[])add(c.characterId,{role:c.role,wardrobeId:c.wardrobeId});
  for(const o of b?.opening?.actors??[])add(o.actorId,{start:o.position,actionId:o.actionId,startProgress:o.progress});
  for(const o of b?.closing?.actors??[])add(o.actorId,{end:o.position,endProgress:o.progress});
  for(const o of old.extras??[])add(o.id,{role:'background',activity:o.purpose});
  for(const o of b?.blockingDirection?.roles??[])add(o.id,{...o,role:'background'});
  const lead=b?.blockingDirection?.lead;
  if(lead)add(lead.id??lead.actorId,{...lead,role:'lead'});
  const continuity=normalizeContinuityIntent({mode,sceneId:s.id,...(i?{previousSceneId:t.shots[i-1].id}:{}),
   environmentId:b?.environmentId,cameraSide:b?.opening?.cameraSide,screenDirection:b?.blockingDirection?.screenDirection??old.continuity?.screenDirection??old.screenDirection,
   emotion:old.expression,previousEmotion:executive.preview?.plan?.scenes?.[i-1]?.expression,openingPose:old.entrance,
   closingPose:old.exit,wardrobe:old.wardrobe,lightingKey:b?.opening?.lightKey,referenceIds:s.referenceIds,cast:[...cast.values()]});
  const targetEngine=s.engine==='minimax'?'kling':s.engine==='kling'?'minimax':null;
  const compatible=executive.preview?.planningInput?.scenes?.[i]?.visualRouteChoices?.some(c=>c.engine===targetEngine);
  // A second engine must be part of the reviewed compatible options and use
  // the same independently approved first reference. No narrative route may
  // replace a vocal job or invent a new starting image.
  const fallback=mode!=='continue'&&compatible&&ds===5000&&frame!==null&&!singing&&targetEngine&&
   Number.isFinite(prices[targetEngine])&&prices[targetEngine]>0?{
    engine:targetEngine,frame:targetEngine==='kling'?frame:null,
    costMicros:cost(prices[targetEngine],ds)
   }:null;
  const next=t.shots[i+1],fade=next?.editorial?.type==='fade-out'?next.editorial:null;
  const fadeMs=fade?fade.endMs-fade.startMs:undefined;
  if(fade)safe(fade.pictureOnly===true&&fade.atMs===s.endMs&&fade.endMs===s.endMs&&next.startMs===s.endMs&&
   !singing&&next.lipSync==='none'&&validLockedFade(fadeMs,ds,next.endMs-next.startMs),'Invalid approved picture fade');
  const footageQuality=footageQualityPolicy(executive.preview,i,s);
  body.shots.push({id:s.id,continuity,...(footageQuality?{footageQuality}:{}),startMs:s.startMs,endMs:s.endMs,sourceMs:ds,engine:s.engine,refIndices,frame,singing,renderKey:s.renderKey,prompt:s.generatorPrompt,
   purpose:String(old.objective??'').slice(0,160),phase:old.musicalSection??'unknown',...(old.camera?{camera:old.camera}:{}),
   ...(Array.isArray(old.extras)?{extras:old.extras.map(x=>x.id)}:{}),...(fallback?{fallback}:{}),
   entry:'cut',exit:fade?'fade-black':'cut',...(fade?{exitFadeMs:fadeMs}:{}),
   nominalCostMicros:cost(prices[s.engine],ds)});
 }
 const result={...body,estimatedMicros:body.shots.reduce((sum,s)=>sum+s.nominalCostMicros,0)};
 result.reviewDigest=fingerprint(result);
 requireVariableRenderSnapshot(result,{prices});
 return result;
}
export function requireVariableRenderSnapshot(snapshot,{prices,maximumUSD}={}){
 const {reviewDigest,...body}=snapshot??{};
 safe(body.kind===variableRenderer&&sha256(reviewDigest)&&fingerprint(body)===reviewDigest&&sha256(body.timelineFingerprint)&&
  uuid(body.preparationId)&&(body.vocalCandidateDigest===undefined||sha256(body.vocalCandidateDigest))&&Number.isInteger(body.durationSeconds)&&body.durationSeconds>=10&&body.durationSeconds<=360&&
  ['vertical','landscape'].includes(body.format)&&Array.isArray(body.shots)&&body.shots.length>0&&body.shots.length<=72&&
  sha256(body.mediaProof?.score)&&Array.isArray(body.mediaProof.references)&&body.mediaProof.references.every(sha256)&&
  cents(body.estimatedMicros),'Invalid variable preparation fingerprint');
 let cursor=0,total=0;
 for(const [i,s] of body.shots.entries()){
  safe(s.startMs===cursor&&s.endMs===cursor+s.sourceMs&&Number.isInteger(s.sourceMs)&&s.sourceMs>=2000&&s.sourceMs<=10000&&s.sourceMs%1000===0&&
   mimeAllow.has(s.engine)&&(s.engine!=='kling'||s.sourceMs===5000)&&s.singing===(s.engine==='ltx')&&
   (s.frame===null||s.refIndices.includes(s.frame))&&(!['ltx','kling'].includes(s.engine)||Number.isSafeInteger(s.frame))&&
   Array.isArray(s.refIndices)&&s.refIndices.length&&s.refIndices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<body.mediaProof.references.length)&&
   (!s.singing||sha256(body.mediaProof.isolatedVocal))&&s.entry==='cut'&&
   (s.exit==='cut'?s.exitFadeMs===undefined:s.exit==='fade-black'&&s.singing===false&&body.shots[i+1]?.singing===false&&
    validLockedFade(s.exitFadeMs,s.sourceMs,body.shots[i+1].sourceMs))&&
   typeof s.prompt==='string'&&s.prompt.length>0&&s.prompt.length<=5000&&sha256(s.renderKey)&&cents(s.nominalCostMicros)&&
   (!prices||Object.hasOwn(prices,s.engine)&&cost(prices[s.engine],s.sourceMs)===s.nominalCostMicros),'Variable shot changed');
  if(s.footageQuality!==undefined)
   safe(validFootageQualityPolicy(s.footageQuality,body.shots[i-1]?.footageQuality),'Approved exact footage expectations changed');
  if(s.continuity!==undefined){
   const c=normalizeContinuityIntent(s.continuity);
   safe(fingerprint(c)===fingerprint(s.continuity)&&c.sceneId===s.id&&
    (i?c.mode!=='opening'&&c.previousSceneId===body.shots[i-1].id:c.mode==='opening'&&!c.previousSceneId)&&
    (c.mode!=='continue'||(body.shots[i-1]?.exit==='cut'&&!s.fallback)), 'Approved cinematic continuity changed');
  }
  if(s.fallback){
   const a=s.fallback;
   safe(s.sourceMs===5000&&!s.singing&&['minimax','kling'].includes(s.engine)&&
    a.engine===(s.engine==='minimax'?'kling':'minimax')&&s.refIndices.includes(s.frame)&&a.frame===(a.engine==='kling'?s.frame:null)&&
    cents(a.costMicros)&&(!prices||Object.hasOwn(prices,a.engine)&&cost(prices[a.engine],s.sourceMs)===a.costMicros),'Variable fallback changed');
  }
  cursor=s.endMs;total+=s.nominalCostMicros;
 }
 safe(cursor===body.durationSeconds*1000&&body.estimatedMicros===total&&
  (maximumUSD===undefined||Math.round(maximumUSD*1e6)>=total),'Incomplete variable timeline or cap');
 return snapshot;
}

/** Gate reads only from approved private staging. Atomic claim binds an operator's
 * enforceable provider cap to one order. Entering a flag cannot arm a job.
 */
export function createVariableAuthority({root,env=process.env,clock=Date.now}={}){
 const folder=path.join(root,'approved-variable-production');
 const armed=()=>env.CUTLOOPZ_OACAA_VARIABLE_RENDERER_ENABLED==='true'&&env.ENABLE_PAID_GENERATION==='true';
 return async function authorize({ownerUserId,orderId,snapshot,claim=false}={}){
  safe(armed()&&typeof ownerUserId==='string'&&ownerUserId===(env.CUTLOOPZ_OWNER_USER_ID||env.CUTLOOPZ_NOTIFICATION_OWNER_ID)&&
   /^[a-zA-Z0-9_-]{4,128}$/.test(ownerUserId)&&(!claim||uuid(orderId)),'Owner-only variable qualification is not enabled');
  requireVariableRenderSnapshot(snapshot);
  safe(path.isAbsolute(root)&&await realpath(root)===root&&((await lstat(root)).mode&0o077)===0&&
    await realpath(folder)===folder&&((await lstat(folder)).mode&0o077)===0,'Untrusted variable qualification directory');
  const file=path.join(folder,snapshot.preparationId+'.json');
  async function readPrivate(p){
   const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{
    const st=await f.stat();safe(st.isFile()&&st.nlink===1&&(st.mode&0o077)===0&&st.size<=8192,'Untrusted qualified render authorization');
    const raw=await f.readFile('utf8');return JSON.parse(raw);
   }finally{await f.close();}
  }
  const a=await readPrivate(file),now=clock();
  safe(a.version===1&&a.ownerUserId===ownerUserId&&a.reviewDigest===snapshot.reviewDigest&&
   a.preparationId===snapshot.preparationId&&a.assetDigest===fingerprint(snapshot.mediaProof)&&
   a.provider==='fal'&&a.providerHardCapVerified===true&&sha256(a.providerCapEvidenceDigest)&&a.privateDisclosureApproved===true&&
   (a.correctionReserveMicros===undefined||(cents(a.correctionReserveMicros)&&
     snapshot.estimatedMicros+a.correctionReserveMicros<=a.maxTotalMicros))&&
   a.qualityGateApproved===true&&a.noAutomaticResubmit===true&&cents(a.maxTotalMicros)&&a.maxTotalMicros>=snapshot.estimatedMicros&&
   Number.isSafeInteger(a.expiresAt)&&a.expiresAt>now&&a.expiresAt<=now+86400000,
   'Exact provider cap, media, and quality authorization required');
  const approvedLeadMultiplicity=snapshot.shots.filter(s=>s.footageQuality?.leadMultiplicityApproval).map(s=>({
   shotId:s.id,approvalDigest:fingerprint(s.footageQuality.leadMultiplicityApproval)
  }));
  safe(Array.isArray(a.approvedLeadMultiplicity??[])&&fingerprint(a.approvedLeadMultiplicity??[])===fingerprint(approvedLeadMultiplicity),
   'Exact intentional lead multiplicity requires a separate private approval');
  const endingFrameTargets=a.endingFrameTargets??[];
  safe(Array.isArray(endingFrameTargets)&&new Set(endingFrameTargets).size===endingFrameTargets.length&&
   endingFrameTargets.every(id=>snapshot.shots.some((s,i)=>i>0&&s.id===id&&s.engine==='kling'&&s.frame!==null&&
    s.continuity?.mode==='continue'&&s.exit==='cut'&&snapshot.shots[i-1]?.exit==='cut')),
   'Only the exact approved Kling continuation can request ending-frame conditioning');
  if(claim){
   const claimPath=path.join(folder,snapshot.preparationId+'.used.json');
   let f;
   try{f=await open(claimPath,'wx',0o600);await f.writeFile(JSON.stringify({orderId,reviewDigest:snapshot.reviewDigest}));await f.sync();}
   catch(e){if(e.code!=='EEXIST')throw e;const used=await readPrivate(claimPath);safe(used.orderId===orderId&&used.reviewDigest===snapshot.reviewDigest,'Variable authorization already bound to another order');}
   finally{await f?.close();}
  }
  return {allow:true,maxTotalMicros:a.maxTotalMicros,estimateMicros:snapshot.estimatedMicros,
   correctionReserveMicros:a.correctionReserveMicros??0,...(endingFrameTargets.length?{endingFrameTargets}: {})};
 };
}

// An original known, completed receipt is never resubmitted. Independently
// authorized corrections use a new effect and one restricted instruction.
export const variableCorrectionNotes=Object.freeze({
 'action-continuity':'Continue from the actual preceding ending pose, travel direction and action phase; do not reset, rewind, or replay the action. Preserve the approved story, cast, wardrobe, location and musical cut.',
 'spatial-continuity':'Restore the preceding physical blocking and screen geography. Continue from the existing marks and entrances; do not relocate people or props.',
 'screen-direction':'Match the established travel direction and eyelines. Preserve the camera side and approved action.',
 'emotional-progression':'Carry forward the preceding performance beat. Do not replay a resolved emotional beat or change the artist’s intended emotion.',
 identity:'Use the approved lead reference; do not alter face, body or identity.',
 wardrobe:'Restore the approved wardrobe and continuity without changing the setting.',
 camera:'Restore the approved composition without changing cast, actions or edit time.',
 'background-purpose':'Use only approved background roles, with distinct, purposeful timing.',
 'lead-uniqueness':'Depict only the exact lead count authorized in the locked plan, normally one physically present lead. Remove unintended duplicates only; preserve explicitly approved multiples, supporting actors, wardrobe, position, and edit.',
 'wardrobe-continuity':'Match the exact approved shot garment and established adjacent look, including the lower garment length. If a change was expressly approved, show only that exact new look at the designated cut; never change it mid-shot.',
 'performance-purpose':'Perform the approved action and reaction instead of filler walking or repeated gestures. Preserve timing, storyline, lead identity and supporting marks.',
 'performance-variety':'Do not repeat the preceding entrance, walk or gesture. Carry action forward only as the approved story requires, without changing continuity or edit.',
 'shot-scale':'Restore the approved shot size, eyeline and framing; do not substitute a generic full-body shot for an approved facial close-up.',
 'planned-interaction':'Restore the exact approved interaction and its natural response using only the existing cast and marks. Do not invent contact, alter wardrobe, or change the cut.',
 'physical-interaction':'Keep approved marks, actions and geography; correct only the observed contact.',
});
export function createVariableCorrectionAuthority({root,clock=Date.now}={}){
 return async({job,clip,issues}={})=>{
  const prep=job?.oacaaVariable?.preparationId;
  safe(uuid(prep)&&uuid(job.id)&&uuid(job.variableOrder?.id)&&['minimax','kling'].includes(clip?.engine)&&
   typeof clip.pilotId==='string'&&(clip.engine==='minimax'?/^minimax:max:[A-Za-z0-9_-]{1,160}$/:/^kling:[A-Za-z0-9_-]{1,160}$/).test(clip.pilotId)&&
   Array.isArray(issues)&&issues.length===1&&Object.hasOwn(variableCorrectionNotes,issues[0]),
   'No safe localized correction');
  const dir=path.join(root,'approved-variable-production');
  safe(await realpath(dir)===dir&&((await lstat(dir)).mode&0o077)===0,'Untrusted variable correction directory');
  const p=path.join(dir,prep+'.correction.json');
  const f=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const st=await f.stat();
   safe(st.isFile()&&st.nlink===1&&(st.mode&0o077)===0&&st.size<=8192,'Untrusted correction approval');
   const a=JSON.parse(await f.readFile('utf8'));
   safe(a.version===1&&a.orderId===job.variableOrder.id&&a.jobId===job.id&&a.reviewDigest===job.oacaaVariable.reviewDigest&&
    a.priorReceipt===clip.pilotId&&a.renderKey===clip.variableRenderKey&&a.shotNumber===clip.number&&a.issue===issues[0]&&
    a.priorBillingSettled===true&&sha256(a.providerSettlementDigest)&&a.exactRetryApproved===true&&
    a.expiresAt>clock()&&a.expiresAt<=clock()+86400000&&Number.isSafeInteger(a.expiresAt),'Scoped correction approval needed');
   const snapshot=job.oacaaVariable.shots[clip.number-1];
   const alternate=a.targetEngine&&a.targetEngine!==clip.engine?snapshot.fallback:null;
   safe(!a.targetEngine||a.targetEngine===clip.engine||alternate?.engine===a.targetEngine,'Correction engine was not reviewed as compatible');
   return {allow:true,code:issues[0],approvalDigest:fingerprint(a),...(alternate?{fallback:alternate}:{})};
  }finally{await f.close();}
 };
}
