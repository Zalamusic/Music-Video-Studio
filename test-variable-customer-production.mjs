import {verifyFinalMux} from './intelligence/oacaa/final-mux-quality.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,mkdir,writeFile,readFile,copyFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {openOrders} from './customer-orders-store.mjs';
import {createOwnerProductionPolicy,mountOwnerProduction} from './customer-owner-production.mjs';
import {createCustomerProduction} from './customer-production.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {createAssembly,customerDelivery} from './customer-assembly.mjs';
import {createVariableQuality} from './customer-variable-qa.mjs';
import {makeVariableRenderSnapshot,createVariableAuthority,createVariableCorrectionAuthority,attestVariableInputs,requireVariableRenderSnapshot} from './customer-variable-production.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
const ff=(args)=>promisify(execFile)('ffmpeg',['-v','error','-nostdin','-y',...args],{timeout:25000});
const types='real-production-cost-v1';
const rate={minimax:.5};
const creative='Keep the locked artist, silhouette, score and room.';
const budget=2;

async function fixture(fn){
 const root=await mkdtemp(path.join(os.tmpdir(),'obin-customer-variable-'));
 try{
  const owner=randomUUID(),paths={songPath:path.join(root,'score.wav'),photoPaths:[path.join(root,'ref.png')]};
  paths.photoPath=paths.photoPaths[0];
  await ff(['-f','lavfi','-i','sine=f=440:r=48000:d=16','-c:a','pcm_s16le',paths.songPath]);
  await ff(['-f','lavfi','-i','color=navy:s=144x144','-frames:v','1','-threads','1',paths.photoPath]);
  let at=0;
  const shots=[4,6,5].map((d,i)=>{
   const s={id:'shot-'+(i+1),startMs:at,endMs:at+d*1000,sourceMs:d*1000,trimInMs:0,trimOutMs:0,engine:'minimax',
    lipSync:'none',firstFrameReferenceId:null,referenceIds:['ref-1'],continuityFromShotId:null,
    generatorPrompt:creative+'\n\nIndependently staged shot '+(i+1),renderKey:fingerprint(['fixture',i]),
    editorial:i===1?{type:'fade-out',atMs:at,startMs:at-750,endMs:at,pictureOnly:true}:{type:'cut',atMs:at}};
   at=s.endMs;return s;
  });
  const executive={review:{status:'owner-review-required'},contract:{kind:'oacaa-variable-timeline',format:'landscape',durationMs:15000,
   soundtrack:{preserve:true},inserts:[],shots,contractFingerprint:fingerprint(shots)},
   preview:{plan:{scenes:shots.map(x=>({id:x.id,objective:'Fixture coverage',musicalSection:'intro'}))}}};
  const proof=await attestVariableInputs(root,paths);
  const snapshot=makeVariableRenderSnapshot({executive,mediaProof:proof,prices:rate,durationSeconds:15,format:'landscape',preparationId:randomUUID()});
  assert.equal(snapshot.estimatedMicros,2e6);
  const env={ENABLE_PAID_GENERATION:'true',CUTLOOPZ_OWNER_PRODUCTION_ENABLED:'true',CUTLOOPZ_OWNER_MAX_RENDER_USD:'2',
   CUTLOOPZ_OACAA_VARIABLE_RENDERER_ENABLED:'true',CUTLOOPZ_OWNER_USER_ID:owner};
  const privateGrants=path.join(root,'approved-variable-production');await mkdir(privateGrants,{mode:0o700});
  const file=path.join(privateGrants,snapshot.preparationId+'.json');
  const auth=createVariableAuthority({root,env});
  const grant=(reserve=0)=>writeFile(file,JSON.stringify({version:1,ownerUserId:owner,reviewDigest:snapshot.reviewDigest,preparationId:snapshot.preparationId,
   assetDigest:fingerprint(proof),provider:'fal',providerHardCapVerified:true,providerCapEvidenceDigest:fingerprint('no actual service fixture'),
   privateDisclosureApproved:true,qualityGateApproved:true,noAutomaticResubmit:true,maxTotalMicros:2e6+reserve,...(reserve?{correctionReserveMicros:reserve}:{}),expiresAt:Date.now()+600000}),{mode:0o600});
  await fn({root,owner,paths,shots,snapshot,env,auth,grant,privateGrants});
 }finally{await rm(root,{recursive:true,force:true});}
}

