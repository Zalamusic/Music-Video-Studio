import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createContinuityReview} from './customer-continuity-review.mjs';
import {createContinuityRegistry} from './customer-continuity-registry.mjs';
const root=await mkdtemp(path.join(tmpdir(),'cl38-'));try{
const jobId='12345678-1234-1234-1234-123456789abc';await mkdir(path.join(root,'jobs',jobId),{recursive:true});const source=path.join(root,'source.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=128x128:r=24:d=1','-c:v','libx264',source]);
const job={id:jobId,clips:[{status:'ready',pilotId:'minimax:1'},{status:'created',frameContinuation:true}]};const registry=createContinuityRegistry({root});let downloads=0;const service=createContinuityReview({root,registry,coordinator:{read:async()=>job},adapter:{download:async(id,dest)=>{assert.equal(id,'minimax:1');downloads++;await copyFile(source,dest)}}});const q={jobId,sceneIndex:1};await assert.rejects(service.prepare(q));assert.equal(downloads,0);await assert.rejects(service.prepare({...q,review:async()=>false}));await assert.rejects(registry.resolve({...q,sourceSceneIndex:0,sourcePilotId:'minimax:1'}));const result=await service.prepare({...q,review:async()=>true});assert.equal(result.approved,true);assert.equal((await registry.resolve({...q,sourceSceneIndex:0,sourcePilotId:'minimax:1'})).path,result.path);job.clips[0].status='failed';await assert.rejects(service.prepare({...q,review:async()=>true}));console.log('V38 review tests passed');
}finally{await rm(root,{recursive:true,force:true});}
