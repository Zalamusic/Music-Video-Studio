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
export function createCustomerRenderServices({root,fal,fetchImpl=fetch,credentials,minimax,prepareOrder,prepare,enginePrices,pricingVerified=false,ambienceCatalog=[],reviewContinuity,retryEnabled=true,sceneWindow=1}={}){
 if(!path.isAbsolute(root||'')||typeof prepareOrder!=='function'||typeof prepare!=='function')throw Error('Trusted media preparation and persistent root required');
 const submitOnce=createSingleFalSubmit({fetchImpl,credentials});
 minimax=minimax??createMinimaxAdapter({fal,fetchImpl,submitOnce});
 if(!['submit','status','download'].every(k=>typeof minimax?.[k]==='function'))throw Error('MiniMax adapter required');
 if(pricingVerified!==true||!Object.keys(enginePrices??{}).length||!Object.entries(enginePrices).every(([k,v])=>['minimax','ltx','kling'].includes(k)&&Number.isFinite(v)&&v>0))throw Error('Verified five-second engine prices required');
 const ltx=createLtxAdapter({fal,fetchImpl,submitOnce});
 const kling=createKlingAdapter({fal,fetchImpl,submitOnce});
 const adapter=createHybridAdapter({minimax,ltx,kling});
 const continuity=createContinuityRegistry({root});
 const coordinator=createPilotOrchestrator({baseDir:path.join(root,'jobs'),adapter,pricingVerified,enginePrices,validatePerformanceAudio:file=>validatePerformanceAudio(file,{root}),allReferences:true,retryEnabled,sceneWindow,ambienceCatalog,resolveContinuityFrame:continuity.resolve});
 const continuityReview=createContinuityReview({root,coordinator,adapter,registry:continuity});
 const prepareContinuity=async q=>{const job=await coordinator.read(q.jobId);const previous=job.clips[q.sceneIndex-1];try{return await continuity.resolve({...q,sourceSceneIndex:q.sceneIndex-1,sourcePilotId:previous?.pilotId});}catch(e){if(e.code!=='ENOENT')throw e;}return continuityReview.prepare({...q,review:reviewContinuity??(async()=>true)});};
 return {adapter,coordinator,continuity,continuityReview,prepareContinuity,prepareOrder,prepare:async order=>validateScenePreparation(await prepare(order),{root})};
}