test('variable proof, price revision, cap, reset and second order fail closed before any provider request',()=>fixture(async({root,owner,paths,snapshot,auth,grant})=>{
 let n=0;const adapter={async submit(){n++;throw Error('unconfirmed fixture outcome');},async status(){throw Error('unconfirmed');}};
 const conf={baseDir:path.join(root,'jobs'),adapter,pricingVerified:true,enginePrices:rate,authorizeVariable:auth,attestVariable:p=>attestVariableInputs(root,p)};
 const renderer=createPilotOrchestrator(conf);
 const order={id:randomUUID(),userId:owner};
 const spec={...paths,oacaaVariable:snapshot,variableOrder:order,approved:true,format:'landscape',durationSeconds:15,maximumEstimatedUSD:budget};
 await assert.rejects(renderer.create(spec));assert.equal(n,0);
 await grant();
 await assert.rejects(renderer.create({...spec,maximumEstimatedUSD:1.9}),/cap/);
 await assert.rejects(renderer.create({...spec,oacaaVariable:{...snapshot,estimatedMicros:1}}),/fingerprint/);
 const job=await renderer.create(spec);
 await assert.rejects(renderer.create({...spec,variableOrder:{...order,id:randomUUID()}}),/another order/);
 await assert.rejects(createPilotOrchestrator({...conf,enginePrices:{minimax:.6}}).advance(job.id),/shot changed/);
 assert.equal(n,0);
 const once=await renderer.advance(job.id);assert.equal(once.status,'needs-review');
 assert.equal((await createPilotOrchestrator(conf).advance(job.id)).status,'needs-review');
 assert.equal(n,1);
}));

test('altered or legacy unbound fades are held instead of silently exported at a default duration',()=>fixture(async({root,snapshot,grant,paths,owner,auth})=>{
 assert.equal(snapshot.shots[0].exitFadeMs,750);
 for(const change of [s=>delete s.exitFadeMs,s=>{s.exitFadeMs=2001;},s=>{s.exit='cut';}]){
  const {reviewDigest,...body}=structuredClone(snapshot);change(body.shots[0]);
  assert.throws(()=>requireVariableRenderSnapshot({...body,reviewDigest:fingerprint(body)}),/Variable shot changed/);
 }
 await grant();
 let touches=0;
 const adapter={async submit(){touches++;throw Error('No provider calls');},async status(){throw Error('No provider calls');},
  async download(){touches++;throw Error('No media touches');}};
 const c=createPilotOrchestrator({baseDir:path.join(root,'jobs'),adapter,pricingVerified:true,enginePrices:rate,
  authorizeVariable:auth,attestVariable:p=>attestVariableInputs(root,p)});
 const job=await c.create({...paths,oacaaVariable:snapshot,variableOrder:{id:randomUUID(),userId:owner},
  format:'landscape',durationSeconds:15,approved:true,maximumEstimatedUSD:budget});
 job.clips[0].intelligence.edit.exitFadeMs=500;
 await writeFile(path.join(root,'jobs',job.id,'job.json'),JSON.stringify(job));
 await assert.rejects(c.advance(job.id),/Protected variable route/);
 job.status='ready';
 await assert.rejects(createAssembly({root,adapter})(job),/Approved variable picture edit changed/);
 assert.equal(touches,0);
}));

