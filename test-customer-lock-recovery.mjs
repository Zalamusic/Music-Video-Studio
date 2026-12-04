import assert from 'node:assert/strict';
import {mkdtemp,rm,stat,writeFile,readFile,access} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {acquireStartupLock} from './customer-startup.mjs';
import {recoverCustomerLock} from './customer-lock-recovery.mjs';
import {reconcileInterruptedOrders} from './customer-worker-recovery.mjs';
const root=await mkdtemp(path.join(tmpdir(),'cl-worker-lock-'));
const metadata=path.join(root,'customer-worker.lock');
let child;
try{
 const release=await acquireStartupLock(root);
 await assert.rejects(acquireStartupLock(root),{code:'ELOCKACTIVE'});
 await assert.rejects(recoverCustomerLock(root,{apply:true,offline:true,reconciled:true}),{code:'ELOCKACTIVE'});
 assert.equal((await recoverCustomerLock(root)).metadata.version,2);
 const guard=(await stat(path.join(root,'customer-worker.guard'))).ino;
 await release();
 await assert.rejects(access(metadata),{code:'ENOENT'});
 child=spawn(process.execPath,['--input-type=module','-e',
  "import {acquireStartupLock} from './customer-worker-lock.mjs';await acquireStartupLock(process.argv[1]);console.log('held');setInterval(()=>{},1000);",root],
  {stdio:['ignore','pipe','inherit']});
 assert.match(String((await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)}))[0]),/held/);
 await assert.rejects(acquireStartupLock(root),{code:'ELOCKACTIVE'});
 child.kill('SIGKILL');
 await once(child,'exit');
 const restarted=await acquireStartupLock(root);
 const moved=JSON.parse(await readFile(metadata,'utf8'));
 assert.equal(moved.pid,process.pid);
 assert.equal(moved.recovered,true);
 assert.equal((await stat(path.join(root,'customer-worker.guard'))).ino,guard);
 await restarted();
 // PID reuse: the legacy sentinel predates a live process with the same PID.
 await writeFile(metadata,JSON.stringify({pid:process.pid,startedAt:'2000-01-01T00:00:00.000Z'}));
 const legacy=await acquireStartupLock(root);await legacy();
 await writeFile(metadata,JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));
 await assert.rejects(acquireStartupLock(root),{code:'ELOCKLEGACY'});
 await assert.rejects(recoverCustomerLock(root,{apply:true}),/Confirm all workers/);
 const reviewed=[];
 const pendingRecovery=()=>[{id:'uncertain',jobId:'unknown',claimed:1},{id:'accepted',jobId:'known',claimed:1},{id:'unbound',claimed:1},{id:'new',claimed:0},{id:'manual',reviewRequired:1}];
 const x=await reconcileInterruptedOrders({orders:{pendingRecovery,review:id=>reviewed.push(id)},coordinator:{async read(id){return {status:id==='unknown'?'submitting':'processing',clips:[id==='unknown'?{status:'submitting'}:{status:'processing',pilotId:'known-paid-receipt'}]};}}});
 assert.deepEqual(reviewed,['uncertain','unbound']);assert.deepEqual(x,{reviewed:2,resumable:1});
 console.log('Worker guard: concurrency, graceful cleanup, SIGKILL recovery, PID reuse, live legacy refusal and receipt preservation passed.');
}finally{if(child?.exitCode===null&&child?.signalCode===null)child.kill('SIGKILL');await rm(root,{recursive:true,force:true});}
