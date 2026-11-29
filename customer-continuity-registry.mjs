import path from 'node:path';
import {realpath,readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {validateReferenceImage} from './customer-media-validation.mjs';
export function createContinuityRegistry({root}={}){
 if(!path.isAbsolute(root||''))throw Error('Private root required');
 async function locate(q){
  if(!/^[a-f0-9-]{36}$/i.test(q.jobId||'')||!Number.isInteger(q.sceneIndex)||q.sceneIndex<1||q.sourceSceneIndex!==q.sceneIndex-1||!q.sourcePilotId)throw Error('Invalid continuity identity');
  const base=await realpath(root), job=await realpath(path.join(base,'jobs',q.jobId));
  if(job!==path.join(base,'jobs',q.jobId))throw Error('Invalid job storage');
  const dir=path.join(job,'continuity');await mkdir(dir,{recursive:true});if(await realpath(dir)!==dir)throw Error('Invalid registry storage');
  return {job,record:path.join(dir,`${q.sceneIndex}.json`)};
 }
 async function digest(file,job){const p=await realpath(file);if(!p.startsWith(job+path.sep))throw Error('Frame outside job storage');await validateReferenceImage(p);return {path:p,sha256:createHash('sha256').update(await readFile(p)).digest('hex')};}
 async function approve(q){if(q.approved!==true)throw Error('Explicit trusted approval required');const {job,record}=await locate(q);const d=await digest(q.path,job);const data={...d,orderId:q.jobId,sceneIndex:q.sceneIndex,sourceSceneIndex:q.sourceSceneIndex,sourcePilotId:q.sourcePilotId,approved:true};const tmp=record+'.'+randomUUID();await writeFile(tmp,JSON.stringify(data),{flag:'wx',mode:0o600});await rename(tmp,record);return data;}
 async function resolve(q){const {job,record}=await locate(q);const r=JSON.parse(await readFile(record,'utf8'));if(r.approved!==true||r.orderId!==q.jobId||r.sceneIndex!==q.sceneIndex||r.sourceSceneIndex!==q.sourceSceneIndex||r.sourcePilotId!==q.sourcePilotId)throw Error('Approval mismatch');const d=await digest(r.path,job);if(d.sha256!==r.sha256)throw Error('Approved frame changed');return r;}
 return {approve,resolve};
}