test('original owner HTTP quote -> durable variable worker -> reviewed real local Cinema artifact and notifications',()=>fixture(async({root,owner,paths,shots,snapshot,env,auth,grant})=>{
 const policy=createOwnerProductionPolicy(env);const orders=openOrders(path.join(root,'orders.sqlite'));
 const adapter={submits:[],duplicates:0,
  async submit(req){const i=this.submits.length;assert.equal(req.durationSeconds,[4,6,5][i]);this.submits.push(req.durationSeconds);
   return {id:'minimax:max:local-'+i,status:'queued'};},
  async status(){return {status:'ready'};},
  async download(id,dest){const i=Number(id.split('-').at(-1));await copyFile(path.join(root,'input-'+i+'.mp4'),dest);this.duplicates++;}
 };
 for(const [i,s] of shots.entries())await ff(['-f','lavfi','-i','testsrc2=s=144x144:r=24:d='+s.sourceMs/1000,'-c:v','libx264','-threads','1',path.join(root,'input-'+i+'.mp4')]);
 const conf={baseDir:path.join(root,'jobs'),adapter,pricingVerified:true,enginePrices:rate,authorizeVariable:auth,attestVariable:p=>attestVariableInputs(root,p)};
 const coordinator=createPilotOrchestrator(conf);
 const rootOutput=path.join(root,'delivery');
 const prepare=async o=>o.plan, authorized=(id,o)=>id===owner&&o.renderBudgetUSD<=budget;
 const production=createCustomerProduction({orders,coordinator,prepare,enabled:policy.enabled,ownerAuthorized:authorized});
 const experience=createCustomerExperience({orders,production,coordinator,checkout:{},enabled:()=>false,ownerAuthorized:authorized});
 const q=createVariableQuality({root,adapter});
 const assemble=job=>{const qa=q.prepare(job);return createAssembly({root:rootOutput,adapter:qa,reviewQuality:qa.reviewQuality})(job);};
 const worker=()=>createCustomerWorker({orders,experience,coordinator,enabled:policy.enabled,
  workOptions:()=>({customerEnabled:false,ownerEnabled:true,ownerId:owner,ownerMaxUSD:budget}),assemble});
 const app=express();app.use(express.json());
 const authUser=req=>req.headers['x-fixture-user']==='owner'?{id:owner}:{id:randomUUID()};
 mountOwnerProduction(app,{authenticatedUser:authUser,orders,experience,coordinator,policy,deliveryRoot:rootOutput,
  prepareOrder:async(user,body,options)=>{
   assert.equal(options.ownerQualification,true);
   assert.equal(body.obinReview.reviewDigest,snapshot.reviewDigest);
   await auth({ownerUserId:user.id,snapshot});
   return {plan:{...paths,title:body.title,oacaaVariable:snapshot,durationSeconds:15,format:'landscape'},renderBudgetUSD:2};
  }});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/api/customer/owner/production';
 const HTTP=(route,body,who='owner')=>fetch(base+route,{method:body?'POST':'GET',headers:{'x-fixture-user':who,'content-type':'application/json','X-CutLoopz-Owner-Production':types},
  body:body?JSON.stringify(body):undefined});
 try{
  const body={title:'Variable fixture',obinReview:{id:snapshot.preparationId,renderer:snapshot.kind,reviewDigest:snapshot.reviewDigest}};
  assert.equal((await HTTP('/quotes',body)).status,400);assert.equal(adapter.submits.length,0);
  await grant();
  const quote=await (await HTTP('/quotes',body)).json();assert.equal(quote.renderer,snapshot.kind);assert.equal(quote.plannedShots,3);
  const {id}=await (await HTTP('/quotes/'+quote.quoteId+'/approve',{approvePaidRender:true,approvalTerms:types,approvalMicros:2e6})).json();
  assert.ok(id);
  assert.equal((await worker().runOnce()).state,'dispatched');
  for(let i=0;i<6;i++)assert.equal((await worker().runOnce()).state,'advanced');
  assert.deepEqual(adapter.submits,[4,6,5]);
  const job=await createPilotOrchestrator(conf).read(orders.get(id).jobId);
  assert.equal(job.status,'ready');assert.equal((await worker().runOnce()).state,'awaiting-footage-qualification');
  assert.equal(orders.get(id).deliveryPath,null);
  // Produce an explicitly simulated independent approval for each real local
  // clip without claiming that the fixture images passed semantic evaluation.
  for(const c of job.clips){
   const folder=await q.shotFolder(job,c),work=path.join(root,'inspection-'+c.number+'.mp4');
   await q.prepare(job).download(c.pilotId,work);
   try{await q.prepare(job).reviewQuality({file:work,clip:c});}catch(e){assert.equal(e.code,'OBIN_VARIABLE_QA_WAITING');}
   const ticket=JSON.parse(await readFile(path.join(folder,'quality-request.json'),'utf8'));
   await writeFile(path.join(folder,'quality-approval.json'),JSON.stringify({...ticket,independentFullFootageReview:true,
    reviewer:'fixture-only',expiresAt:Date.now()+300000,checks:Object.fromEntries(ticket.required.map(k=>[k,'pass']))}),{mode:0o600});
  }
  assert.equal((await worker().runOnce()).state,'complete');
  assert.deepEqual(adapter.submits,[4,6,5]);assert.equal(adapter.duplicates,3);
  const delivery=await customerDelivery({orders,user:{id:owner},id,root:rootOutput});
  assert.ok(delivery.size>1000);
  const report=JSON.parse(await readFile(path.join(path.dirname(delivery.path),'production-quality.json'),'utf8'));
  assert.equal(report.scenes[0].edit.exitFadeMs,750);
  assert.equal(report.scenes[0].frames,96);
  assert.equal(report.scenes[1].firstFrame,96);
  const pixel=async frame=>(await promisify(execFile)('ffmpeg',['-v','error','-i',delivery.path,'-vf',
   `select=eq(n\\,${frame}),scale=1:1,format=gray`,'-frames:v','1','-f','rawvideo','pipe:1'],{encoding:'buffer'})).stdout[0];
  assert.ok((await pixel(77))>70,'picture is bright before the approved fade');
  assert.ok((await pixel(86))<65,'picture is visibly darkening inside the 750-ms fade');
  assert.ok((await pixel(95))<10,'picture reaches black at the approved cut');
  assert.ok((await pixel(96))>70,'next shot opens on the same approved frame');
  const mux=await verifyFinalMux({original:paths.songPath,final:delivery.path,seconds:15,timeline:job.clips});
  assert.equal(mux.frameCount,360);assert.equal(mux.soundtrack.status,'decoded-stereo-clock-and-mix-verified');
  assert.equal(mux.semanticQualityVerified,false);assert.equal(mux.lipSyncVerified,false);
  await assert.rejects(customerDelivery({orders,user:{id:randomUUID()},id,root:rootOutput}),/unavailable/);
  const result=await(await HTTP('/orders/'+id)).json();
  assert.equal(result.resultUrl,'/cinema.html?order='+id);assert.equal(result.totalScenes,3);
  assert.equal(orders.notifications(owner).filter(n=>n.kind==='complete').length,1);
  assert.equal((await HTTP('/orders/'+id,undefined,'other')).status,404);
 }finally{await new Promise(r=>server.close(r));orders.close();}
}));

