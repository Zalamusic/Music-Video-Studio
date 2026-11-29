import assert from 'node:assert/strict';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
const continuity=Object.fromEntries(['identity','wardrobe','environment','props','actionProgress','screenDirection','lighting'].map(k=>[k,'explicit '+k]));
const beats=Array.from({length:72},(_,i)=>({startSeconds:i*5,singing:i%2===1,action:'Action '+i,continuity}));
const intake={durationSeconds:360,photoPath:'/tmp/photo.jpg',songPath:'/tmp/song.wav'};
const p=planCustomerScenes(intake,beats);
assert.equal(p.scenePrompts.length,72);assert.equal(p.sceneEngines[0],'minimax');assert.equal(p.sceneEngines[1],'ltx');assert.equal(p.sceneIntelligence[1].cinematography.size,'MCU');
assert.throws(()=>planCustomerScenes(intake,beats.slice(1)));assert.throws(()=>planCustomerScenes(intake,beats.map((b,i)=>i===0?{...b,singing:undefined}:b)));assert.throws(()=>planCustomerScenes(intake,beats.map((b,i)=>i===0?{...b,continuity:{}}:b)));
const root=await mkdtemp(path.join(tmpdir(),'v31-'));try{const c=createPilotOrchestrator({baseDir:root,adapter:{submit(){throw Error('No paid calls')},status(){}}});const j=await c.create({...p,approved:true,maximumEstimatedUSD:100});assert.equal(j.scenePrompts[71].prompt,'Action 71');}finally{await rm(root,{recursive:true,force:true});}
console.log('8 assertions passed');
