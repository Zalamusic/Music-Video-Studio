import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,chmod,rm,realpath} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {collectMediaEvidence,getApprovedMediaFrame} from './intelligence/oacaa/media-evidence.mjs';
import {buildFilmObservationRequest,bindFilmObservationImages,validateFilmObservations,combineFilmObservationEvidence} from './intelligence/oacaa/film-observations.mjs';
import {analyzeFilmShots} from './intelligence/oacaa/film-shot-analysis.mjs';
import {openLiveBudget} from './intelligence/oacaa/live-budget.mjs';
import {createLiveCoordinator} from './intelligence/oacaa/live-coordinator.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';

const digest=x=>createHash('sha256').update(x).digest('hex');
const packet=req=>({observations:Object.fromEntries(req.schema.properties.observations.required.map(d=>[d,[]]))});
const choice=(label,sampleIds=['sample-1','sample-2'])=>({shotId:'shot-1',sampleIds,label});
async function fixture(cb){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'film-multimodal-')));
 try{
  const file=path.join(root,'private-fixture.mp4');
  const ff=spawnSync('ffmpeg',['-nostdin','-y','-v','error','-f','lavfi','-i','testsrc2=size=128x128:rate=24:duration=2',
   '-c:v','libx264','-threads','1','-pix_fmt','yuv420p',file],{encoding:'utf8'});
  assert.equal(ff.status,0,ff.stderr);
  await chmod(file,0o600);
  const referenceId='synthetic-owned-reference',sourceSha256=digest(await readFile(file));
  const source={id:referenceId,kind:'video',path:file,expectedSha256:sourceSha256};
  const map=await analyzeFilmShots({root,asset:source});
  const shots=map.shots.map(({startMs,endMs},i)=>({id:'fixture-shot-'+(i+1),startMs,endMs}));
  assert.equal(shots.length,1);
  const times=[400,1400];
  const collected=await collectMediaEvidence({root,assets:[{...source,timestampMs:times}]});
  const frameEvidence=[],images=[];
  for(const [i,frame] of collected.assets[0].observed.frames.entries()){
   const image=await getApprovedMediaFrame({root,asset:{...source,timestampMs:frame.requestedMs},evidence:collected});
   const id='fixture-image-'+(i+1);
   frameEvidence.push({id,shotId:shots[0].id,requestedMs:frame.requestedMs,observedMs:frame.observedMs,sha256:digest(image.bytes)});
   images.push({id,bytes:image.bytes,mimeType:image.mimeType,approved:image.approved});
  }
  const request=buildFilmObservationRequest({referenceId,sourceSha256,shots,frameEvidence,extended:true});
  const report={kind:'oacaa-film-school-study',referenceId,source:{sha256:sourceSha256,durationMs:map.durationMs},
   measurements:{boundaries:map.boundaries,shots,sampling:{count:map.sampleCount},audio:{status:'unavailable-no-audio-track'}}};
  await cb({root,request,images:bindFilmObservationImages(request,images),report});
 }finally{await rm(root,{recursive:true,force:true});}
}

