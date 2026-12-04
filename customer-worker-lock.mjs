import path from 'node:path';
import {mkdir,open,readFile,writeFile,lstat,rename,link,unlink,realpath,readlink} from 'node:fs/promises';
import {constants as fs} from 'node:fs';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

const exec=promisify(execFile);
function lockError(code,message){return Object.assign(Error(message),{code});}
export const metadataName='customer-worker.lock';
const guardName='customer-worker.guard';

async function procIdentity(pid){
 try{
  const raw=await readFile('/proc/'+pid+'/stat','utf8');
  const fields=raw.slice(raw.lastIndexOf(')')+2).trim().split(/\s+/);
  if(!/^\d+$/.test(fields[19]??''))throw Error('Missing Linux process start identity');
  return {ticks:fields[19],state:fields[0]};
 }catch(e){if(e.code==='ENOENT'||e.code==='ESRCH')return null;throw e;}
}
async function currentIdentity(){
 const [proc,boot,pidns]=await Promise.all([procIdentity(process.pid),readFile('/proc/sys/kernel/random/boot_id','utf8'),readlink('/proc/self/ns/pid')]);
 if(!proc)throw Error('Worker process identity unavailable');
 return {pid:process.pid,startTicks:proc.ticks,bootId:boot.trim(),pidNamespace:pidns};
}
async function legacyIsAbandoned(meta){
 if(!Number.isSafeInteger(meta?.pid)||meta.pid<1||!Number.isFinite(Date.parse(meta.startedAt)))return false;
 const p=await procIdentity(meta.pid);
 if(!p||p.state==='Z'||p.state==='X')return true; // Local disk / single mounted Render service.
 const [stat,ticks]=await Promise.all([readFile('/proc/stat','utf8'),exec('getconf',['CLK_TCK'],{timeout:5000})]);
 const boot=Number(/^btime (\d+)$/m.exec(stat)?.[1]),hz=Number(ticks.stdout.trim());
 if(!Number.isFinite(boot)||!Number.isFinite(hz)||hz<=0)return false;
 // Legacy sentinel lacks boot ID/namespace. Only recover a reused PID when its
 // current process demonstrably started after the persisted legacy record.
 return (boot+Number(p.ticks)/hz)*1000>Date.parse(meta.startedAt)+2000;
}

export async function acquireKernelGuard(root){
 if(process.platform!=='linux')throw lockError('ELOCKPLATFORM','Production worker requires Linux flock');
 if(!path.isAbsolute(root||''))throw Error('Absolute persistent root required');
 await mkdir(root,{recursive:true,mode:0o700});
 if(await realpath(root)!==root)throw Error('Canonical root required');
 const f=path.join(root,guardName);
 const handle=await open(f,fs.O_RDWR|fs.O_CREAT|fs.O_NOFOLLOW,0o600);
 try{
  const s=await handle.stat();
  if(!s.isFile()||s.nlink!==1)throw Error('Worker guard must be a regular file');
  // util-linux locks the inherited open-file description, which the parent
  // continues to own. Kernel closes it even on SIGKILL; never remove this inode.
  await new Promise((resolve,reject)=>{
   const child=spawn('flock',['--nonblock','--conflict-exit-code','75','3'],{timeout:5000,stdio:['ignore','ignore','ignore',handle.fd]});
   child.on('error',reject);
   child.on('exit',code=>code===0?resolve():reject(code===75?lockError('ELOCKACTIVE','Another customer worker owns this volume'):lockError('ELOCKSYSTEM','Linux flock did not acquire the worker guard')));
  });
  return ()=>handle.close();
 }catch(e){await handle.close();throw e;}
}
export async function acquireStartupLock(root){
 const drop=await acquireKernelGuard(root);
 const file=path.join(root,metadataName);
 const token=randomUUID();
 let released=false,tmp;
 try{
  const identity=await currentIdentity();
  let incumbent;
  try{
   const st=await lstat(file);
   if(!st.isFile()||st.size>4096)throw lockError('ELOCKLEGACY','Unrecognized worker metadata; inspect before replacing it');
   const raw=await readFile(file,'utf8');
   try{incumbent=JSON.parse(raw);}catch{throw lockError('ELOCKLEGACY','Unrecognized worker metadata; inspect before replacing it');}
   const modern=incumbent?.version===2&&typeof incumbent.token==='string'&&typeof incumbent.bootId==='string'&&typeof incumbent.pidNamespace==='string'&&typeof incumbent.startTicks==='string';
   if(!modern&&!await legacyIsAbandoned(incumbent))throw lockError('ELOCKLEGACY','Legacy worker may still own this volume; wait or inspect offline');
   // Modern workers are fenced by the kernel guard, not by PID or time.
   const archived=path.join(root,'customer-worker.lock.recovered-'+token);
   await writeFile(archived,raw,{flag:'wx',mode:0o600});
  }catch(e){if(e.code!=='ENOENT')throw e;}
  const metadata=JSON.stringify({version:2,token,...identity,startedAt:new Date().toISOString(),recovered:!!incumbent});
  tmp=path.join(root,'customer-worker.lock.tmp-'+token);
  const metaHandle=await open(tmp,'wx',0o600);
  try{await metaHandle.writeFile(metadata);await metaHandle.sync();}finally{await metaHandle.close();}
  if(incumbent)await rename(tmp,file);
  else{
   // Install complete metadata atomically, but never overwrite a legacy
   // worker that raced to create its sentinel while no record existed.
   await link(tmp,file);
   await unlink(tmp);
  }
  tmp=undefined;
  return async()=>{
   if(released)return;
   released=true;
   try{if(JSON.parse(await readFile(file,'utf8')).token===token)await unlink(file);}
   catch(e){if(e.code!=='ENOENT')throw e;}
   finally{await drop();}
  };
 }catch(e){if(tmp)await unlink(tmp).catch(()=>{});await drop();throw e;}
}
