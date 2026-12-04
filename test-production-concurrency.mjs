import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {openOrders} from './customer-orders-store.mjs';
import {productionConcurrency} from './customer-production-concurrency.mjs';

assert.deepEqual(productionConcurrency({}),{jobWorkers:2,sceneWindow:2});
assert.throws(()=>productionConcurrency({CUTLOOPZ_PRODUCTION_SCENE_WINDOW:'9'}),/integer/);
const temp=await mkdtemp(path.join(tmpdir(),'premiere-concurrency-'));
const shotCalls=[],polls=[],ready=new Set();
const photoPath=path.resolve('public/a_sleek_cinematic_logo_on_a_black_background_a_g.png');
let requests=0,uncertain=false;
const adaptor={
 async submit({startSeconds}){
  requests++;shotCalls.push(startSeconds);
  if(uncertain&&startSeconds===10)throw Error('Simulated uncertain response');
  return {id:'clip-'+startSeconds,status:'queued'};
 },
 async status(r){polls.push(r);return {status:ready.has(r)?'ready':'processing'};}
};
const args={
 baseDir:temp,adapter:adaptor,pricingVerified:true,sceneWindow:2,
 resolveContinuityFrame:async opts=>({approved:true,orderId:opts.jobId,sceneIndex:opts.sceneIndex,sourceSceneIndex:opts.sourceSceneIndex,path:photoPath})
};
try{
 let director=createPilotOrchestrator(args);
 const j=await director.create({durationSeconds:15,approved:true,maximumEstimatedUSD:1.5,photoPath,songPath:'/fixture.wav',frameContinuationScenes:[2]});
 await director.advance(j.id); await director.advance(j.id);
 assert.deepEqual(shotCalls,[0,10],'independent shot goes ahead of a blocked continuation');
 await director.advance(j.id);await director.advance(j.id);
 assert.deepEqual(polls,['clip-0','clip-10'],'poll both already-paid submissions');
 ready.add('clip-0');ready.add('clip-10');
 director=createPilotOrchestrator(args);
 for(let i=0;i<4;i++)await director.advance(j.id);
 assert.deepEqual(shotCalls,[0,10,5],'continuation waits for its preceding shot');
 ready.add('clip-5');
 await director.advance(j.id);
 assert.equal((await director.read(j.id)).status,'ready');
 const q=await director.create({durationSeconds:15,approved:true,maximumEstimatedUSD:1.5,photoPath,songPath:'/fixture.wav',frameContinuationScenes:[2]});
 uncertain=true;const prior=requests;
 for(let i=0;i<5;i++)await director.advance(q.id);
 assert.equal(requests,prior+2,'no resubmission after uncertain paid path');
 assert.equal((await director.read(q.id)).status,'needs-review');

 const store=openOrders(path.join(temp,'orders.sqlite'));
 try{
  const jobs=['a','b','c'].map(id=>({userId:id,...store.create(id,{},10)}));
  for(const {id,userId} of jobs){store.bind(id,'pp-'+userId);store.record(id,'pp-'+userId,{verified:true,status:'COMPLETED',currency:'USD',amountCents:6999,captureId:'capture-'+userId,environment:'sandbox'});}
  let entered=0,peak=0,assembled=0,assemblyPeak=0,activeAssembly=0;
  const worker=createCustomerWorker({orders:store,coordinator:{read:async id=>({id,status:'ready'})},enabled:()=>true,jobWorkers:2,
   experience:{async dispatch(_user,id){
    const payment=store.get(id).payment;
    assert.equal(store.claim(id,payment.captureId),true);
    entered++;peak=Math.max(peak,entered);
    await delay(15);
    entered--;
    store.attach(id,'job-'+id);
   }},
   async assemble(job){activeAssembly++;assemblyPeak=Math.max(assemblyPeak,activeAssembly);await delay(15);activeAssembly--;assembled++;return {path:'/fixture-'+job.id,verified:true};}
  });
  const first=worker.runBatch();assert.deepEqual(await worker.runBatch(),[],'no overlapping scheduler cycles');
  assert.equal((await first).length,2);
  assert.equal(peak,2,'two independent customers dispatch concurrently');
  assert.equal(store.get(jobs[2].id).jobId,null,'third customer waits for a free slot');
  assert.equal((await worker.runBatch()).length,2);
  assert.equal(assemblyPeak,1,'CPU assembly stays bounded');
  assert.equal(assembled,2);
  assert.equal((await worker.runBatch()).length,1);
  assert.ok(store.get(jobs[2].id).jobId);
 }finally{store.close();}
 console.log('Concurrency verified with fixture receipts: two paid jobs, independent shots, continuity barriers, durable restart, serial assembly, and no retry on uncertain submission.');
}finally{await rm(temp,{recursive:true,force:true});}
