import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,realpath,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compareContinuityMedia,extractContinuityEndingFrame} from './intelligence/oacaa/continuity-media.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const w=192,h=108,frames=48,ms=2000;
function makeFrame(i,kind){
 if(kind==='held-then-reset')return makeFrame(i===0?47:i-1,'walk');
 const b=Buffer.alloc(w*h*3),x=kind==='static'?42:8+Math.floor(1.8*i);
 for(let r=0;r<h;r++)for(let c=0;c<w;c++){
  const hand=r>=51&&r<=58&&c>=x+20&&c<x+30;
  const figure=r>=24&&r<83&&c>=x&&c<x+21;
  const door=c>=160&&r>8&&r<98;
  const k=(r*w+c)*3;
  const rgb=kind==='different-camera'?(r<53?[81,187,194]:[20,34,55]):(figure||hand?[240,160,60]:door?[80,110,140]:[18,27,38]);
  b[k]=rgb[0];b[k+1]=rgb[1];b[k+2]=rgb[2];
 }
 return b;
}
function render(file,start,kind='walk',n=frames){
 const raw=Buffer.concat(Array.from({length:n},(_,i)=>makeFrame(start+i,kind)));
 const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',`${w}x${h}`,'-r','24',
   '-i','pipe:0','-c:v','libx264rgb','-crf','0','-preset','ultrafast','-threads','1','-an',file],
  {input:raw,timeout:18000});
 assert.equal(r.status,0,r.stderr?.toString());
}
async function fixture(fn){
 const root=await realpath(await mkdtemp(join(tmpdir(),'obin-cut-fixture-')));
 try{
  const p=join(root,'preceding.mp4'),replay=join(root,'reset-before.mp4'),corrected=join(root,'continued-after.mp4'),
   angle=join(root,'different-camera.mp4'),still=join(root,'static.mp4'),held=join(root,'held-then-reset.mp4');
  render(p,0);render(replay,0);render(corrected,47);render(angle,0,'different-camera');render(still,0,'static');render(held,0,'held-then-reset');
  const args=async(currentFile,mode='continue',previousFile=p)=>({
   previousFile,currentFile,mode,previousDurationMs:ms,currentDurationMs:ms,
   previousDigest:hash(await readFile(previousFile)),currentDigest:hash(await readFile(currentFile)),
  });
  return await fn({root,p,replay,corrected,angle,still,held,args});
 }finally{await rm(root,{recursive:true,force:true});}
}

test('real decoded before/after footage: reset detected, only replacement carries the motion, retained predecessor unchanged',()=>fixture(async({p,replay,corrected,args})=>{
 const expected=hash(await readFile(p));
 const before=await compareContinuityMedia(await args(replay)),after=await compareContinuityMedia(await args(corrected));
 assert.equal(before.status,'confirmed-reset',JSON.stringify(before));
 assert.equal(after.status,'no-local-concern',JSON.stringify(after));
 assert.equal(before.samples.previousEndMs,1958);
 assert.equal(before.samples.currentOpenMs,0);
 assert.ok(before.metrics.openingVsPreviousOpening<.001);
 assert.ok(before.metrics.openingVsPreviousEnding>.036);
 assert.ok(after.metrics.openingVsPreviousEnding<.001);
 assert.equal(hash(await readFile(p)),expected);
 assert.equal(after.previousDigest,before.previousDigest);
 assert.equal(after.semanticQualified,false);
 assert.equal(after.doesNotEstablish.includes('lip-sync'),true);
 assert.ok(!JSON.stringify(after).includes('/'));
 console.log(JSON.stringify({kind:'local-decoded-fixture-a-b',confirmedResetsBefore:1,confirmedResetsAfter:0,
  comparedContinuousEdgesBefore:1,comparedContinuousEdgesAfter:1,unchangedPrecedingShots:1,replacedShots:1,
  providerRequests:0,incrementalVendorChargesUsd:0,liveQualification:false,before:before.metrics,after:after.metrics}));
}));

test('a changed angle, static frame or intentional cut is never diagnosed as a reset',()=>fixture(async({replay,angle,still,held,args})=>{
 assert.equal((await compareContinuityMedia(await args(angle))).status,'ambiguous');
 const shortHold=await compareContinuityMedia(await args(held));
 assert.equal(shortHold.metrics.openingVsPreviousEnding,0);
 assert.equal(shortHold.status,'ambiguous');
 assert.equal((await compareContinuityMedia(await args(still,'continue',still))).status,'ambiguous');
 assert.equal((await compareContinuityMedia(await args(replay,'cut'))).status,'not-required');
 assert.equal((await compareContinuityMedia(await args(replay,'approved-change'))).status,'not-required');
}));

test('exact ending still binds real retained footage, and wrong digests, links and aborted work fail',()=>fixture(async({root,p,corrected,args})=>{
 const a=await args(corrected);
 const pic=await extractContinuityEndingFrame({file:p,durationMs:ms,expectedDigest:a.previousDigest});
 assert.equal(pic.retainedFrame,47);
 assert.equal(pic.normalizedTimeMs,1958);
 assert.equal(pic.frameDigest,hash(pic.png));
 assert.equal(pic.sourceDigest,a.previousDigest);
 assert.equal(pic.width,w);
 assert.equal(pic.height,h);
 await assert.rejects(compareContinuityMedia({...a,previousDigest:'0'.repeat(64)}),/digest mismatch/);
 const linked=join(root,'link.mp4');
 await symlink(p,linked);
 await assert.rejects(compareContinuityMedia({...a,previousFile:linked}),/exact local clip required/);
 await assert.rejects(compareContinuityMedia({...a,signal:AbortSignal.abort()}),/abort/i);
}));
