import path from 'node:path';
import {realpath,readdir,lstat,rm} from 'node:fs/promises';
const week=7*86400000;
// Only completed orders: unresolved and active jobs retain recovery material.
export async function cleanupCompletedIntermediates({orders,root,now=Date.now()}){
 if(!path.isAbsolute(root)||await realpath(root)!==root)throw Error('Canonical root required');
 let removed=0;
 for(const o of orders.delivered()){
  if(o.reviewRequired||!/^[-a-f0-9]{36}$/.test(o.jobId))continue;
  if(o.deliveryPath!==path.join(root,'delivery',o.jobId,'final.mp4'))continue;
  if(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(o.id)){
   const stem=path.join(root,'customer-vocals',o.id);
   try{if(await realpath(stem)===stem&&now-(await lstat(stem)).mtimeMs>=week){await rm(stem,{recursive:true,force:true});removed++;}}
   catch(e){if(e.code!=='ENOENT')throw e;}
  }
  // The paired-footage cache and observed state may contain private production
  // detail. They expire as one job-scoped set; detached OCME lessons live elsewhere.
  let old=false;
  try{
   const result=await lstat(o.deliveryPath);
   old=result.isFile()&&await realpath(o.deliveryPath)===o.deliveryPath&&now-result.mtimeMs>=week;
  }catch(e){if(e.code!=='ENOENT')throw e;}
  if(old)for(const parent of ['oacaa-variable-footage','oacaa-continuity-state','oacaa-continuity-start-frames']){
   const p=path.join(root,parent,o.jobId);
   try{
    const d=await lstat(p);
    if(d.isDirectory()&&(d.mode&0o077)===0&&await realpath(p)===p){await rm(p,{recursive:true,force:true});removed++;}
   }catch(e){if(e.code!=='ENOENT')throw e;}
  }
  for(const [parent,prefix] of [['delivery','work-'],['jobs','review-']]){
   const dir=path.join(root,parent,o.jobId);
   try{if(await realpath(dir)!==dir)continue;
    for(const entry of await readdir(dir,{withFileTypes:true})){
     if(!entry.isDirectory()||!entry.name.startsWith(prefix))continue;
     const p=path.join(dir,entry.name);if(await realpath(p)!==p)continue;
     const s=await lstat(p);if(!s.isDirectory()||now-s.mtimeMs<week)continue;
     await rm(p,{recursive:true,force:true});removed++;
    }
   }catch(e){if(e.code!=='ENOENT')throw e;}
  }
 }
 return removed;
}
