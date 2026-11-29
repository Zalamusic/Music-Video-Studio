import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createContinuityRegistry} from './customer-continuity-registry.mjs';
const root=await mkdtemp(path.join(tmpdir(),'cl37-'));try{
const jobId='12345678-1234-1234-1234-123456789abc',job=path.join(root,'jobs',jobId);await mkdir(job,{recursive:true});const file=path.join(job,'frame.jpg');await copyFile('ambience-assets/forest.jpg',file);const q={jobId,sceneIndex:1,sourceSceneIndex:0,sourcePilotId:'minimax:1',path:file,approved:true};let r=createContinuityRegistry({root});await assert.rejects(r.resolve(q));await assert.rejects(r.approve({...q,approved:false}));await assert.rejects(r.approve({...q,path:path.resolve('ambience-assets/forest.jpg')}));await r.approve(q);r=createContinuityRegistry({root});assert.equal((await r.resolve(q)).path,file);await assert.rejects(r.resolve({...q,sourcePilotId:'minimax:2'}));await copyFile('ambience-assets/desert.jpg',file);await assert.rejects(r.resolve(q));console.log('6 assertions passed');
}finally{await rm(root,{recursive:true,force:true});}
