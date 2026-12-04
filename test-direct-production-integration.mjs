import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {composeCustomerRuntime} from './customer-runtime-composition.mjs';
import {createCustomerProduction} from './customer-production.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {createContinuityRegistry} from './customer-continuity-registry.mjs';
import {openOrders} from './customer-orders-store.mjs';
import {createSingleFalSubmit} from './customer-fal-submit.mjs';
import {MINIMAX_MODEL} from './cutloopz-minimax-adapter.mjs';
import {LTX_MODEL} from './cutloopz-ltx-adapter.mjs';

const root=await mkdtemp(path.join(tmpdir(),'mvs-direct-production-'));
const user={id:'artist-one'};
const fsUser=path.join(root,'customer-assets',user.id);
const manifests=path.join(root,'approved-manifests','assets',user.id);
const photo=path.join(fsUser,'owned-photo'),song=path.join(fsUser,'owned-audio');
const previousEnv={...process.env};
process.env.FAL_KEY='test-no-provider';
delete process.env.CUTLOOPZ_GENRE_MODEL_PATH;
delete process.env.CUTLOOPZ_LIBROSA_ENABLED;
process.env.OBIN_DATABASE=path.join(root,'empty-knowledge.sqlite');
let orders;
try{
 await mkdir(fsUser,{recursive:true});await mkdir(manifests,{recursive:true});
 await copyFile(new URL('./ambience-assets/forest.jpg',import.meta.url),photo);
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=16','-c:a','pcm_s16le',song+'-test.wav']);
 await copyFile(song+'-test.wav',song);
 for(const [id,file,kind] of [['song',song,'audio'],['lead',photo,'image']]){
  await writeFile(path.join(manifests,id+'.json'),JSON.stringify({path:file,kind,userId:user.id}));
 }
 const env={PAYPAL_ENV:'sandbox',PAYPAL_CLIENT_ID:'fixture-client',PAYPAL_CLIENT_SECRET:'fixture-secret',OUTPUT_DIR:root,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,FAL_KEY:'fixture',CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_MINIMAX_5S_USD:'.46',CUTLOOPZ_LTX_5S_USD:'.51'};
 const calls=[],uploads=[],verified=[];
 const fal={queue:{
   submit:async()=>{throw Error('Customer production must not use retrying SDK POST');},
   status:async(model,{requestId})=>{assert.equal(calls[Number(requestId.slice(5))-1].model,model);return {status:'COMPLETED'};},
   result:async()=>{throw Error('No video downloads allowed in this test');}
  },storage:{upload:async blob=>{uploads.push(blob.type);return 'https://test.fal.media/fixture-'+uploads.length;}}};
 const mockFetch=async(url,options)=>{
  const model=String(url).replace(/^https:\/\/queue.fal.run\//,'');
  assert.ok([MINIMAX_MODEL,LTX_MODEL].includes(model),'Only managed queue fixtures may receive requests');
  assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Key fixture');
  calls.push({model,input:JSON.parse(options.body)});
  return {ok:true,json:async()=>({request_id:'clip-'+calls.length})};
 };
 let attempts=0;
 const uncertain=createSingleFalSubmit({credentials:'do-not-print',fetchImpl:async(_url,options)=>{
  attempts++;assert.ok(options.signal instanceof AbortSignal);assert.equal(options.redirect,'error');
  return {ok:false,status:503};
 }});
 await assert.rejects(uncertain(MINIMAX_MODEL,{input:{prompt:'fixture'}}),/not confirmed/);
 await assert.rejects(uncertain('untrusted/unknown',{input:{}}),/configuration/);
 assert.equal(attempts,1);
 const trusted=await composeCustomerRuntime({env,fal,fetchImpl:mockFetch});
 const body={songId:'song',photoIds:['lead'],artistName:'Artist One',durationSeconds:15,format:'vertical',audioRightsConfirmed:true,creativeDirection:'Enter the VIP club before the artist lip-syncs; the crowd has its own tasks.',genre:'R&B',vibe:'cobalt and amber'};
 await assert.rejects(trusted.prepareOrder({id:'artist-two'},body));
 await assert.rejects(trusted.prepareOrder(user,{...body,audioRightsConfirmed:false}));
 await assert.rejects(trusted.prepareOrder(user,{...body,performanceMode:'bypass'}),/available creative direction and production style/);
 const prepared=await trusted.prepareOrder(user,body);
 assert.equal(prepared.plan.productionVersion,1);
 assert.equal(prepared.renderBudgetUSD,1.53);
 assert.equal(calls.length,0);assert.equal(uploads.length,0);
 orders=openOrders(path.join(root,'orders.sqlite'));
 const order=orders.create(user.id,prepared.plan,prepared.renderBudgetUSD,6999);
 const {coordinator,prepare}=trusted;
 const production=createCustomerProduction({orders,coordinator,prepare,enabled:()=>true});
 const experience=createCustomerExperience({orders,checkout:{},production,coordinator,enabled:()=>true});
 const worker=createCustomerWorker({orders,experience,coordinator,enabled:()=>true,assemble:async job=>{
    verified.push(job.id);
    assert.deepEqual(job.clips.map(x=>x.status),['ready','ready','ready']);
    assert.equal(job.clips[1].intelligence.singing,true);
    assert.ok(job.clips[0].intelligence.blocking.extras.some(x=>x.reaction.includes('side-eye')));
    assert.equal(job.clips[2].intelligence.edit.exit,'cut');
    // This is a mock boundary only. No artifact bytes are created.
    return {path:path.join(root,'mock-video-not-created.mp4'),verified:true,technicalOnly:true};
  },prepareContinuity:async q=>{
    const previous=(await coordinator.read(q.jobId)).clips[q.sceneIndex-1];
    const dst=path.join(root,'jobs',q.jobId,'previous-fixture.jpg');
    await copyFile(photo,dst);
    return createContinuityRegistry({root}).approve({...q,path:dst,sourceSceneIndex:q.sceneIndex-1,sourcePilotId:previous.pilotId,approved:true});
  }});
 assert.equal((await worker.runOnce()).state,'idle');
 await assert.rejects(experience.dispatch(user,order.id));
 assert.equal(calls.length,0);
 orders.bind(order.id,'PAYPAL_ORDER_MOCK');
 const payment={captureId:'CAPTURE_MOCK',environment:'sandbox',status:'COMPLETED',currency:'USD',amountCents:6999,verified:true};
 orders.record(order.id,'PAYPAL_ORDER_MOCK',payment);
 assert.equal((await worker.runOnce()).state,'dispatched');
 assert.equal(calls.length,0);
 const attached=orders.get(order.id).jobId;
 assert.deepEqual((await coordinator.read(attached)).clips.map(c=>c.engine),['minimax','ltx','ltx']);
 assert.equal((await experience.dispatch(user,order.id)).jobId,attached);
 for(let i=0;i<6;i++)assert.equal((await worker.runOnce()).state,'advanced');
 assert.equal((await worker.runOnce()).state,'complete');
 assert.equal((await worker.runOnce()).state,'idle');
 assert.deepEqual(verified,[attached]);
 assert.deepEqual(calls.map(x=>x.model),[MINIMAX_MODEL,LTX_MODEL,LTX_MODEL]);
 assert.match(calls[0].input.prompt,/FEATURED EXTRAS|side-eye/);
 assert.equal(calls[0].input.enable_safety_checker,true);
 assert.equal(calls[0].input.prompt_expansion_mode,'disabled');
 assert.equal(calls[1].input.aspect_ratio,'9:16');
 assert.equal(uploads.filter(t=>t==='audio/wav').length,2);
 assert.equal(uploads.filter(t=>t==='image/jpeg').length,3);
 assert.equal((await experience.status(user,order.id)).state,'complete');
 assert.equal(orders.notifications(user.id).filter(n=>n.kind==='complete').length,1);
 orders.close();orders=openOrders(path.join(root,'orders.sqlite'));
 assert.equal(orders.get(order.id).jobId,attached);
 console.log('PASS direct production: actual owned-asset intake, WAV slicing, SQLite, dispatch and continuity registry; mocked H3 Max/LTX queue, assembly and provider/payment only. No network or video output.');
}finally{orders?.close();for(const k of Object.keys(process.env))if(!(k in previousEnv))delete process.env[k];Object.assign(process.env,previousEnv);await rm(root,{recursive:true,force:true});}
