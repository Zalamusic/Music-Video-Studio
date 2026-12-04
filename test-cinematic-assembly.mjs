import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createAssembly} from './customer-assembly.mjs';
import {planFrameEdits,validateEdit} from './intelligence/obin-editing.mjs';
import {compareSoundtrack,readPictureSignals} from './intelligence/obin-assembly-verification.mjs';

const cut={entry:'cut',exit:'cut'};
test('edits cannot move visible vocals or break a carried action',()=>{
 const clip=(startSeconds,intelligence)=>({startSeconds,durationSeconds:5,intelligence});
 assert.throws(()=>validateEdit({...cut,sourceRate:1}),/slow-motion/);
 assert.throws(()=>validateEdit({...cut,grade:{saturation:2,brightness:0}}),/color/);
 assert.throws(()=>planFrameEdits([clip(0,{singing:true,edit:{...cut,kind:'slow-motion'}})]),/non-singing/);
 assert.throws(()=>planFrameEdits([clip(0,{singing:false,edit:cut}),clip(5,{singing:false,edit:{...cut,kind:'match-action'}})]),/carrying/);
 assert.throws(()=>planFrameEdits([clip(0,{singing:true,edit:cut}),clip(5,{singing:false,edit:{...cut,beatCutFrames:1}})]),/singing/);
});
test('sampled soundtrack check rejects unrelated audio and does not call silence a pass',async()=>{
 const fill=(fn)=>{const b=Buffer.alloc(6400);for(let i=0;i<3200;i++)b.writeInt16LE(fn(i),2*i);return b;};
 const a=fill(i=>Math.round(Math.sin(i/7)*10000)),b=fill(i=>Math.round(Math.sin(i/5)*10000)),q=fill(()=>0);
 const compare=(x,y)=>compareSoundtrack({original:'source',final:'export',seconds:2,extract:async file=>file==='source'?x:y});
 await assert.rejects(compare(a,b),/misaligned/);
 await assert.rejects(compare(q,b),/Unexpected audio/);
 assert.equal((await compare(q,q)).status,'inconclusive-quiet-samples');
 assert.equal((await compare(a,a)).status,'matched-at-sampled-times');
});
test('picture signals are explicitly technical and preserve an open-ended freeze',()=>{
 const r=readPictureSignals('[Parsed_blackdetect_0] black_start:0.25 black_end:1 black_duration:0.75\n[Parsed_freezedetect_1] lavfi.freezedetect.freeze_start: 0.2\n');
 assert.deepEqual(r,{scope:'near-black-or-nearly-static-frames-only',dark:[{start:.25,end:1,duration:.75}],freeze:[{start:.2,end:null}]});
});
test('real assembly renders a protected slow insert, exact 9:16, and restores original music',async()=>{
 const root=await fs.mkdtemp('/tmp/cinematic-assembly-');
 try{
  const song=path.join(root,'song.mp3'),video=path.join(root,'provider.mp4');
  const ff=args=>execFileSync('ffmpeg',['-v','error','-y',...args]);
  ff(['-f','lavfi','-i','sine=frequency=317:duration=3','-ac','2',song]);
  ff(['-f','lavfi','-i','testsrc2=s=144x256:r=30:d=1','-f','lavfi','-i','sine=frequency=700:duration=1',
   '-threads','2','-c:v','libx264','-c:a','aac',video]);
  const job={id:randomUUID(),durationSeconds:3,status:'ready',format:'vertical',songPath:song,clips:[0,1,2].map((i)=>({
   number:i+1,status:'ready',pilotId:'fixture',startSeconds:i,durationSeconds:1,
   intelligence:i===0?{singing:false,edit:{...cut,kind:'slow-motion',sourceRate:.85}}:
    {singing:false,edit:i===2?{...cut,kind:'match-action',beatCutFrames:1}:{...cut,beatCutFrames:-2,grade:{saturation:.98,brightness:.01}},
     ...(i===2?{blocking:{carryAction:true}}:{})}}))};
  const assemble=createAssembly({root,adapter:{download:(_,out)=>fs.copyFile(video,out)}});
  const artifact=await assemble(job);
  const r=JSON.parse(await fs.readFile(artifact.reportPath,'utf8'));
  assert.equal(artifact.verified,true);
  assert.equal(artifact.technicalOnly,true);
  assert.deepEqual(r.scenes.map(s=>s.frames),[22,27,23]);
  assert.deepEqual(r.scenes.map(s=>s.firstFrame),[0,22,49]);
  assert.equal(r.scenes[0].sourceSeconds,.85);
  assert.equal(r.scenes[0].lipSyncAccuracy,'not-measured');
  assert.equal(r.technical.width/r.technical.height,9/16);
  assert.equal(r.technical.frames,72);
  assert.equal(r.technical.soundtrack.status,'matched-at-sampled-times');
  assert.equal(r.creative.finalEditorialQuality,'not-assessed');
  assert.equal(r.technical.pictureSignals.scope,'near-black-or-nearly-static-frames-only');
 }finally{await fs.rm(root,{recursive:true,force:true})}
});
