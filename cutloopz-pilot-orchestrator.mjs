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
export function createPilotOrchestrator({baseDir,adapter,clock=()=>new Date().toISOString(),unitPriceUSD=0.5,pricingVerified=false,variableClips=false,allReferences=false,continuationPriceUSD=0,enginePrices=null,ambienceCatalog=[],resolveContinuityFrame}={}){
 if(!path.isAbsolute(baseDir||'')||!adapter?.submit||!adapter?.status)throw Error('Missing orchestrator dependencies');
 if(!Number.isFinite(unitPriceUSD)||unitPriceUSD<=0)throw Error('Clip price must be a finite positive number');
 const inFlight=new Set();
 const file=id=>{if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('Invalid job ID');return path.join(baseDir,id,'job.json')};
 async function write(job){const p=file(job.id);await fs.mkdir(path.dirname(p),{recursive:true});const tmp=p+'.'+randomUUID()+'.tmp';await fs.writeFile(tmp,JSON.stringify(job,null,2));await fs.rename(tmp,p);return job;}
 async function read(id){return JSON.parse(await fs.readFile(file(id),'utf8'))}
 async function create({durationSeconds,approved,photoPath,songPath,maximumEstimatedUSD=0,format='landscape',creativeDirection='',scenePrompts=[],photoPaths=[],referenceIndices=[],continuationScenes=[],sceneEngines=[],sceneFrames=[],genre='',sceneIntelligence=[],frameContinuationScenes=[]}={}){
  if(!['landscape','vertical'].includes(format))throw Error('Video orientation must be landscape or vertical');
  if(!Number.isInteger(durationSeconds)||durationSeconds<15||durationSeconds>360||durationSeconds%5)throw Error('Duration must be 15–360 seconds in five-second increments');
  if(!path.isAbsolute(photoPath||'')||!path.isAbsolute(songPath||''))throw Error('Absolute input paths required');
  const step=variableClips&&durationSeconds===60?7.5:5;
  const refs=photoPaths.length?photoPaths:[photoPath];
  if(refs.length>6||refs.some(p=>!path.isAbsolute(p)))throw Error("Invalid reference paths");
  if(referenceIndices.length && (referenceIndices.length!==durationSeconds/step||referenceIndices.some(i=>!Number.isInteger(i)||i<0||i>=refs.length)))throw Error("Invalid shot reference selection");
  if(!Array.isArray(continuationScenes)||new Set(continuationScenes).size!==continuationScenes.length||continuationScenes.some(n=>!Number.isInteger(n)||n<2||n>durationSeconds/step))throw Error('Invalid continuation scenes');
  if(continuationScenes.length&&(!allReferences||!Number.isFinite(continuationPriceUSD)||continuationPriceUSD<=0))throw Error('Verified continuation surcharge required');
  const count=durationSeconds/step;
  if(!Array.isArray(frameContinuationScenes)||new Set(frameContinuationScenes).size!==frameContinuationScenes.length||frameContinuationScenes.some(n=>!Number.isInteger(n)||n<2||n>count||continuationScenes.includes(n))||(frameContinuationScenes.length&&typeof resolveContinuityFrame!=='function'))throw Error('Invalid frame continuation plan');
  if(enginePrices){
   if(sceneEngines.length!==count||sceneEngines.some(e=>!['minimax','ltx'].includes(e)||!Number.isFinite(enginePrices[e])||enginePrices[e]<=0))throw Error('Verified engine plan required');
   if(sceneEngines.some((e,i)=>e==='ltx'&&!frameContinuationScenes.includes(i+1)&&!path.isAbsolute(sceneFrames[i]||'')))throw Error('Prepared LTX scene frames required');
   if(continuationScenes.some(n=>sceneEngines[n-1]!=='minimax'||sceneEngines[n-2]!=='minimax'))throw Error('Invalid cross-engine video continuation');
  }
  if(!Array.isArray(sceneIntelligence)||sceneIntelligence.length>count)throw Error('Invalid scene intelligence');
  const intelligence=Array.from({length:count},(_,i)=>{
   const data=sceneIntelligence[i]||{};
   const assets=selectAmbience({genre,environment:data.environment,mood:data.mood,excludedTags:data.excludedTags||[],identityCount:referenceIndices.length?1:refs.length,catalog:ambienceCatalog});
   return {cinematography:cinematographyGuidance(data.cinematography),realism:realismGuidance({genre,explicitStyle:Boolean(creativeDirection||scenePrompts.length)}),ambience:assets.map(a=>({id:a.id,imageUrl:a.imageUrl,environment:a.environment,mood:a.mood})),ensemble:ensembleGuidance(data.cast||[])};
  });
  const estimate=(enginePrices?sceneEngines.reduce((sum,e)=>sum+enginePrices[e]*step/5,0):durationSeconds/5*unitPriceUSD)+continuationScenes.length*continuationPriceUSD;
  if(approved!==true || !Number.isFinite(maximumEstimatedUSD) || maximumEstimatedUSD<=0 || maximumEstimatedUSD<estimate)throw Error('Explicit finite budget approval required');
  const job={id:randomUUID(),createdAt:clock(),durationSeconds,format,estimatedUSD:estimate,maximumEstimatedUSD,unitPriceUSD,continuationPriceUSD,pricingVerified,photoPath,songPath,creativeDirection:String(creativeDirection||'').slice(0,2000),scenePrompts:Array.isArray(scenePrompts)?scenePrompts.slice(0,72):[],status:'created',clips:Array.from({length:durationSeconds/step},(_,i)=>({number:i+1,frameContinuation:frameContinuationScenes.includes(i+1),intelligence:intelligence[i],...(enginePrices?{engine:sceneEngines[i],sceneFramePath:sceneFrames[i],estimatedUSD:enginePrices[sceneEngines[i]]*step/5}:{}),continuation:continuationScenes.includes(i+1),startSeconds:i*step,durationSeconds:step,photoPath:refs[referenceIndices[i]??0],...(allReferences?{photoPaths:referenceIndices.length?[refs[referenceIndices[i]]]:refs}:{}),status:'created',pilotId:null}))};
  return write(job);
 }
 async function advance(id,{approvePrevious=false}={}){
  if(inFlight.has(id))throw Error('Job is already being advanced');inFlight.add(id);
  try{
   const job=await read(id);if(job.status==='failed'||job.status==='ready')return job;
   const clip=job.clips.find(c=>c.status!=='ready');
   if(!clip){job.status='ready';return write(job)}
   if(clip.status==='submitting'){job.status='needs-review';return write(job)}
   if(clip.status==='needs-review'){job.status='needs-review';return job}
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
    if(enginePrices&&clip.engine==='ltx'&&!(await fs.stat(clip.sceneFramePath)).isFile())throw Error('Missing prepared scene frame');
    const spend=enginePrices?job.clips.filter(c=>c.status!=='created'||c===clip).reduce((n,c)=>n+c.estimatedUSD,0):(submittedSeconds+(clip.durationSeconds??5))/5*unitPriceUSD;
    if(spend+extra>job.maximumEstimatedUSD+1e-8)throw Error('Paid generation blocked: approved budget exceeded');
    // Save before calling provider. On network uncertainty, require manual reconciliation.
    const basePrompt=compileScenePrompt({creativeDirection:job.creativeDirection,scenePrompts:job.scenePrompts||[],startSeconds:clip.startSeconds}).prompt;
    const creativePrompt=[basePrompt,clip.intelligence?.ensemble,clip.intelligence?.cinematography,clip.intelligence?.realism].filter(Boolean).join('\n');
    if(creativePrompt.length>5000)throw Error('Scene prompt exceeds supported limit');
    clip.status='submitting';job.status='submitting';await write(job);
    try{const submitted=await adapter.submit({engine:clip.engine,sceneFramePath:clip.sceneFramePath,songPath:job.songPath,photoPath:clip.photoPath||job.photoPath,photoPaths:clip.photoPaths,durationSeconds:clip.durationSeconds??5,startSeconds:clip.startSeconds,format:job.format||'landscape',creativePrompt,ambienceImageUrls:clip.engine==='minimax'?(clip.intelligence?.ambience||[]).map(a=>a.imageUrl):[],previousId:clip.continuation?previous.pilotId:undefined,approvedContinuation:clip.continuation&&approvePrevious,allowPaidTest:'yes'});
     if(!submitted?.id || !['queued','processing'].includes(submitted.status))throw Error('Pilot did not return a confirmed paid request');
     clip.pilotId=submitted.id;clip.status='submitted';job.status='processing';return write(job);
    }catch(e){clip.status='needs-review';clip.error=String(e.message||e);job.status='needs-review';return write(job)}
   }
   if(clip.status==='submitted'||clip.status==='processing'){
    try{const status=await adapter.status(clip.pilotId);
     if(status.status==='ready'){clip.status='ready';clip.videoReady=true;job.status=job.clips.every(c=>c.status==='ready')?'ready':'processing'}
     else if(status.status==='failed'){clip.status='failed';job.status='failed';clip.error=status.error||'Provider failed'}
     else {clip.status='processing';job.status='processing'}
     return write(job);
    }catch(e){job.status='needs-review';clip.status='needs-review';clip.error=String(e.message||e);return write(job)}
   }
   return job;
  }finally{inFlight.delete(id)}
 }
 return {create,read,advance};
}