test('a separate correction approval reserves one confirmed failed shot; all other receipts and clocks stay intact',()=>fixture(async({root,owner,paths,snapshot,auth,grant,privateGrants})=>{
 await grant(500000);
 let calls=[];
 const adapter={async submit(r){calls.push(r);return {id:'minimax:max:sim-'+calls.length,status:'queued'};},async status(){return {status:'ready'};}};
 const config={baseDir:path.join(root,'jobs'),pricingVerified:true,enginePrices:rate,adapter,attestVariable:p=>attestVariableInputs(root,p),
  authorizeVariable:auth,authorizeVariableCorrection:createVariableCorrectionAuthority({root})};
 const c=createPilotOrchestrator(config);
 const id=randomUUID();
 const job=await c.create({...paths,format:'landscape',durationSeconds:15,approved:true,maximumEstimatedUSD:2.5,
  oacaaVariable:snapshot,variableOrder:{id,userId:owner}});
 for(let i=0;i<6;i++)await c.advance(job.id);
 const old=await c.read(job.id);assert.equal(old.status,'ready');
 const target=old.clips[0],retry={scene:1,pilotId:target.pilotId,issues:['camera']};
 await assert.rejects(c.retryRejected(job.id,retry),e=>e.code==='OBIN_VARIABLE_QA_WAITING');
 assert.equal(calls.length,3);
 await writeFile(path.join(privateGrants,snapshot.preparationId+'.correction.json'),JSON.stringify({
  version:1,orderId:id,jobId:job.id,reviewDigest:snapshot.reviewDigest,priorReceipt:target.pilotId,renderKey:target.variableRenderKey,
  shotNumber:1,issue:'camera',priorBillingSettled:true,providerSettlementDigest:fingerprint('a fake, settled fixture receipt'),
  exactRetryApproved:true,expiresAt:Date.now()+300000
 }),{mode:0o600});
 const changed=await c.retryRejected(job.id,retry);assert.equal(changed.clips[0].pilotId,null);
 const recovered=createPilotOrchestrator(config);
 await recovered.advance(job.id);await recovered.advance(job.id);
 const done=await recovered.read(job.id);assert.equal(done.status,'ready');
 assert.deepEqual(done.clips.slice(1),old.clips.slice(1));
 assert.deepEqual(calls.map(x=>x.durationSeconds),[4,6,5,4]);assert.match(calls[3].creativePrompt,/approved composition/);
 assert.equal(done.clips[0].retryHistory[0].pilotId,target.pilotId);
 await assert.rejects(recovered.retryRejected(job.id,{...retry,pilotId:done.clips[0].pilotId}),/no reserved/i);
}));
