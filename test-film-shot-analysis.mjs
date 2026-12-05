import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod,link,mkdtemp,readFile,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {analyzeFilmShots} from './intelligence/oacaa/film-shot-analysis.mjs';

const ff=(args,out)=>{
 const p=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,out],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
};
const sha=async f=>createHash('sha256').update(await readFile(f)).digest('hex');
async function local(fn){
 const root=await realpath(await mkdtemp(join(tmpdir(),'obin-film-school-')));
 try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}
}
function cutFixture(file){
 ff(['-f','lavfi','-i','color=c=red:s=96x72:r=24:d=1','-f','lavfi','-i','color=c=blue:s=96x72:r=24:d=1',
  '-f','lavfi','-i','color=c=white:s=96x72:r=24:d=1','-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]',
  '-map','[out]','-pix_fmt','yuv420p','-c:v','libx264','-threads','1'],file);
}
async function analyze(root,p,expectedSha256){
 return analyzeFilmShots({root,asset:{id:'approved-reference',path:p,expectedSha256:expectedSha256??await sha(p)}});
}
test('dense private CPU decode returns two bracketed hard cuts without pretending the timestamps are frame-exact',()=>local(async root=>{
 const p=join(root,'edits.mp4');cutFixture(p);
 const r=await analyze(root,p);
 assert.equal(r.kind,'oacaa-local-film-shot-analysis');
 assert.equal(r.durationMs,3000);
 assert.deepEqual(r.decodedCoverage,{firstMs:0,lastMs:2917});
 assert.equal(r.externalCalls,0);
 assert.ok(r.sampleCount>=32&&r.sampleCount<=36);
 const edges=r.boundaries.filter(x=>x.used);
 assert.equal(edges.length,2);
 edges.forEach(({atMs,fromMs,toMs,kind,confidence},i)=>{
  const expected=1000*(i+1);
  assert.equal(kind,'hard-cut-candidate');
  assert.equal(confidence,'supported');
  assert.ok(Math.abs(atMs-expected)<84&&fromMs<=expected&&toMs>=expected);
 });
 assert.equal(r.shots.length,3);
 assert.equal(r.shots.reduce((n,s)=>n+s.durationMs,0),3000);
 assert.ok(r.shots.every(s=>s.composition.gridLumaMeans.length===12));
 assert.ok(r.shots.every(s=>s.cameraFrameMotion.confidence==='unsupported'));
 assert.equal(JSON.stringify(r).includes(root),false);
}));
test('a one-sample flash is not segmented as a shot',()=>local(async root=>{
 const p=join(root,'flash.mp4');
 ff(['-f','lavfi','-i','color=c=black:s=96x72:r=12:d=2','-vf',"drawbox=0:0:iw:ih:color=white:t=fill:enable='eq(n,10)'",
  '-pix_fmt','yuv420p','-c:v','libx264','-threads','1'],p);
 const r=await analyze(root,p);
 assert.equal(r.shots.length,1);
 assert.equal(r.boundaries.filter(x=>x.used).length,0);
 assert.ok(r.boundaries.some(x=>x.evidence.flashLike&&x.confidence==='weak'));
}));
test('bounded translation fit keeps same framing and contrast distinct from verified camera movement',()=>local(async root=>{
 const texture=join(root,'pattern.ppm'),p=join(root,'texture.mp4'),width=128,height=72;
 const pixels=Buffer.alloc(width*height*3);
 let seed=19;
 const noise=Array.from({length:width/4*(height/4)},()=>{
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24;
 });
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels.fill(noise[Math.floor(y/4)*(width/4)+Math.floor(x/4)],(y*width+x)*3,(y*width+x)*3+3);
 await writeFile(texture,Buffer.concat([Buffer.from('P6\n128 72\n255\n'),pixels]));
 ff(['-framerate','12','-loop','1','-i',texture,'-vf','crop=96:72:30-3*n:0','-t','0.750',
  '-pix_fmt','yuv420p','-c:v','libx264','-threads','1'],p);
 const r=await analyze(root,p);
 assert.equal(r.shots.length,1);
 const {composition,cameraFrameMotion}=r.shots[0];
 assert.ok(composition.meanEdgeEnergy>.025);
 assert.equal(cameraFrameMotion.kind,'whole-frame-translation-fit-not-camera-motion');
 assert.equal(cameraFrameMotion.confidence,'supported');
 assert.equal(cameraFrameMotion.medianFrameTranslationGridPx,1);
}));
test('private source binding rejects asset mutation, symlinks, hardlinks, bad role and network URLs',()=>local(async root=>{
 const p=join(root,'edits.mp4'),fake=join(root,'not-a-video.mp4'),symbol=join(root,'symbol.mp4'),hard=join(root,'hard.mp4');
 cutFixture(p);const digest=await sha(p);
 await symlink(p,symbol);
 await assert.rejects(analyze(root,symbol,digest),/canonical mode/);
 await link(p,hard);
 await assert.rejects(analyze(root,hard,digest),/linked/);
 await writeFile(fake,'#EXTM3U\nhttps://example.invalid/segment.mp4\n');
 await assert.rejects(analyze(root,fake),/probe\/decode/);
 await assert.rejects(analyze(root,'https://example.invalid/reference.mp4',digest),/canonical private path/);
 await assert.rejects(analyze(root,fake,digest),/approved fingerprint/);
 await chmod(root,0o755);
 await assert.rejects(analyze(root,fake,digest),/mode-0700/);
}));
