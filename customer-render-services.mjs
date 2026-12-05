import {constants} from 'node:fs';
import {open,lstat,realpath} from 'node:fs/promises';
import {createVariableContinuityFrames} from './customer-variable-continuity-frame.mjs';
import {createVariableQuality} from './customer-variable-qa.mjs';
import {attestVariableInputs} from './customer-variable-production.mjs';
import {createSingleFalSubmit} from './customer-fal-submit.mjs';
import {createContinuityReview} from "./customer-continuity-review.mjs";
import {createContinuityRegistry} from './customer-continuity-registry.mjs';
import {validateScenePreparation} from './customer-scene-preparation.mjs';
import path from 'node:path';
import {createMinimaxAdapter} from './cutloopz-minimax-adapter.mjs';
import {createHybridAdapter} from './cutloopz-hybrid-adapter.mjs';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {createKlingAdapter} from './cutloopz-kling-adapter.mjs';
import {validatePerformanceAudio} from './customer-performance-vocals.mjs';
import {createLtxAdapter} from './cutloopz-ltx-adapter.mjs';
export function createCustomerRenderServices({root,ocme,fal,fetchImpl=fetch,credentials,minimax,prepareOrder,prepare,enginePrices,pricingVerified=false,authorizeVariable,authorizeVariableCorrection,ambienceCatalog=[],reviewContinuity,retryEnabled=true,sceneWindow=1}={}){
 if(!path.isAbsolute(root||'')||typeof prepareOrder!=='function'||typeof prepare!=='function')throw Error('Trusted media preparation and persistent root required');
 const submitOnce=createSingleFalSubmit({fetchImpl,credentials});
 minimax=minimax??createMinimaxAdapter({fal,fetchImpl,submitOnce});
 if(!['submit','status','download'].every(k=>typeof minimax?.[k]==='function'))throw Error('MiniMax adapter required');
 if(pricingVerified!==true||!Object.keys(enginePrices??{}).length||!Object.entries(enginePrices).every(([k,v])=>['minimax','ltx','kling'].includes(k)&&Number.isFinite(v)&&v>0))throw Error('Verified five-second engine prices required');
 const ltx=createLtxAdapter({fal,fetchImpl,submitOnce});
 const kling=createKlingAdapter({fal,fetchImpl,submitOnce});
 const adapter=createHybridAdapter({minimax,ltx,kling});
 const continuity=createContinuityRegistry({root});
 const variableMedia=createVariableQuality({root,adapter});
 const framePort=createVariableContinuityFrames({root,authorize:async({preparationId,shotNumber},candidate)=>{
  if(candidate.binding.revisionId!==preparationId||candidate.binding.targetShotNumber!==shotNumber)throw Error('Ending-frame authority does not match approved shot');
  const dir=path.join(root,'approved-variable-production');
  if(await realpath(dir)!==dir||((await lstat(dir)).mode&0o077)!==0)throw Error('Untrusted private ending-frame grant directory');
  const f=await open(path.join(dir,preparationId+'.'+shotNumber+'.ending-frame.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const st=await f.stat();
   if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||st.size<1||st.size>4096)throw Error('Untrusted ending-frame grant');
   return JSON.parse(await f.readFile('utf8'));
  }finally{await f.close();}
 }});
 const resolveVariableEndingFrame=async({job,clip})=>{
  const previous=job.clips[clip.number-2];
  const retained=await variableMedia.retain(job,previous);
  const args={job,previousFile:retained.cached,previousAssetDigest:retained.proof,targetShotNumber:clip.number};
  await framePort.prepare(args);
  try{
   const approved=await framePort.resolve(args,{preparationId:job.oacaaVariable.preparationId,shotNumber:clip.number});
   return {...approved,approved:true};
  }catch{
   throw Object.assign(Error('An exact private continuation-frame grant is required.'),{code:'OBIN_ENDING_FRAME_WAITING'});
  }
 };
 const coordinator=createPilotOrchestrator({baseDir:path.join(root,'jobs'),adapter,ocme,pricingVerified,enginePrices,validatePerformanceAudio:(file,proof)=>validatePerformanceAudio(file,{root,...proof}),allReferences:true,retryEnabled,authorizeVariable,authorizeVariableCorrection,attestVariable:plan=>attestVariableInputs(root,plan),sceneWindow,ambienceCatalog,resolveContinuityFrame:continuity.resolve,resolveVariableEndingFrame});
 const continuityReview=createContinuityReview({root,coordinator,adapter,registry:continuity});
 const prepareContinuity=async q=>{const job=await coordinator.read(q.jobId);const previous=job.clips[q.sceneIndex-1];try{return await continuity.resolve({...q,sourceSceneIndex:q.sceneIndex-1,sourcePilotId:previous?.pilotId});}catch(e){if(e.code!=='ENOENT')throw e;}return continuityReview.prepare({...q,review:reviewContinuity??(async()=>true)});};
 return {adapter,coordinator,ocme,continuity,continuityReview,prepareContinuity,prepareOrder,prepare:async order=>validateScenePreparation(await prepare(order),{root})};
}
