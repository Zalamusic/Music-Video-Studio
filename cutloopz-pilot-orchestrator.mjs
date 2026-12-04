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
   (!(c.frameContinuation||c.continuation)||clips[i-1]?.status==='ready'));
  if(next)return next;
 }
 if(!running.length)return clips.find(c=>c.status!=='ready');
 return running.reduce((next,clip)=>(clip.lastPolledAt??0)<(next.lastPolledAt??0)?clip:next);
}
export function createPilotOrchestrator({baseDir,adapter,clock=()=>new Date().toISOString(),unitPriceUSD=0.5,pricingVerified=false,variableClips=false,allReferences=false,continuationPriceUSD=0,enginePrices=null,ambienceCatalog=[],resolveContinuityFrame,validatePerformanceAudio,retryEnabled=true,sceneWindow=1}={}){
 if(!path.isAbsolute(baseDir||'')||!adapter?.submit||!adapter?.status)throw Error('Missing orchestrator dependencies');
 if(!Number.isFinite(unitPriceUSD)||unitPriceUSD<=0)throw Error('Clip price must be a finite positive number');
 if(!Number.isSafeInteger(sceneWindow)||sceneWindow<1||sceneWindow>3)throw Error('Scene concurrency must be from 1 to 3');
 const nextScene=job=>nextProductionClip(job,sceneWindow);
 const inFlight=new Set();
 const file=id=>{if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Invalid job ID');return path.join(baseDir,id,'job.json')};
 async function write(job){const p=file(job.id);await fs.mkdir(path.dirname(p),{recursive:true});const tmp=p+'.'+randomUUID()+'.tmp';await fs.writeFile(tmp,JSON.stringify(job,null,2));await fs.rename(tmp,p);return job;}
 async function read(id){return JSON.parse(await fs.readFile(file(id),'utf8'))}
 async function create({durationSeconds,approved,photoPath,songPath,maximumEstimatedUSD=0,format='landscape',creativeDirection='',scenePrompts=[],photoPaths=[],referenceIndices=[],continuationScenes=[],sceneEngines=[],sceneFrames=[],genre='',sceneIntelligence=[],frameContinuationScenes=[],lookFramePaths=[],directionMethod,performanceAudioPath}={}){
  if(!['landscape','vertical'].includes(format))throw Error('Video orientation must be landscape or vertical');
  if(!Number.isInteger(durationSeconds)||durationSeconds<10||durationSeconds>360||durationSeconds%5)throw Error('Duration must be 10–360 seconds in five-second increments');
  if(!path.isAbsolute(photoPath||'')||!path.isAbsolute(songPath||''))throw Error('Absolute input paths required');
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
   return {edit:validateEdit(data.edit),singing:data.cinematography?.singing??null,blocking:data.blocking??null,routing:data.routing??null,...(data.directing?{directing:data.directing}:{}),blockingText:typeof data.blockingText==='string'?data.blockingText.slice(0,1800):'',cinematography:cinematographyGuidance(data.cinematography),realism:realismGuidance({genre,explicitStyle:Boolean(creativeDirection||scenePrompts.length)}),ambience:assets.map(a=>({id:a.id,imageUrl:a.imageUrl,environment:a.environment,mood:a.mood})),ensemble:ensembleGuidance(data.cast||[])};
  });
  const estimate=(enginePrices?sceneEngines.reduce((sum,e)=>sum+enginePrices[e]*step/5,0):durationSeconds/5*unitPriceUSD)+continuationScenes.length*continuationPriceUSD;
  if(approved!==true || !Number.isFinite(maximumEstimatedUSD) || maximumEstimatedUSD<=0 || maximumEstimatedUSD+1e-8<estimate)throw Error('Explicit finite budget approval required');
  const job={id:randomUUID(),createdAt:clock(),...(['obin-local-director','obin-executive-director'].includes(directionMethod)?{directionMethod}:{}),durationSeconds,format,estimatedUSD:estimate,maximumEstimatedUSD,unitPriceUSD,continuationPriceUSD,pricingVerified,photoPath,songPath,...(performanceAudioPath?{performanceAudioPath}:{}),creativeDirection:String(creativeDirection||'').slice(0,2000),scenePrompts:Array.isArray(scenePrompts)?scenePrompts.slice(0,72):[],status:'created',clips:Array.from({length:durationSeconds/step},(_,i)=>({number:i+1,frameContinuation:frameContinuationScenes.includes(i+1),intelligence:intelligence[i],...(lookFramePaths[i]?{lookFramePath:lookFramePaths[i]}:{}),...(enginePrices?{engine:sceneEngines[i],sceneFramePath:sceneFrames[i],estimatedUSD:enginePrices[sceneEngines[i]]*step/5}:{}),continuation:continuationScenes.includes(i+1),startSeconds:i*step,durationSeconds:step,photoPath:refs[referenceIndices[i]??0],...(allReferences?{photoPaths:referenceIndices.length?[refs[referenceIndices[i]]]:refs}:{}),status:'created',pilotId:null}))};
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
    const submittedSeconds=job.clips.filter(c=>c.status!=='created').reduce((n,c)=>n+(c.durationSeconds??5),0);
    const previous=job.clips[clip.number-2];
    if(clip.continuation&&(!approvePrevious||previous?.status!=='ready'||!previous.pilotId||job.continuationPriceUSD!==continuationPriceUSD||continuationPriceUSD<=0))throw Error('Continuation requires explicit approval of preceding footage and verified surcharge');
    const extra=job.clips.filter(c=>c.continuation&&(c.status!=='created'||c===clip)).length*continuationPriceUSD;
    if(enginePrices&&job.clips.some(c=>!Number.isFinite(enginePrices[c.engine])||enginePrices[c.engine]<=0||c.estimatedUSD!==enginePrices[c.engine]*c.durationSeconds/5))throw Error('Engine pricing changed; approval required');
    if(clip.frameContinuation){
     if(previous?.status!=='ready'||!previous.pilotId||typeof resolveContinuityFrame!=='function')throw Error('Ready preceding scene required');
     const frame=await resolveContinuityFrame({jobId:job.id,sceneIndex:clip.number-1,sourceSceneIndex:clip.number-2,sourcePilotId:previous.pilotId});
     if(frame?.approved!==true||frame.orderId!==job.id||frame.sceneIndex!==clip.number-1||frame.sourceSceneIndex!==clip.number-2||!path.isAbsolute(frame.path||''))throw Error('Approved continuity frame required');
     const {validateReferenceImage}=await import('./customer-media-validation.mjs');
     await validateReferenceImage(frame.path);
     clip.sceneFramePath=frame.path;
    }
    if(enginePrices&&['ltx','kling'].includes(clip.engine)&&!(await fs.stat(clip.sceneFramePath)).isFile())throw Error('Missing prepared scene frame');
    const spend=enginePrices?job.clips.filter(c=>c.status!=='created'||c===clip).reduce((n,c)=>n+c.estimatedUSD,0):(submittedSeconds+(clip.durationSeconds??5))/5*unitPriceUSD;
    if(spend+extra+(job.retryReservedUSD??0)>job.maximumEstimatedUSD+1e-8)throw Error('Paid generation blocked: approved budget exceeded');
    // Save before calling provider. On network uncertainty, require manual reconciliation.
    const basePrompt=clip.intelligence?.blocking?job.scenePrompts.find(s=>s.startSeconds===clip.startSeconds)?.prompt:compileScenePrompt({creativeDirection:job.creativeDirection,scenePrompts:job.scenePrompts||[],startSeconds:clip.startSeconds}).prompt;
    const creativePrompt=[basePrompt,clip.intelligence?.blockingText,clip.intelligence?.ensemble,clip.intelligence?.cinematography,clip.intelligence?.realism,clip.correctionPrompt].filter(Boolean).join('\n');
    if(creativePrompt.length>5000)throw Error('Scene prompt exceeds supported limit');
    const motionAudio=clip.engine==='ltx'&&clip.intelligence?.singing===true&&job.performanceAudioPath
     ?await validatePerformanceAudio(job.performanceAudioPath):job.songPath;
    clip.status='submitting';job.status='submitting';await write(job);
    try{const submitted=await adapter.submit({engine:clip.engine,sceneFramePath:clip.sceneFramePath,lookFramePath:clip.lookFramePath,songPath:motionAudio,photoPath:clip.photoPath||job.photoPath,photoPaths:clip.photoPaths,durationSeconds:clip.durationSeconds??5,startSeconds:clip.startSeconds,format:job.format||'landscape',creativePrompt,ambienceImageUrls:clip.engine==='minimax'?(clip.intelligence?.ambience||[]).map(a=>a.imageUrl):[],previousId:clip.continuation?previous.pilotId:undefined,approvedContinuation:clip.continuation&&approvePrevious,allowPaidTest:'yes'});
     if(!submitted?.id || !['queued','processing'].includes(submitted.status))throw Error('Pilot did not return a confirmed paid request');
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
   if(!retryEnabled||job.status!=='ready'||!clip||clip.status!=='ready'||clip.pilotId!==pilotId||job.clips.some(c=>c.retryHistory?.length)||!pricingVerified||job.pricingVerified!==true||!enginePrices||job.clips.some(c=>c.estimatedUSD!==enginePrices[c.engine]*c.durationSeconds/5)||!Array.isArray(issues)||!issues.length||issues.some(x=>typeof x!=='string'||x.length>500))throw Error('Retry not eligible');
   if(job.clips[scene]?.continuation||job.clips[scene]?.frameContinuation||clip.continuation||clip.frameContinuation)throw Error('Continuity-dependent retry requires review');
   const cost=clip.estimatedUSD;if(!Number.isFinite(cost)||cost<=0||!Number.isFinite(job.estimatedUSD)||!Number.isFinite(job.maximumEstimatedUSD)||job.estimatedUSD+(job.retryReservedUSD??0)+cost>job.maximumEstimatedUSD+1e-8)throw Error('Insufficient approved retry budget');
   job.retryReservedUSD=(job.retryReservedUSD??0)+cost;clip.retryHistory=[{pilotId,cost,issues,at:clock()}];clip.correctionPrompt='Correct visible defects while preserving original direction: '+issues.join('; ').slice(0,1000);clip.pilotId=null;clip.videoReady=false;clip.status='created';job.status='processing';return await write(job);
  }finally{inFlight.delete(id)}
 }
 return {create,read,advance,retryRejected,nextScene};
}
