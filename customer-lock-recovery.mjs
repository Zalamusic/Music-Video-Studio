// Offline operator tool. Never run while any deployment or worker uses this volume.
import {readFile,realpath,lstat,rename} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {acquireKernelGuard} from './customer-worker-lock.mjs';
export async function recoverCustomerLock(root,{offline=false,reconciled=false,apply=false}={}){
 if(!path.isAbsolute(root||'')||await realpath(root)!==root)throw Error('Canonical absolute root required');
 if(apply&&(!offline||!reconciled))throw Error('Confirm all workers stopped and outstanding provider jobs reconciled');
 const release=apply?await acquireKernelGuard(root):null;
 try{
 const lock=path.join(root,'customer-worker.lock');
 const stat=await lstat(lock);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Invalid lock file');
 const contents=await readFile(lock,'utf8');let metadata;try{metadata=JSON.parse(contents);}catch{metadata={unreadable:true};}
 // A crash can occur in either payment environment. Inspect every DB that
 // exists; never create a replacement DB or assume sandbox owns the lock.
 const pending=[];
 for(const [environment,name] of [['sandbox','orders.sqlite'],['live','orders-live.sqlite']]){
  const database=path.join(root,name);let info;
  try{info=await lstat(database);}catch(e){if(e.code==='ENOENT')continue;throw e;}
  if(!info.isFile()||info.isSymbolicLink())throw Error('Invalid orders database');
  const db=new DatabaseSync(database,{readOnly:true});
  try{
   if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='orders'").get()){
    pending.push(...db.prepare('SELECT id,claimed,jobId,reviewRequired FROM orders WHERE payment IS NOT NULL AND deliveryPath IS NULL').all().map(o=>({...o,environment})));
   }
  }finally{db.close();}
 }
 if(!apply)return {metadata,pending,changed:false};
 if(!offline||!reconciled)throw Error('Confirm all workers stopped and outstanding provider jobs reconciled');
 if(pending.some(o=>o.claimed&&!o.jobId&&!o.reviewRequired))throw Error('Unbound claimed order requires manual review before recovery');
 const current=await lstat(lock);if(current.ino!==stat.ino||current.dev!==stat.dev||await readFile(lock,'utf8')!==contents)throw Error('Lock changed during inspection');
 const archived=path.join(root,`customer-worker.lock.reconciled-${randomUUID()}`);await rename(lock,archived);
 return {metadata,pending,changed:true,archived};
 }finally{await release?.();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [root,...flags]=process.argv.slice(2);try{console.log(JSON.stringify(await recoverCustomerLock(root,{apply:flags.includes('--apply'),offline:flags.includes('--all-workers-stopped'),reconciled:flags.includes('--provider-jobs-reconciled')}),null,2));}catch(e){console.error(e.message);process.exitCode=1;}
}
