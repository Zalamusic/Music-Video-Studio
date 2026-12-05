import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod,link,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectMediaEvidence,getApprovedMediaFrame} from './intelligence/oacaa/media-evidence.mjs';

function ff(args,out){
 const p=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,out],{encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
}
async function local(fn){
 const root=await realpath(await mkdtemp(join(tmpdir(),'oacaa-media-')));
 try{
  const video=join(root,'picture.mp4'),reference=join(root,'approved.png'),audio=join(root,'source.wav');
  ff(['-f','lavfi','-i','color=c=red:s=96x64:r=24:d=1','-f','lavfi','-i','color=c=blue:s=96x64:r=24:d=1',
   '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-threads','1','-pix_fmt','yuv420p'],video);
  ff(['-f','lavfi','-i','color=c=black:s=96x64','-frames:v','1','-threads','1'],reference);
  ff(['-f','lavfi','-i','sine=frequency=110:sample_rate=22050:duration=2'],audio);
  await fn({root,video,reference,audio});
 }finally{await rm(root,{force:true,recursive:true});}
}
test('CPU samples real video timestamps and aggregate frame changes without exposing the path or pixels',()=>local(async({root,video,reference})=>{
 const out=await collectMediaEvidence({root,assets:[{id:'cut-1',kind:'video',path:video,expectedDurationMs:2000,timestampMs:[0,500,1250]},
  {id:'approved-look',kind:'reference',path:reference}]});
 const [cut,still]=out.assets;
 assert.equal(out.externalCalls,0);
 assert.equal(cut.durationMs,2000);
 assert.equal(cut.durationEvidence,'stream-reported');
 assert.match(cut.sha256,/^[a-f0-9]{64}$/);
 assert.equal(cut.observed.video.fps,24);
 assert.deepEqual(cut.observed.frames.map(x=>x.observedMs),[0,500,1250]);
 assert.equal(cut.observed.frames[1].rgbMadFromPrior,0);
 assert.ok(cut.observed.frames[2].rgbMadFromPrior>.27);
 assert.equal(still.observed.frames[0].observedMs,null);
 assert.equal(still.durationEvidence,'not-applicable-still');
 assert.deepEqual(out.inferences.map(x=>x.category),['large-sampled-picture-change','near-black-sample']);
 assert.equal(JSON.stringify(out).includes(root),false);
 assert.doesNotMatch(JSON.stringify(out),/identity|lip-sync|look-match|rawFrame/);
}));
test('CPU samples real source audio timing and checks exact file receipt binding',()=>local(async({root,audio})=>{
 const a={id:'score',kind:'audio',path:audio,expectedDurationMs:2000,timestampMs:[0,400,1300]};
 const [row]=(await collectMediaEvidence({root,assets:[a]})).assets;
 assert.equal(row.observed.video,null);
 assert.equal(row.observed.audio.sampleRateHz,22050);
 assert.equal(row.observed.audio.channels,1);
 assert.deepEqual(row.observed.audioWindows.map(w=>w.decodedSamples),[2000,2000,2000]);
 assert.ok(row.observed.audioWindows.every(w=>w.rms>.08&&w.peak>.11));
 await assert.rejects(collectMediaEvidence({root,assets:[{...a,expectedSha256:'f'.repeat(64)}]}),/approved fingerprint/);
 assert.equal((await collectMediaEvidence({root,assets:[{...a,expectedSha256:row.sha256}]})).assets[0].sha256,row.sha256);
 await assert.rejects(collectMediaEvidence({root,assets:[{...a,expectedDurationMs:500}]}),/duration does not meet/);
 await assert.rejects(collectMediaEvidence({root,assets:[{...a,timestampMs:[3000]}]}),/outside/);
}));
test('invalid role, multi-track assets, aliases, URLs, unprivate and malformed inputs fail closed',()=>local(async({root,video,audio})=>{
 const alias=join(root,'alias.mp4'),hard=join(root,'hard.wav'),mixed=join(root,'renamed.m4a'),bad=join(root,'fake.mp4'),nested=join(root,'outside');
 await symlink(video,alias);await link(audio,hard);await symlink(tmpdir(),nested);
 ff(['-i',video,'-i',audio,'-c','copy','-strict','experimental','-f','mov'],mixed);
 await writeFile(bad,'#EXTM3U\nhttps://example.invalid/segment\n');
 const a=(p,kind='video')=>({id:'v',kind,path:p});
 for(const [item,error] of [
  [a(alias),/canonical/],[a(hard,'audio'),/linked/],[a('https://example.invalid/video.mp4'),/invalid private/],
  [a(mixed,'audio'),/media type/],[a(bad),/probe\/decode rejected/],[a(join(nested,'outside.mp4')),/(canonical|unsafe local asset)/]
 ])await assert.rejects(collectMediaEvidence({root,assets:[item]}),error);
 await chmod(root,0o755);
 await assert.rejects(collectMediaEvidence({root,assets:[a(video)]}),/mode-0700/);
}));
test('video with sound reports observed audio track and window, not audio/video sync quality',()=>local(async({root,video,audio})=>{
 const p=join(root,'with-sound.mp4');
 ff(['-i',video,'-i',audio,'-c:v','copy','-c:a','aac','-shortest'],p);
 const r=(await collectMediaEvidence({root,assets:[{id:'r',kind:'video',path:p,timestampMs:[420,1200]}]})).assets[0];
 assert.equal(r.observed.audio.channels,1);
 assert.ok(r.observed.audioWindows.every(a=>a.decodedSamples===2000));
 assert.ok(r.observed.frames.every((f,i)=>Math.abs(f.observedMs-[420,1200][i])<50));
}));

