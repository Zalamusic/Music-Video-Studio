import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createCustomerObinPreparation,mountCustomerObinPreparation} from './customer-obin-preparation.mjs';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {composeCustomerRuntime} from './customer-runtime-composition.mjs';

import {createFilmMemory} from './intelligence/oacaa/film-memory.mjs';

async function fixture(cb,{film=false,pilot=false,stemIntervals,disableVocalRoute=false}={}){
 const root=await mkdtemp(path.join(os.tmpdir(),'obin-customer-app-'));let service;let server;
 const user=pilot?randomUUID():'fixture-artist',other='fixture-outsider',folder=path.join(root,'customer-assets',user),man=path.join(root,'approved-manifests','assets',user);
 try{
  await mkdir(folder,{mode:0o700,recursive:true});await mkdir(man,{mode:0o700,recursive:true});
  const songId=randomUUID(),photoId=randomUUID();
  const media=[[songId,'audio',['-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=16','-f','wav']],
   [photoId,'image',['-f','lavfi','-i','color=navy:s=96x128','-frames:v','1','-threads','1','-f','image2','-c:v','png']]];
  for(const [id,kind,args] of media){
   const file=path.join(folder,id);
   const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,file],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
   await writeFile(path.join(man,id+'.json'),JSON.stringify({userId:user,kind,path:file}),{mode:0o600});
  }
  if(film){
   const hash=x=>createHash('sha256').update(x).digest('hex');
   const mem=createFilmMemory({root,mode:'apply',authorizeReview:x=>['author-fixture','separate-reviewer-fixture'].includes(x)?x:null});
   const genre='rnb',techniqueId='visual-bookend-frames';
   const evidenceIds=Array.from({length:3},(_,i)=>mem.ingest({genre,techniqueId,kind:'detached-production-comparison',
    sourceDigest:hash('fixture-s'+i),groupDigest:hash('fixture-g'+i),rights:'owned-detached',
    basis:'independent-owner-comparison',outcome:'supports'},'author-fixture').id);
   mem.review({genre,techniqueId,status:'validated',evidenceIds,applyApproved:true},'separate-reviewer-fixture');
  }
  const env=film?{OBIN_OACAA_FILM_MEMORY_MODE:'apply'}:{};
  const stemCalls={count:0};
  if(pilot)Object.assign(env,{CUTLOOPZ_OACAA_PILOT_VOCALS_ENABLED:'true',CUTLOOPZ_LTX_VOCAL_STEM_ENABLED:'true',
   CUTLOOPZ_OACAA_VARIABLE_RENDERER_ENABLED:'true',CUTLOOPZ_ISOLATED_STAGING:'true',CUTLOOPZ_OWNER_USER_ID:user,CUTLOOPZ_PRICING_VERIFIED:'true',
   CUTLOOPZ_MINIMAX_5S_USD:'.50',...(!disableVocalRoute?{CUTLOOPZ_LTX_5S_USD:'.51'}:{})});
  const preparePilotStem=pilot?async({id,songPath,durationSeconds})=>{
   stemCalls.count++;
   const dir=path.join(root,'customer-vocals',id);await mkdir(dir,{mode:0o700,recursive:true});
   const audioPath=path.join(dir,'vocals.wav');
   const ff=spawnSync('ffmpeg',['-nostdin','-v','error','-y','-f','lavfi','-i',
    'aevalsrc=if(between(t\\,4\\,11)\\,0.15*sin(2*PI*151*t)\\,0):s=44100:d=15','-ac','2','-c:a','pcm_f32le',audioPath],{encoding:'utf8'});
   assert.equal(ff.status,0,ff.stderr);
   const hash=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
   const alignment={status:'zero-offset-verified',sampleCount:44100*durationSeconds,sampleRate:44100,channels:2,startSample:0,
    verifiesLeadSingerOrPhonemeAlignment:false,reconstructionCorrelation:.999,relativeReconstructionError:.01};
   const receipt={version:2,durationSeconds,sourceFingerprint:await hash(songPath),stemFingerprint:await hash(audioPath),alignment};
   await writeFile(path.join(dir,'alignment.json'),JSON.stringify(receipt),{mode:0o600});
   return {...receipt,intervals:stemIntervals??[{startSeconds:5,endSeconds:10.5}],audioPath};
  }:undefined;
  service=await createCustomerObinPreparation({root,env,preparePilotStem});
  const app=express();app.use(express.json());
  mountCustomerObinPreparation({app,authRouter:{authenticatedUser(req){const owner=req.get('x-fixture-user');return owner?{id:owner}:null;}},service});
  server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api/customer/production/preparation';
  const payload={requestId:randomUUID(),songId,photoIds:[photoId],durationSeconds:15,format:'vertical',creativeDirectionMode:'obin',
   title:'A private qualification fixture',artistName:'Zala fixture',genre:'R&B',subgenre:'Alternative R&B',productionStyle:'story',
   creativeDirection:'Keep the original artist identity and do not alter the approved clothes.',audioRightsConfirmed:true};
  const post=(body,userId=user,headers={})=>fetch(base,{method:'POST',
   headers:{'content-type':'application/json','x-fixture-user':userId,...headers},body:JSON.stringify(body)});
  await cb({root,payload,post,user,other,service,base,stemCalls});
 }finally{if(server)await new Promise(r=>server.close(r));if(service)service.close();await rm(root,{recursive:true,force:true});}
}
test('same production route serves actual local OBIN plan over HTTP and binds the existing renderer review',()=>fixture(async({root,payload,post,user,service,base})=>{
 const notAuth=await fetch(base);assert.equal(notAuth.status,401);
 assert.equal((await post(payload,user,{origin:'https://another-site.invalid'})).status,403);
 const good=await post(payload);assert.equal(good.status,200,await good.clone().text());const p=await good.json();
 assert.equal(p.status,'planned-for-review',JSON.stringify(p));
 assert.equal(p.timeline[0].startMs,0);assert.equal(p.timeline.at(-1).endMs,15000);
 assert.equal(p.preparationId,payload.requestId);assert.equal(p.quote,null);assert.equal(p.variableDispatch,false);assert.equal(p.providerCalls,0);
 assert.ok(!JSON.stringify(p).includes(root)&&!JSON.stringify(p).includes('songId')&&!JSON.stringify(p).includes('"price"'));
 assert.deepEqual(await (await post(payload)).json(),p);
 const obinReview={id:payload.requestId,renderer:'existing-fixed-production'};
 assert.equal(service.verifyReview({id:user},{...payload,obinReview}).variableTimelineApproved,false);
 assert.throws(()=>service.verifyReview({id:user},{...payload,creativeDirection:'Swapped story',obinReview}),/changed/);
 const sr=await createCustomerObinPreparation({root,env:{}});
 try{assert.equal(sr.verifyReview({id:user},{...payload,obinReview}).acceptedRenderer,obinReview.renderer);}
 finally{sr.close();}
}));
test('route rejects changed request, foreign media and foreign review; never starts checkout itself',()=>fixture(async({payload,post,user,other,service})=>{
 assert.equal((await post(payload,other)).status,400);
 assert.equal((await post({...payload,provider:'external-model'},user)).status,400);
 assert.equal((await post(payload,user)).status,200);
 assert.equal((await post({...payload,subgenre:'A different genre'},user)).status,409);
 const obinReview={id:payload.requestId,renderer:'existing-fixed-production'};
 assert.throws(()=>service.verifyReview({id:other},{...payload,obinReview}),/expired/);
 assert.throws(()=>service.verifyReview({id:user},{...payload,obinReview:{...obinReview,renderer:'variable'}}),/Confirm/);
}));
test('customer web staging path and preserved checkout are mounted as one app',async()=>{
 const server=await readFile('server.js','utf8'),site=await readFile('public/customer-production-checkout.js','utf8');
 assert.match(server,/mountCustomerObinPreparation\(\{app,authRouter:customerAuthRouter/);
 assert.match(site,/action\(panel,'Continue with current production renderer'/);
 assert.match(site,/getPayPal\(/);assert.match(site,/\/cinema\.html\?order=/);
});

test('customer staging A/B: validated craft influences actual shot and prompt preparation without changing timing or enabling disclosure',async()=>{
 const without=await fixtureResult(false);
 const withFilm=await fixtureResult(true);
 assert.ok(without.timeline.length>0);
 assert.deepEqual(without.cinematicKnowledge.applied,[]);
 assert.deepEqual(withFilm.cinematicKnowledge.applied.map(x=>x.id),['visual-bookend-frames'],JSON.stringify(withFilm));
 assert.ok(withFilm.cinematicKnowledge.applied[0].shots>0);
 assert.deepEqual(withFilm.timeline,without.timeline);
 assert.equal(withFilm.renderer,without.renderer);
 assert.equal(withFilm.providerCalls,0);
 assert.equal(withFilm.variableDispatch,false);
 assert.equal(withFilm.quote,null);
 async function fixtureResult(film){
  let result;
  await fixture(async({payload,post})=>{
   const r=await post(payload);assert.equal(r.status,200,await r.clone().text());result=await r.json();
   assert.equal(result.status,'planned-for-review',JSON.stringify(result));
   assert.ok(!JSON.stringify(result).includes('fixture-s'));
  },{film});
  return result;
 }
});

test('owner-only asynchronous CPU stem preflight binds one approved singing window to the actual app snapshot',()=>fixture(async({root,payload,post,user,other,service,stemCalls})=>{
 const req={...payload,productionStyle:'hybrid',creativeDirection:'Preserve the artist. Use a story-led entrance and one short lead performance.'};
 assert.equal((await post(req,other)).status,400);
 const first=await post(req);assert.equal(first.status,202,await first.clone().text());
 let p;
 for(let i=0;i<32;i++){
  const r=await post(req);p=await r.json();if(r.status===200)break;
  assert.equal(r.status,202,JSON.stringify(p));await new Promise(r=>setTimeout(r,125));
 }
 assert.equal(p.vocalPilot?.status,'lead-and-start-frame-review-required',JSON.stringify(p));assert.equal(p.variableQualification,undefined);
 const dir=path.join(root,'approved-manifests','pilot-vocal',user);await mkdir(dir,{mode:0o700,recursive:true});
 await writeFile(path.join(dir,req.requestId+'.json'),JSON.stringify({version:1,ownerId:user,preparationId:req.requestId,
  candidateDigest:p.vocalPilot.candidateDigest,artistOnlyConfirmed:true,startReferenceConfirmed:true,expiresAt:Date.now()+600000}),{mode:0o600});
 const r=await post(req), approved=await r.json();assert.equal(r.status,200,JSON.stringify(approved));
 assert.equal(approved.status,'planned-for-review',JSON.stringify(approved));
 assert.equal(approved.vocalPilot.status,'exact-local-stem-window-approved');
 assert.equal(approved.timeline.filter(s=>s.lipSync==='planned').length,1);
 assert.equal(approved.variableDispatch,false);assert.equal(approved.providerCalls,0);assert.equal(stemCalls.count,1);
 const v=approved.variableQualification;
 assert.ok(v?.reviewDigest,JSON.stringify(approved));
 const review=service.verifyReview({id:user},{...req,obinReview:{id:req.requestId,renderer:v.renderer,reviewDigest:v.reviewDigest}});
 assert.equal(review.snapshot.shots.filter(s=>s.engine==='ltx').length,1);
 assert.equal(review.snapshot.shots.find(s=>s.engine==='ltx').frame,0);
 assert.match(review.snapshot.mediaProof.isolatedVocal,/^[a-f0-9]{64}$/);
},{pilot:true}));


test('owner Auto qualifies an exact singing shot instead of silently quoting a picture-only plan while approval is pending',()=>fixture(async({root,payload,post,user,service,stemCalls})=>{
 const req={...payload,productionStyle:'auto'};
 let r=await post(req), p=await r.json();assert.equal(r.status,202);
 for(let i=0;i<60&&r.status===202;i++){await new Promise(resolve=>setTimeout(resolve,100));r=await post(req);p=await r.json();}
 assert.equal(r.status,200,JSON.stringify(p));assert.equal(p.vocalPilot.status,'lead-and-start-frame-review-required',JSON.stringify(p));
 assert.equal(p.vocalPilot.plannedSingingShots,0);assert.equal(p.variableQualification,undefined);
 assert.throws(()=>service.verifyReview({id:user},{...req,obinReview:{id:req.requestId,renderer:'oacaa-variable-production-v1',reviewDigest:'a'.repeat(64)}}),/approval is missing/);
 const dir=path.join(root,'approved-manifests','pilot-vocal',user);await mkdir(dir,{mode:0o700,recursive:true});
 const grantFile=path.join(dir,req.requestId+'.json');
 const grant={version:1,ownerId:user,preparationId:req.requestId,candidateDigest:p.vocalPilot.candidateDigest,artistOnlyConfirmed:true,
  startReferenceConfirmed:true,expiresAt:Date.now()+600000};
 await writeFile(grantFile,JSON.stringify(grant),{mode:0o600});
 r=await post(req);p=await r.json();assert.equal(r.status,200,JSON.stringify(p));
 assert.equal(p.vocalPilot.status,'exact-local-stem-window-approved',JSON.stringify(p));
 assert.equal(p.vocalPilot.plannedSingingShots,1);assert.equal(p.vocalPilot.providerExecutionVerified,false);
 const review=service.verifyReview({id:user},{...req,obinReview:{id:req.requestId,renderer:p.variableQualification.renderer,reviewDigest:p.variableQualification.reviewDigest}});
 const singing=review.snapshot.shots.filter(s=>s.singing);
 assert.equal(singing.length,1);assert.equal(singing[0].engine,'ltx');assert.equal(singing[0].frame,0);
 assert.equal(singing[0].startMs,p.vocalPilot.window.startMs);assert.equal(singing[0].endMs,p.vocalPilot.window.endMs);
 assert.notEqual(review.snapshot.mediaProof.isolatedVocal,review.snapshot.mediaProof.score);
 assert.equal(stemCalls.count,1);assert.equal(p.providerCalls,0);
 const oldReview={id:req.requestId,renderer:p.variableQualification.renderer,reviewDigest:p.variableQualification.reviewDigest};
 await writeFile(grantFile,JSON.stringify({...grant,expiresAt:Date.now()-1}),{mode:0o600});
 const runtime=await composeCustomerRuntime({env:{CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,OUTPUT_DIR:root,FAL_KEY:'no-live-provider',
  CUTLOOPZ_LTX_VOCAL_STEM_ENABLED:'true',CUTLOOPZ_ISOLATED_STAGING:'true',CUTLOOPZ_PRICING_VERIFIED:'true',
  CUTLOOPZ_MINIMAX_5S_USD:'.50',CUTLOOPZ_LTX_5S_USD:'.51'},fal:{queue:{},storage:{}},obinPreparation:service,
  fetchImpl:async()=>assert.fail('quote gate must not contact a provider')});
 await assert.rejects(runtime.prepareOrder({id:user},{...req,obinReview:oldReview},{ownerQualification:true}),/lead-vocal and starting-frame approval expired/);
 const expired=await(await post(req)).json();
 assert.equal(expired.vocalPilot.status,'lead-and-start-frame-review-required');assert.equal(expired.variableQualification,undefined);
 assert.throws(()=>service.verifyReview({id:user},{...req,obinReview:oldReview}),/approval is missing/);
},{pilot:true}));

test('unavailable verified audio route never prepares a stem; Auto explains zero singing, requested performance stays unquotable',()=>fixture(async({payload,post,stemCalls})=>{
 const auto=await(await post({...payload,productionStyle:'auto'})).json();
 assert.equal(auto.vocalPilot.status,'no-verified-audio-driven-route');assert.equal(auto.vocalPilot.plannedSingingShots,0);
 assert.ok(auto.variableQualification,JSON.stringify(auto));
 const required=await(await post({...payload,requestId:randomUUID(),productionStyle:'performance'})).json();
 assert.equal(required.vocalPilot.status,'no-verified-audio-driven-route');assert.equal(required.variableQualification,undefined);
 assert.equal(stemCalls.count,0);assert.equal(auto.providerCalls,0);assert.equal(required.providerCalls,0);
},{pilot:true,disableVocalRoute:true}));


test('fixed-grid Auto distinguishes absent audio evidence from a missing LTX route and plans measured vocals when available',()=>fixture(async({root,payload,user})=>{
 const owned=id=>path.join(root,'customer-assets',user,id);
 const order={id:payload.requestId,renderBudgetUSD:2,plan:{durationSeconds:15,format:'vertical',productionStyle:'auto',
  creativeDirectionMode:'obin',creativeDirection:'The artist checks the empty studio before leaving.',songPath:owned(payload.songId),
  photoPath:owned(payload.photoIds[0]),photoPaths:payload.photoIds.map(owned)}};
 const make=({ltx=true,separate=null}={})=>createDirectProductionPlanner({root,env:{},budget:{maximumUSD:40,prices:{minimax:.5,...(ltx?{ltx:.51}:{})}},separate});
 const read=plan=>plan.sceneIntelligence[0].directing.vocalPlanning;
 const unknown=await make()(order);
 assert.deepEqual(read(unknown),{style:'auto',activity:'unknown',reason:'no-local-vocal-activity-evidence',plannedSingingShots:0});
 const active=async()=>({intervals:[{startSeconds:5,endSeconds:10}]});
 const unpriced=await make({ltx:false,separate:active})(order);
 assert.deepEqual(read(unpriced),{style:'auto',activity:'measured',reason:'no-verified-audio-driven-route',plannedSingingShots:0});
 const voiced=await make({separate:active})(order);
 assert.deepEqual(read(voiced),{style:'auto',activity:'measured',reason:'audio-driven-shots-planned',plannedSingingShots:1});
 assert.equal(voiced.sceneEngines[1],'ltx');
 assert.equal(voiced.songPath,order.plan.songPath);
}));
