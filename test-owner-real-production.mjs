import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {openOrders} from './customer-orders-store.mjs';
import {createOwnerProductionPolicy,mountOwnerProduction} from './customer-owner-production.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {createCustomerProduction} from './customer-production.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {createCheckout} from './customer-paypal.mjs';

const owner=randomUUID(), other=randomUUID();
const tmp=await mkdtemp(path.join(tmpdir(),'cutloopz-owner-production-'));
const databasePath=path.join(tmp,'orders.sqlite');
const orders=openOrders(databasePath),events=[];
const env={CUTLOOPZ_OWNER_USER_ID:owner,CUTLOOPZ_OWNER_EMAIL:'configured@example.invalid',CUTLOOPZ_OWNER_PRODUCTION_ENABLED:'true',
 ENABLE_PAID_GENERATION:'true',CUTLOOPZ_OWNER_MAX_RENDER_USD:'5'};
const policy=createOwnerProductionPolicy(env);
const authorized=(id,order)=>policy.enabled()&&id===policy.id&&order.renderBudgetUSD<=policy.maxRenderUSD;
const options=()=>({customerEnabled:false,ownerEnabled:policy.enabled(),ownerId:policy.id,ownerMaxUSD:policy.maxRenderUSD});
const app=express();app.use(express.json());
const auth=async req=>req.headers['x-fixture-user']==='owner'?{id:owner,email:'configured@example.invalid'}:
 req.headers['x-fixture-user']==='other'?{id:other,email:'configured@example.invalid'}:
 req.headers['x-fixture-user']==='wrong-email'?{id:owner,email:'stranger@example.invalid'}:null;
let job;
const coordinator={
 async create(plan){events.push(['created',plan.maximumEstimatedUSD]);assert.equal(plan.approved,true);job={id:randomUUID(),clips:[{status:'created',number:1,startSeconds:0,durationSeconds:5,engine:'minimax'}],status:'created'};return job;},
 async advance(){events.push(['fixture-render']);job.clips[0].status='ready';job.clips[0].pilotId='minimax:max:fixture-retry';job.clips[0].retryHistory=[{pilotId:'minimax:fixture-initial'}];job.status='ready';},
 async read(id){assert.equal(id,job.id);return job;}
};
let paypalCalls=0;
const checkout=createCheckout({orders,merchantId:'fixture',request:async()=>{paypalCalls++;throw Error('Unexpected PayPal attempt');}});
const prepare=async order=>{assert.equal(order.payment,null);assert.equal(order.ownerAuthorization.userId,owner);return order.plan;};
const prepareOrder=async(user,body)=>{assert.equal(user.id,owner);return {plan:{title:body.title,artistName:body.artistName,durationSeconds:15,format:'vertical'},renderBudgetUSD:body.durationSeconds===30?8:4.125};};
const production=createCustomerProduction({orders,coordinator,prepare,enabled:policy.enabled,ownerAuthorized:authorized});
const experience=createCustomerExperience({orders,checkout,production,coordinator,enabled:()=>false,ownerAuthorized:authorized});
const worker=createCustomerWorker({orders,experience,coordinator,enabled:policy.enabled,eligible:o=>authorized(o.userId,o),workOptions:options,
 assemble:async(j,o)=>{events.push(['assemble',o.ownerAuthorization.userId]);const folder=path.join(tmp,j.id);await mkdir(folder);const artifact=path.join(folder,'final.mp4');await writeFile(artifact,'fixture video');
  await writeFile(path.join(folder,'production-quality.json'),JSON.stringify({version:1,technical:{status:'verified',fullDecode:true,width:756,height:1344,fps:24},creative:{visualSamples:'reviewed'},secretProbe:'should not leave the report'}));return {verified:true,path:artifact};}});
