import assert from 'node:assert/strict';
import {mkdtemp,realpath,mkdir,writeFile,utimes,stat,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {cleanupCompletedIntermediates as clean} from './customer-intermediate-retention.mjs';
const root=await realpath(await mkdtemp(path.join(tmpdir(),'intermediate-'))),now=Date.now();
try{const jobId='12345678-1234-1234-1234-123456789abc',base=path.join(root,'jobs',jobId),old=path.join(base,'review-old'),fresh=path.join(base,'review-new');
for(const p of [old,fresh]){await mkdir(p,{recursive:true});await writeFile(path.join(p,'frame.jpg'),'fixture');}
await writeFile(path.join(base,'job.json'),'{}');await utimes(old,new Date(now-8*86400000),new Date(now-8*86400000));
const o={jobId,deliveryPath:path.join(root,'delivery',jobId,'final.mp4')},orders={delivered:()=>[o]};
o.reviewRequired=1;assert.equal(await clean({orders,root,now}),0);o.reviewRequired=0;assert.equal(await clean({orders,root,now}),1);await assert.rejects(stat(old),{code:'ENOENT'});await stat(fresh);await stat(path.join(base,'job.json'));assert.equal(await clean({orders,root,now}),0);console.log('Intermediate retention fixtures passed');
}finally{await rm(root,{recursive:true,force:true});}
