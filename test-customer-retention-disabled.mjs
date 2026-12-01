import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,utimes,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {mountCustomerWebsite} from './customer-website.mjs';
const root=await mkdtemp(path.join(tmpdir(),'cutloopz-retention-'));
try {
 const jobId='12345678-1234-1234-1234-123456789abc';
 const dir=path.join(root,jobId); await mkdir(dir);
 const deliveryPath=path.join(dir,'final.mp4'); await writeFile(deliveryPath,'fixture');
 const old=new Date(Date.now()-8*86400000); await utimes(deliveryPath,old,old);
 let runs=0; const errors=[];
 const bridge=mountCustomerWebsite({get(){},post(){}},{authenticatedUser:async()=>null,orders:{delivered:()=>[{jobId,deliveryPath}]},checkout:{},experience:{},worker:{runOnce:async()=>{runs++}},root,prepareOrder:async()=>{},enabled:()=>false,onError:e=>errors.push(e)});
 await bridge.tick(); assert.equal(runs,0); assert.deepEqual(errors,[]); await assert.rejects(stat(deliveryPath),{code:'ENOENT'});
 console.log('Disabled generation retention: 3 assertions passed');
} finally {await rm(root,{recursive:true,force:true});}
