import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,rm,chmod,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {compareLipSyncEvidence} from './intelligence/oacaa/lipsync-evidence.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
async function fixture(use,{wrongRate=false,shortAudio=false,badMask=false,changedAudio=false}={}){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'obin-lip-baseline-')));
 try{
  const clip=path.join(root,'original.mp4'),other=path.join(root,'candidate.mp4'),vocal=path.join(root,'stem.wav');
  const bad=path.join(root,'clock.mp4');
  const ff=(f,args)=>{
   const res=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,f],{encoding:'utf8'});
   assert.equal(res.status,0,res.stderr);
  };
  ff(clip,['-f','lavfi','-i','testsrc2=s=96x96:r=24:d=1','-f','lavfi','-i','sine=f=480:r=16000:d=1','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac']);
  ff(other,['-i',clip,...(changedAudio?['-f','lavfi','-i','sine=f=630:r=16000:d=1']:[]),
   '-map','0:v:0','-map',changedAudio?'1:a:0':'0:a:0','-vf','drawbox=x=30:y=50:w=32:h=24:color=black:t=fill',
   '-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a',changedAudio?'aac':'copy']);
  if(wrongRate)ff(bad,['-f','lavfi','-i','testsrc2=s=96x96:r=30:d=1','-frames:v','24','-c:v','libx264','-threads','1','-pix_fmt','yuv420p']);
  ff(vocal,['-f','lavfi','-i','sine=f=480:r=16000:d='+(shortAudio?'0.7':'1'),'-c:a','pcm_s16le']);
  async function spec(file){await chmod(file,0o600);return {file,sha256:sha(await readFile(file))};}
  const original=await spec(clip),candidate=await spec(wrongRate?bad:other);
  const mouth={x:30,y:50,width:32,height:24},upperFace={x:10,y:10,width:72,height:30};
  await use({root,original,candidate,vocal:await spec(vocal),window:{startFrame:0,frames:24},
   regions:{mouth,upperFace:badMask?mouth:upperFace},full:{original,candidate,frames:24,mouth}});
 }finally{await rm(root,{recursive:true,force:true});}
}

test('real CPU-decoded fixture detects target change and preserved complete soundtrack packet clock, never phonemes',()=>fixture(async input=>{
 const r=await compareLipSyncEvidence(input);
 assert.equal(r.crop.original.count,24);
 assert.equal(r.crop.candidate.exact24fpsClock,true);
 assert.equal(r.vocal.decodedSamples,16000);
 assert.ok(r.crop.changes.insideLumaMaeP50>r.crop.changes.outsideLumaMaeP50);
 assert.equal(r.fullComposite.audioPacketAndClockProof.equal,true);
 assert.equal(r.fullComposite.unchangedOutsideMaskProven,false);
 assert.ok(Object.values(r.qualifications).every(x=>x===false));
 assert.equal(JSON.stringify(r).includes(input.root),false);
}));

test('altered member checksum or changed 24fps grid cannot enter the comparison',()=>fixture(async input=>{
 await assert.rejects(compareLipSyncEvidence(input),/exact 24fps grid/);
 await assert.rejects(compareLipSyncEvidence({...input,candidate:{...input.candidate,sha256:'f'.repeat(64)}}),/approved checksum/);
},{wrongRate:true}));

test('incorrectly short audio may decode, but does not qualify the window sample clock',()=>fixture(async input=>{
 await assert.rejects(compareLipSyncEvidence(input),/picture clock/);
},{shortAudio:true}));

test('ambiguous overlap between target and independent comparison regions is refused',()=>fixture(async input=>{
 await assert.rejects(compareLipSyncEvidence(input),/independent regions/);
},{badMask:true}));

test('equally long replacement audio does not count as original audio',()=>fixture(async input=>{
 const r=await compareLipSyncEvidence(input);
 assert.equal(r.fullComposite.audioPacketAndClockProof.equal,false);
 assert.equal(r.qualifications.promotionApproved,false);
},{changedAudio:true}));