test('shorter audio track is reported separately, not inferred to be a lip-sync defect',()=>local(async({root,video,audio})=>{
 const short=join(root,'short.wav'),p=join(root,'unequal-tracks.mp4');
 ff(['-i',audio,'-t','0.800'],short);
 ff(['-i',video,'-i',short,'-c:v','copy','-c:a','aac'],p);
 const r=await collectMediaEvidence({root,assets:[{id:'r',kind:'video',path:p,timestampMs:[0,420,1200]}]});
 assert.equal(r.assets[0].observed.video.durationMs,2000);
 assert.equal(r.assets[0].observed.audio.durationMs,800);
 assert.deepEqual(r.assets[0].observed.audioWindows.map(x=>x.requestedMs),[0,420]);
 assert.ok(r.inferences.some(i=>i.category==='reported-track-span-difference'));
}));

test('local thumbnail decoding accepts only an exact approved asset and previously measured frame',()=>local(async({root,video,reference})=>{
 const input=[{id:'shot',kind:'video',path:video,timestampMs:[0,500]},{id:'ref',kind:'reference',path:reference}];
 const evidence=await collectMediaEvidence({root,assets:input});
 const a={...input[0],timestampMs:500,expectedSha256:evidence.assets[0].sha256};
 const jpeg=await getApprovedMediaFrame({root,asset:a,evidence});
 assert.equal(jpeg.id,'shot');
 assert.equal(jpeg.mimeType,'image/jpeg');
 assert.ok(jpeg.approved);
 assert.ok(jpeg.bytes instanceof Uint8Array&&jpeg.bytes.length<512*1024);
 const p=spawnSync('ffprobe',['-v','error','-f','jpeg_pipe','-show_entries','stream=width,height','-of','json','pipe:0'],{input:jpeg.bytes,encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);
 const [{width,height}]=JSON.parse(p.stdout).streams;
 assert.ok(width<=640&&height<=640);
 await assert.rejects(getApprovedMediaFrame({root,asset:{...a,timestampMs:700},evidence}),/not verified/);
 await assert.rejects(getApprovedMediaFrame({root,asset:{...a,expectedSha256:'f'.repeat(64)},evidence}),/exact approved/);
 const still={...input[1],expectedSha256:evidence.assets[1].sha256};
 assert.equal((await getApprovedMediaFrame({root,asset:still,evidence:evidence.assets[1]})).mimeType,'image/jpeg');
 await writeFile(video,'different local asset');
 await assert.rejects(getApprovedMediaFrame({root,asset:a,evidence}),/approved fingerprint/);
}));

test('bounded temporal proxy distinguishes supported translation from untextured and widely spaced samples',()=>local(async({root,video})=>{
 const pattern=join(root,'pattern.ppm'),moving=join(root,'moving.mp4'),width=128,height=96;
 const pixels=Buffer.alloc(width*height*3);
 let seed=59;
 const texture=Array.from({length:width/4*(height/4)},()=>{
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed>>>24;
 });
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)
  pixels.fill(texture[Math.floor(y/4)*(width/4)+Math.floor(x/4)],(y*width+x)*3,(y*width+x)*3+3);
 await writeFile(pattern,Buffer.concat([Buffer.from('P6\n'+width+' '+height+'\n255\n'),pixels]));
 ff(['-framerate','20','-loop','1','-i',pattern,'-vf','crop=96:96:16-2*n:0','-t','0.500',
  '-c:v','libx264','-threads','1','-pix_fmt','yuv420p'],moving);
 const out=await collectMediaEvidence({root,assets:[
  {id:'moving',kind:'video',path:moving,timestampMs:[0,100,200]},
  {id:'low-texture',kind:'video',path:video,timestampMs:[0,100,800]}
 ]});
 const [first,second]=out.assets.map(x=>x.observed);
 assert.ok(first.frames[0].spatial.edgeEnergy>.06);
 assert.equal(first.frames[0].spatial.tiles.length,16);
 assert.equal(first.temporal.pairs[0].tileLumaAbsDifference.length,16);
 assert.equal(first.temporal.pairs[0].motionProxy.confidence,'supported');
 assert.deepEqual(first.temporal.pairs.map(p=>[p.motionProxy.shiftXGridPx,p.motionProxy.shiftYGridPx]),[[2,0],[2,0]]);
 assert.equal(second.temporal.pairs[0].motionProxy.reason,'insufficient-texture');
 assert.equal(second.temporal.pairs[0].motionProxy.shiftXGridPx,null);
 assert.equal(second.temporal.pairs[1].motionProxy.reason,'samples-too-far-apart');
 assert.equal(JSON.stringify(out).includes('pattern.ppm'),false);
}));
