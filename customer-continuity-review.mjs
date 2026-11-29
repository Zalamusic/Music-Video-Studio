import path from 'node:path';
import {realpath,mkdtemp,rm} from 'node:fs/promises';
import {extractContinuityFrame} from './customer-continuity-frame.mjs';
export function createContinuityReview({root,coordinator,adapter,registry}={}){
 async function prepare({jobId,sceneIndex,review}={}){
  if(!/^[0-9a-f-]{36}$/i.test(jobId||'')||!Number.isInteger(sceneIndex)||sceneIndex<1||typeof review!=='function')throw Error('Trusted review required');
  const job=await coordinator.read(jobId), previous=job.clips[sceneIndex-1], next=job.clips[sceneIndex];
  if(job.id!==jobId||previous?.status!=='ready'||!previous.pilotId||next?.frameContinuation!==true||next.status!=='created')throw Error('Invalid continuation state');
  const base=await realpath(root), dir=await realpath(path.join(base,'jobs',jobId));
  if(dir!==path.join(base,'jobs',jobId))throw Error('Invalid job storage');
  const work=await mkdtemp(path.join(dir,'review-'));
  try{
   const source=path.join(work,'source.mp4');
   await adapter.download(previous.pilotId,source);
   const frame=await extractContinuityFrame({root:work,source,orderId:jobId,sourceOrderId:jobId,sceneIndex,sourceSceneIndex:sceneIndex-1,approved:true});
   const q={jobId,sceneIndex,sourceSceneIndex:sceneIndex-1,sourcePilotId:previous.pilotId,path:frame.path};
   if(await review({...q,source})!==true)throw Error('Continuity review rejected');
   const current=await coordinator.read(jobId);
   if(current.clips[sceneIndex-1]?.pilotId!==previous.pilotId||current.clips[sceneIndex]?.status!=='created')throw Error('Scene state changed');
   const result=await registry.approve({...q,approved:true});
   await rm(source,{force:true});return result;
  }catch(e){await rm(work,{recursive:true,force:true});throw e;}
 }
 return {prepare};
}