test('genuine decoded footage, simulated structured reasoning, and a durable one-call budget remain separate from review claims',()=>fixture(async({root,request,report,images})=>{
 const ledger=openLiveBudget(root);
 try{
  const quality=packet(request);
  // Deliberately fabricated labels from a mock. The fixture contains no people.
  quality.observations.performance.push(choice('gesture-led-like'));
  quality.observations.background.push(choice('independent-activity-like'));
  const env={CUTLOOPZ_OACAA_REASONING_ENABLED:'true',OBIN_OACAA_PROVIDER_ORDER:'openai',OPENAI_API_KEY:'offline-fixture',
   OBIN_OACAA_OPENAI_INPUT_USD_PER_MTOK:'.75',OBIN_OACAA_OPENAI_OUTPUT_USD_PER_MTOK:'4.5'};
  let calls=0;
  const reasoner=createLiveCoordinator({ledger,env,fetchImpl:async(url,options)=>{
   calls++;
   assert.equal(url,'https://api.openai.com/v1/responses');
   assert.equal(options.headers.authorization,'Bearer offline-fixture');
   assert.ok(options.signal instanceof AbortSignal);
   const payload=JSON.parse(options.body),encoded=JSON.stringify(payload);
   for(const privateString of [root,report.referenceId,report.source.sha256,request.binding.frames[0].sha256,'fixture-shot','fixture-image'])
    assert.ok(!encoded.includes(privateString),privateString);
   assert.equal(payload.input[0].content.filter(p=>p.type==='input_image').length,2);
   assert.equal(payload.max_output_tokens,1400);
   return Response.json({model:'gpt-5.4-mini',status:'completed',usage:{input_tokens:100,output_tokens:50,total_tokens:150},
    output:[{role:'assistant',type:'message',status:'completed',content:[{type:'output_text',text:JSON.stringify(quality)}]}]});
  }});
  const scope={tenantId:'fixture-tenant',projectId:'fixture-production'};
  const approvalId='fixture-approval',approvedDigest=fingerprint(request.binding),configDigest=reasoner.config.configDigest;
  const ask={scope,approvalId,approvedDigest,callId:'extended-observation',input:request.input,schema:request.schema,images,
   maxOutputTokens:1400,validate:value=>validateFilmObservations(request,value)};
  await assert.rejects(reasoner.call(ask),/approval missing/);
  assert.equal(calls,0);
  ledger.approve(scope,{id:approvalId,digest:approvedDigest,configDigest,limitMicros:50000,maxCalls:1,providers:['openai'],
   allowText:true,imageIds:images.map(x=>x.id),operator:'fixture-operator',expiresAt:Date.now()+60000});
  const result=await reasoner.call(ask);
  assert.equal(result.status,'accepted');
  assert.equal(result.observedCostMicros,300);
  const comparison=combineFilmObservationEvidence({report,observation:result.advice});
  assert.equal(comparison.measured.class,'local-decode-evidence');
  assert.ok(comparison.measured.sampledFrameCount>0);
  assert.equal(comparison.observed.observations.length,2);
  assert.equal(comparison.estimated.status,'unavailable');
  assert.ok(comparison.inferred.hypotheses.every(x=>x.status==='inferred-not-validated'));
  assert.equal(comparison.productionVerified,false);
  assert.equal(comparison.knowledgePromotionAllowed,false);
  assert.equal((await reasoner.call(ask)).status,'duplicate-or-uncertain');
  assert.equal((await reasoner.call({...ask,callId:'second-call'})).status,'approval-budget-exhausted');
  assert.equal(calls,1);
 }finally{ledger.close();}
}));

test('performance labels fail closed without two frames; detached or mismatched results cannot be synthesized',()=>fixture(async({request,report})=>{
 const weak=packet(request);
 weak.observations.performance.push(choice('gesture-led-like',['sample-1']));
 assert.throws(()=>validateFilmObservations(request,weak),/two distinct/);
 const invalid=packet(request);
 invalid.observations.performance.push(choice('natural-dance-confirmed'));
 assert.throws(()=>validateFilmObservations(request,invalid),/unsupported categorical/);
 const abstain=validateFilmObservations(request,packet(request));
 assert.throws(()=>combineFilmObservationEvidence({report,observation:structuredClone(abstain)}),/same approved reference/);
 assert.throws(()=>combineFilmObservationEvidence({report:{...report,referenceId:'unapproved'},observation:abstain}),/same approved reference/);
 const measured=combineFilmObservationEvidence({report,observation:abstain});
 assert.equal(measured.observed.status,'abstained');
 assert.equal(measured.inferred.hypotheses.length,0);
}));

test('score-versus-edit association remains an estimate with an untargeted time-shift comparison',()=>fixture(async({request,report})=>{
 // Synthetic local-summary contract, not actual detection from this fixture.
 const timing={status:'descriptive-comparison-only',cutCount:8,markerCount:16,shiftCount:64,matchedCuts:5,shiftedBaselineMean:.25};
 const boundaries=Array.from({length:8},(_,i)=>({atMs:100+i*200,fromMs:95+i*200,toMs:105+i*200,kind:'hard-cut-candidate',confidence:'supported',used:true}));
 report.measurements={...report.measurements,boundaries,audio:{status:'analyzed-local-track',cutTiming:{beats:timing,downbeats:{...timing,markerCount:2}}}};
 const result=combineFilmObservationEvidence({report,observation:validateFilmObservations(request,packet(request))});
 assert.equal(result.measured.cutCandidates.length,8);
 assert.deepEqual(result.measured.cutCandidates[0],{estimateMs:100,adjacentDecodedPtsMs:[95,105]});
 assert.equal(result.estimated.editCorrelation.length,1);
 assert.equal(result.estimated.editCorrelation[0].status,'descriptive-not-intent');
 assert.equal(result.inferred.hypotheses[0].id,'check-accent-relative-cut-spacing');
 assert.equal(result.knowledgePromotionAllowed,false);
}));
