import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {createHybridAdapter} from './cutloopz-hybrid-adapter.mjs';
const dir=await mkdtemp(path.join(tmpdir(),'hybrid-'));try{
const frame=path.join(dir,'frame.jpg');await writeFile(frame,'mock');const calls=[];
const mock=e=>({submit:async x=>{calls.push([e,x]);return {id:String(calls.length),status:'queued'}},status:async()=>({status:'ready'})});
const adapter=createHybridAdapter({minimax:mock('minimax'),ltx:mock('ltx')});
const config={baseDir:dir,adapter,pricingVerified:true,enginePrices:{minimax:.25,ltx:.5}};
let c=createPilotOrchestrator(config);const input={durationSeconds:15,approved:true,photoPath:frame,songPath:frame,maximumEstimatedUSD:1,sceneEngines:['minimax','ltx','minimax'],sceneFrames:[null,frame,null]};
await assert.rejects(c.create({...input,maximumEstimatedUSD:.99}));await assert.rejects(c.create({...input,sceneFrames:[]}));
let j=await c.create(input);assert.equal(j.estimatedUSD,1);j=await c.advance(j.id);assert.equal(j.clips[0].pilotId,'minimax:1');c=createPilotOrchestrator(config);await c.advance(j.id);j=await c.advance(j.id);assert.equal(j.clips[1].pilotId,'ltx:2');assert.equal(calls[1][1].photoPath,frame);await c.advance(j.id);await c.advance(j.id);j=await c.advance(j.id);assert.equal(j.status,'ready');assert.equal(calls.length,3);
const changed=await c.create(input);await assert.rejects(createPilotOrchestrator({...config,enginePrices:{minimax:.3,ltx:.5}}).advance(changed.id));assert.equal(calls.length,3);console.log('Hybrid coordinator: 10 assertions passed');
}finally{await rm(dir,{recursive:true,force:true})}
