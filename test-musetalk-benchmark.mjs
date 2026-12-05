import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {createMuseTalkLipsyncBenchmark,museVersion,museRateUSD} from './customer-musetalk-benchmark.mjs';
import {advanceBenchmark} from './customer-lipsync-benchmark.mjs';

test('pinned MuseTalk verifies schema, privately stages only cut inputs, and polls known receipt',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'muse-bench-'));
 try{
  const video=path.join(dir,'video.mp4'),audio=path.join(dir,'audio.wav');
  await writeFile(video,'Video mock');await writeFile(audio,'WAV mock');
  let posts=0,uploads=0,status='processing';
  const transport=createMuseTalkLipsyncBenchmark({token:'mock',deadlineSeconds:60,termsReviewed:true,maxRateUSD:museRateUSD,fetchImpl:async(url,opts)=>{
   const u=new URL(url);
   assert.equal(opts.redirect,'error');
   if(u.hostname==='api.replicate.com')assert.equal(opts.headers.Authorization,'Bearer mock');
   if(u.pathname.includes('/versions/'))return Response.json({id:museVersion,openapi_schema:{components:{schemas:{Input:{properties:{video_input:{},audio_input:{},version:{default:'v15'}}}}}}});
   if(u.pathname==='/v1/files'){
    assert.equal(opts.method,'POST');assert.ok(opts.body.get('content') instanceof Blob);
    return Response.json({urls:{get:'https://api.replicate.com/v1/files/mock_'+ ++uploads}});
   }
   if(u.pathname==='/v1/predictions'){
    posts++;assert.equal(opts.method,'POST');assert.equal(opts.headers['Cancel-After'],'60s');
    const request=JSON.parse(opts.body);
    assert.equal(request.version,museVersion);assert.equal(request.input.version,'v15');assert.equal(request.input.fps,24);
    return Response.json({id:'rec1'});
   }
   if(u.pathname==='/v1/predictions/rec1')return Response.json({id:'rec1',version:museVersion,status,output:'https://replicate.delivery/out.mp4',metrics:{predict_time:10.11}});
   assert.fail('unexpected route');
  }});
  const verified=await transport.verifyCurrentPrice(); assert.equal(verified.accountRateVerified,false);
  const input=await transport.stage({video,audio});assert.equal(uploads,2);assert.equal(await transport.submit(input),'rec1');assert.equal(posts,1);
  assert.deepEqual(await transport.status('rec1'),{state:'pending'});
  status='canceled';assert.deepEqual(await transport.status('rec1'),{state:'failed',providerStatus:'canceled',computeSeconds:10.11});
  status='succeeded';assert.deepEqual(await transport.status('rec1'),{state:'ready',url:'https://replicate.delivery/out.mp4',computeSeconds:10.11});
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('refuses undocumented version or unchecked terms and rate',async()=>{
 const options={token:'mock',deadlineSeconds:40,termsReviewed:true,maxRateUSD:museRateUSD};
 assert.throws(()=>createMuseTalkLipsyncBenchmark({...options,termsReviewed:false}),/terms/);
 assert.throws(()=>createMuseTalkLipsyncBenchmark({...options,maxRateUSD:9}),/rate/);
 const t=createMuseTalkLipsyncBenchmark({...options,fetchImpl:async()=>Response.json({id:'unverified'})});
 await assert.rejects(t.verifyCurrentPrice(),/Nothing uploaded/);
});

test('per-take durable claim stops duplicate submit even on concurrent raw invocations',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'muse-paid-'));
 let submits=0;
 try{
  const quote={quoteId:'b'.repeat(64),estimatedCents:68,dollars:.68,ranges:[{start:48,end:96}]};
  let pending=[]; const stage=async()=>new Promise(resolve=>{pending.push(resolve);if(pending.length===2){for(const open of pending)open({});}});
  const opts={dir,quote,approval:{quoteId:quote.quoteId,maximumCents:68,approvePaidMedia:true},prepare:async()=>({}),transport:{stage,submit:async()=>{submits++;return 'fake1';}}};
  const results=await Promise.allSettled([advanceBenchmark(opts),advanceBenchmark(opts)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(submits,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
