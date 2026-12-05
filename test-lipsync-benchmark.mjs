import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,readFile,writeFile,copyFile,rm,stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {endpoint,quoteLipsync,prepareBenchmarkMedia,advanceBenchmark,createFalLipsyncBenchmark} from './customer-lipsync-benchmark.mjs';
const exec=promisify(execFile);
const ff=(...args)=>exec('ffmpeg',['-nostdin','-v','error','-y',...args]);
const approval=q=>({quoteId:q.quoteId,maximumCents:q.estimatedCents,approvePaidMedia:true});
const segment={startSeconds:1,endSeconds:3,onlyVisibleFaceIsLead:true};

test('benchmark dry quote, exact WAV cut, durable single submit, resume, and original soundtrack',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'obin-sync-test-'));
 try{
  const video=path.join(dir,'original.mp4'),vocals=path.join(dir,'solo.wav');
  await ff('-f','lavfi','-i','color=c=black:s=180x320:r=24:d=4','-f','lavfi','-i','sine=frequency=220:sample_rate=48000:d=4','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',video);
  await ff('-f','lavfi','-i','sine=frequency=660:sample_rate=48000:d=4','-c:a','pcm_s16le',vocals);
  const inputs={video,vocals,segments:[segment]};
  const quote=await quoteLipsync(inputs);
  assert.equal(quote.dollars,.17);
  assert.equal(quote.actualCostUSD,null);
  await assert.rejects(quoteLipsync({...inputs,segments:[{...segment,onlyVisibleFaceIsLead:false}]}),/lead face/);
  let submitted=0,prepped;
  const transport={
   stage:async p=>{prepped=p;return {media:'ok'};},
   submit:async()=>{submitted++;return 'paid_id_1';},
   status:async id=>{assert.equal(id,'paid_id_1');return {state:'ready',url:'fixture'};},
   download:async(_url,file)=>copyFile(prepped.video,file)
  };
  const tasks=await prepareBenchmarkMedia({...inputs,dir,quote});
  const args={dir,quote,transport,...tasks};
  await assert.rejects(advanceBenchmark({...args,approval:{quoteId:quote.quoteId,maximumCents:18,approvePaidMedia:true}}),/exact/);
  assert.equal(submitted,0);
  const first=await advanceBenchmark({...args,approval:approval(quote)});
  assert.equal(first.takes[0].receipt,'paid_id_1');
  assert.equal(submitted,1);
  const second=await advanceBenchmark({...args,approval:approval(quote)});
  assert.equal(second.visualQuality,'not-reviewed');
  assert.ok(second.completedAt);
  assert.equal(submitted,1);
  assert.ok((await stat(path.join(dir,'corrected.mp4'))).size>0);
  const audioDigest=async f=>(await ff('-i',f,'-map','0:a:0','-c','copy','-f','streamhash','-hash','sha256','-')).stdout;
  assert.equal(await audioDigest(video),await audioDigest(path.join(dir,'corrected.mp4')));
  await advanceBenchmark({...args,approval:approval(quote)});
  assert.equal(submitted,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('network uncertainty never repeats a paid submission',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'obin-sync-uncertain-'));
 const quote={quoteId:'a'.repeat(64),estimatedCents:25,dollars:.25,ranges:[{start:48,end:120}]};
 let submits=0;
 try{
  const opts={dir,quote,approval:approval(quote),prepare:async()=>({}),transport:{stage:async()=>({}),submit:async()=>{submits++;throw Error('delay');}},finalize:async()=>assert.fail('no finalization')};
  await assert.rejects(advanceBenchmark(opts),/reconciliation/);
  await assert.rejects(advanceBenchmark(opts),/Never repeat/i);
  assert.equal(submits,1);
  const state=JSON.parse(await readFile(path.join(dir,'lipsync-job.json'),'utf8'));
  assert.equal(state.takes[0].state,'needs-reconciliation');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('fal transport uses documented async routes and blocks alien CDN',async()=>{
 const calls=[];
 const t=createFalLipsyncBenchmark({
  apiKey:'mock-key',fal:{storage:{upload:async()=>assert.fail('No upload needed')}},
  fetchImpl:async (url,init)=>{
   calls.push([url,init.method,init.headers?.Authorization]);
   if(init.method==='POST')return Response.json({request_id:'submitted_a'});
   if(url.endsWith('/status'))return Response.json({status:'COMPLETED'});
   return Response.json({video:{url:'http://127.0.0.1/private'}});
  }
 });
 assert.equal(await t.submit({video_url:'https://v3.fal.media/example',audio_url:'https://v3.fal.media/audio'}),'submitted_a');
 await assert.rejects(t.status('submitted_a'),/Unexpected fal CDN/);
 assert.deepEqual(calls,[
  ['https://queue.fal.run/'+endpoint,'POST','Key mock-key'],
  ['https://queue.fal.run/fal-ai/sync-lipsync/requests/submitted_a/status',undefined,'Key mock-key'],
  ['https://queue.fal.run/fal-ai/sync-lipsync/requests/submitted_a',undefined,'Key mock-key']
 ]);
});

test('LTX audio windows keep exact sample count and fail closed on short media',async()=>{
 const {prepareLtxAudioWindow}=await import('./cutloopz-ltx-adapter.mjs');
 const dir=await mkdtemp(path.join(tmpdir(),'obin-ltx-window-'));
 try{
  const song=path.join(dir,'song.wav');
  await ff('-f','lavfi','-i','sine=frequency=330:sample_rate=44100:d=6','-c:a','pcm_s16le',song);
  const startSeconds=.25,durationSeconds=5;
  assert.equal(await prepareLtxAudioWindow({songPath:song,destination:path.join(dir,'five.wav'),startSeconds,durationSeconds}),path.join(dir,'five.wav'));
  await assert.rejects(prepareLtxAudioWindow({songPath:song,destination:path.join(dir,'short.wav'),startSeconds:2,durationSeconds}),/expected sample count/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('opt-in one-per-order stem serves only designated LTX singing shots',async()=>{
 const {createPerformanceVocals,validatePerformanceAudio}=await import('./customer-performance-vocals.mjs');
 const {createPilotOrchestrator}=await import('./cutloopz-pilot-orchestrator.mjs');
 const {randomUUID}=await import('node:crypto');
 const dir=await mkdtemp(path.join(tmpdir(),'obin-stem-route-'));
 try{
  const song=path.join(dir,'master.wav'),vocal=path.join(dir,'isolated.wav'),photo=path.join(dir,'reference.png');
  await ff('-f','lavfi','-i','sine=frequency=330:sample_rate=44100:d=10','-c:a','pcm_s16le',song);
  await ff('-f','lavfi','-i','sine=frequency=441:sample_rate=44100:d=10','-c:a','pcm_s16le',vocal);
  await ff('-f','lavfi','-i','color=c=black:s=180x320','-frames:v','1','-threads','1',photo);
  let calls=0;
  const info={intervals:[{startSeconds:0,endSeconds:10}]};
  const stems=createPerformanceVocals({root:dir,analyze:async()=>info,transcribe:async()=>null,separate:async(_options,use)=>{calls++;return use(vocal,info);}});
  const draft={id:randomUUID(),songPath:song,durationSeconds:10,productionStyle:'hybrid'};
  assert.equal(await stems({...draft,productionStyle:'story'}),null);
  assert.equal(await stems({...draft,durationSeconds:65}),null);
  const s1=await stems(draft),s2=await stems(draft);assert.equal(s1.audioPath,s2.audioPath);assert.equal(calls,1);
  const audio=[];
  const coordinator=createPilotOrchestrator({baseDir:path.join(dir,'jobs'),enginePrices:{minimax:.5,ltx:.6},validatePerformanceAudio:p=>validatePerformanceAudio(p,{root:dir}),pricingVerified:true,adapter:{
   submit:async q=>{audio.push(q.songPath);return {id:'fake-'+audio.length,status:'queued'};},
   status:async()=>({status:'ready'})
  }});
  const continuity=Object.fromEntries(['identity','wardrobe','environment','props','actionProgress','screenDirection','lighting'].map(k=>[k,'fixture']));
  const cinema=singing=>({size:'MCU',angle:'eye-level',movement:'static',lens:50,continuity,singing});
  const job=await coordinator.create({durationSeconds:10,format:'vertical',approved:true,maximumEstimatedUSD:1.10,photoPath:photo,songPath:song,performanceAudioPath:s1.audioPath,
   sceneEngines:['minimax','ltx'],sceneFrames:[null,photo],sceneIntelligence:[{cinematography:cinema(false)},{cinematography:cinema(true)}]});
  await coordinator.advance(job.id);await coordinator.advance(job.id);
  await coordinator.advance(job.id);await coordinator.advance(job.id);
  assert.deepEqual(audio,[song,s1.audioPath]);
  assert.equal((await coordinator.read(job.id)).songPath,song);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('changed or ambiguous pricing blocks private upload and generation',async()=>{
 const t=createFalLipsyncBenchmark({apiKey:'mock-key',fal:{storage:{upload:async()=>assert.fail('Do not upload')}},
 fetchImpl:async()=>Response.json({prices:[{endpoint_id:endpoint,currency:'USD',unit:'minute',unit_price:6}]})});
 await assert.rejects(t.verifyCurrentPrice(),/could not be verified/);
});

test('reviewed lead crop binds the quote; only mouth-region changes on the original timeline',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'obin-sync-crop-'));
 try{
  const video=path.join(dir,'original.mp4'),vocals=path.join(dir,'isolated.wav');
  await ff('-f','lavfi','-i','color=c=black:s=180x320:r=24:d=4','-f','lavfi','-i','sine=sample_rate=48000:d=4','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',video);
  await ff('-f','lavfi','-i','sine=frequency=660:sample_rate=48000:d=4','-c:a','pcm_s16le',vocals);
  const window={...segment,crop:{x:20,y:32,width:128,height:160},mouthPatch:{x:32,y:60,width:64,height:48}};
  const inputs={video,vocals,segments:[window]};
  const quote=await quoteLipsync(inputs);
  const moved=await quoteLipsync({...inputs,segments:[{...window,mouthPatch:{...window.mouthPatch,x:34}}]});
  assert.notEqual(quote.quoteId,moved.quoteId);
  await assert.rejects(quoteLipsync({...inputs,segments:[{...window,crop:{...window.crop,x:200}}]}),/bounded even/);
  const tasks=await prepareBenchmarkMedia({...inputs,dir,quote});
  let submitted=0;
  const transport={
   async stage({video}){
    const p=JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-of','json',video])).stdout);
    assert.equal(p.streams[0].width,128);assert.equal(p.streams[0].height,160);
    return {};
   },async submit(){submitted++;return 'fixture_roi';},async status(){return {state:'ready',url:'test'};},
   async download(_url,file){await ff('-f','lavfi','-i','color=c=white:s=128x160:r=24:d=2','-c:v','libx264','-f','mp4',file);}
  };
  const args={dir,quote,transport,...tasks,approval:approval(quote)};
  await advanceBenchmark(args);await advanceBenchmark(args);
  const result=path.join(dir,'corrected.mp4');
  async function pixel(time,x,y){
   const {stdout}=await exec('ffmpeg',['-v','error','-ss',time,'-i',result,'-vf',`crop=4:4:${x}:${y},format=gray`,'-frames:v','1','-threads','1','-f','rawvideo','-'],{encoding:'buffer'});
   return stdout[0];
  }
  assert.ok((await pixel('2',70,104))>200,'middle of the mouth patch is changed');
  assert.ok((await pixel('2',8,8))<24,'background outside the patch is unchanged');
  assert.ok((await pixel('0.5',70,104))<24,'earlier frames remain unchanged');
  assert.equal(submitted,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