mountOwnerProduction(app,{authenticatedUser:auth,orders,experience,prepareOrder,policy,deliveryRoot:tmp,coordinator});
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port,root='/api/customer/owner/production';
const terms='real-production-cost-v1';
async function request(p,who='owner',body,headers={}){
 const r=await fetch(base+p,{method:body?'POST':'GET',redirect:'manual',headers:{'X-Fixture-User':who,...(body?{'Content-Type':'application/json','X-CutLoopz-Owner-Production':terms}:{}),...headers},body:body?JSON.stringify(body):undefined});
 return {status:r.status,data:await r.json().catch(()=>null),response:r};
}
try{
 assert.equal(createOwnerProductionPolicy({CUTLOOPZ_OWNER_EMAIL:'owner@example.invalid',ENABLE_PAID_GENERATION:'true',CUTLOOPZ_OWNER_PRODUCTION_ENABLED:'true',CUTLOOPZ_OWNER_MAX_RENDER_USD:'5'}).enabled(),false);
 assert.equal((await request('/owner-real-production.html','anonymous')).status,303);
 assert.equal((await request('/owner-real-production.html','other')).status,404);
 assert.equal((await request('/owner-real-production.html')).status,200);
 assert.equal((await request(root+'/config','wrong-email')).status,404);
 const cfg=await request(root+'/config');assert.equal(cfg.data.enabled,true);assert.match(cfg.response.headers.get('cache-control'),/no-store/);
 const body={title:'Fixture',artistName:'Owner',durationSeconds:15};
 assert.equal((await request(root+'/quotes','other',body)).status,404);
 assert.equal((await request(root+'/quotes','owner',body,{Origin:'https://stranger.invalid'})).status,403);
 assert.equal((await request(root+'/quotes','owner',{...body,durationSeconds:30})).status,400);
 const old=orders.ownerLifecycle.quote(owner,{title:'Expired'},4_125_000,Date.now()-16*60_000);
 const approval={approvePaidRender:true,approvalTerms:terms,approvalMicros:4_125_000};
 assert.equal((await request(root+'/quotes/'+old.id+'/approve','owner',approval)).status,400);
 const {data:quote}=await request(root+'/quotes','owner',body);
 const q=root+'/quotes/'+quote.quoteId+'/approve';
 assert.equal(quote.maxEstimatedRenderUSD,4.125);
 assert.equal((await request(q,'owner',{...approval,approvalMicros:1})).status,400);
 assert.equal((await request(q,'owner',{...approval,approvePaidRender:false})).status,400);
 assert.equal(orders.pendingRecovery().length,0);
 assert.deepEqual(events,[]);
 const [one,two]=await Promise.all([request(q,'owner',approval),request(q,'owner',approval)]);
 assert.equal(one.status,200);assert.equal(two.status,200);assert.equal(one.data.id,two.data.id);
 const oid=one.data.id,receipt=orders.get(oid);
 assert.equal(receipt.payment,null);assert.equal(receipt.priceCents,0);assert.equal(receipt.paypalId,null);
 assert.equal(orders.rewards(owner,{liveEnabled:true}).qualifyingVideos,0);
 assert.equal(orders.nextWork({customerEnabled:true}),null);
 assert.equal(orders.nextWork({...options(),ownerMaxUSD:4}),null);
 assert.equal((await request(root+'/orders/'+oid,'other')).status,404);
 assert.equal((await request(root+'/orders/'+oid)).data.state,'queued');
 const secondary=(await request(root+'/quotes','owner',body)).data;
 assert.equal((await request(root+'/quotes/'+secondary.quoteId+'/approve','owner',approval)).status,400);
 await assert.rejects(checkout.create({id:owner},oid));
 await assert.rejects(checkout.capture({id:owner},oid));
 assert.equal(paypalCalls,0);
 // PayPal is disabled, but trusted owner authorization still dispatches the same worker.
 assert.equal((await worker.runOnce()).state,'dispatched');
 assert.equal((await worker.runOnce()).state,'advanced');
 assert.equal((await worker.runOnce()).state,'complete');
 const result=(await request(root+'/orders/'+oid)).data;
 assert.equal(result.state,'complete');assert.equal(result.resultUrl,'/cinema.html?order='+oid);
 assert.equal(result.actualProviderCostUSD,null);assert.equal(result.actualCostStatus,'not-verified');
 assert.deepEqual(result.quality,{technical:'verified',width:756,height:1344,fps:24,visualSamples:true,lipSyncAccuracy:'not-measured',naturalMotion:'not-measured',editorialQuality:'not-assessed'});
 assert.equal(result.authorizationType,'owner-test');assert.equal(result.paid,false);
 assert.deepEqual(result.providerRequests,[{scene:1,engine:'minimax',endpoint:'fal-ai/minimax-h3-turbo/reference-to-video',attempt:1,current:false,requestId:'fixture-initial',pipelineStatus:null},{scene:1,engine:'minimax',endpoint:'minimax/h3-max/reference-to-video',attempt:2,current:true,requestId:'fixture-retry',pipelineStatus:'ready'}]);
 assert.equal(result.productionPlan.shots[0].recordedEndpoint,'minimax/h3-max/reference-to-video');
 assert.deepEqual(events,[['created',4.125],['fixture-render'],['assemble',owner]]);
 assert.equal(orders.pendingRecovery().length,0);assert.equal(orders.rewards(owner,{liveEnabled:true}).qualifyingVideos,0);
 const reader=openOrders(databasePath);try{assert.equal(reader.get(oid).ownerAuthorization.userId,owner);assert.equal(reader.get(oid).payment,null);}finally{reader.close();}
 env.ENABLE_PAID_GENERATION='false';
 assert.equal((await request(root+'/quotes/'+secondary.quoteId+'/approve','owner',approval)).status,503);
 assert.equal((await request(root+'/config')).data.enabled,false);
 console.log('Owner production test: authenticated access, immutable capped approval, SQLite replay/restart, existing worker dispatch and delivery, PayPal off/no fictitious payment, no rewards or provider costs.');
}finally{await new Promise(r=>server.close(r));orders.close();await rm(tmp,{recursive:true,force:true});}
