import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {createHybridAdapter} from './cutloopz-hybrid-adapter.mjs';
const dir=await mkdtemp(path.join(tmpdir(),'cl10-'));try{
const f=path.join(dir,'frame.jpg');await writeFile(f,'mock');const calls=[];
const mock={submit:async x=>{calls.push(x);return {id:String(calls.length),status:'queued'}},status:async()=>({status:'ready'})};
const asset={id:'airport',approved:true,rightsVerified:true,peopleFree:true,imageUrl:'https://example.com/airport.jpg',environment:'airport',genres:['R&B & Soul']};
const c=createPilotOrchestrator({baseDir:dir,adapter:createHybridAdapter({minimax:mock,ltx:mock}),pricingVerified:true,allReferences:true,enginePrices:{minimax:.25,ltx:.5},ambienceCatalog:[asset]});
const j=await c.create({durationSeconds:15,approved:true,photoPath:f,photoPaths:[f,f],songPath:f,maximumEstimatedUSD:1,sceneEngines:['minimax','ltx','minimax'],sceneFrames:[null,f,null],genre:'Neo-Soul',sceneIntelligence:[{environment:'airport',cast:[{id:'Kim',activity:'dancing'}]},{environment:'forest'}]});
assert.equal(j.clips[0].intelligence.ambience.length,1);assert.equal(j.clips[1].intelligence.ambience.length,0);await c.advance(j.id);assert.match(calls[0].creativePrompt,/Kim.*dancing/);assert.deepEqual(calls[0].ambienceImageUrls,[asset.imageUrl]);await c.advance(j.id);await c.advance(j.id);assert.deepEqual(calls[1].photoPaths,[f]);assert.deepEqual(calls[1].ambienceImageUrls,[]);console.log('6 integration assertions passed');
}finally{await rm(dir,{recursive:true,force:true})}
