import path from 'node:path';
import {realpath,readdir,lstat,rm} from 'node:fs/promises';
// Caller must hold the exclusive customer startup lock, before mounting any routes.
export async function recoverVocalScratch(root,{now=Date.now()}={}){
 if(!path.isAbsolute(root)||await realpath(root)!==root)throw Error('Canonical root required');
 let removed=0;
 for(const entry of await readdir(root,{withFileTypes:true})){
  if(!entry.isDirectory()||!/^vocal-[A-Za-z0-9]{6}$/.test(entry.name))continue;
  const p=path.join(root,entry.name),s=await lstat(p);
  if(!s.isDirectory()||s.isSymbolicLink()||await realpath(p)!==p||now-s.mtimeMs<7*86400000)continue;
  await rm(p,{recursive:true,force:true});removed++;
 }
 return removed;
}
