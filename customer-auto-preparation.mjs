import path from 'node:path';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {validateScenePreparation} from './customer-scene-preparation.mjs';
// Frame resolver must return an existing, approved scene asset; never submits paid jobs.
export function createAutomaticPreparation({root,loadIntake,loadNarrative,resolveApprovedFrame}={}){
 if(!path.isAbsolute(root||'')||![loadIntake,loadNarrative,resolveApprovedFrame].every(f=>typeof f==='function'))throw Error('Trusted preparation dependencies required');
 return async order=>{
  if(!order?.id)throw Error('Order ID required');
  const intake=await loadIntake(order);
  const beats=await loadNarrative(order,intake);
  const plan=planCustomerScenes(intake,beats);
  const sceneFrames=[];
  for(let i=0;i<plan.sceneEngines.length;i++){
   if(plan.sceneEngines[i]!=='ltx'){sceneFrames.push(null);continue;}
   const frame=await resolveApprovedFrame({order,intake,sceneIndex:i,beat:beats[i]});
   if(frame?.approved!==true||frame.orderId!==order.id||frame.sceneIndex!==i)throw Error('Approved order-specific scene frame required');
   sceneFrames.push(frame.path);
  }
  return validateScenePreparation({...plan,sceneFrames},{root});
 };
}
