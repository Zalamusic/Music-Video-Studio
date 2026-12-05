import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,rm,readFile,chmod,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {collectMediaEvidence} from './intelligence/oacaa/media-evidence.mjs';
import {openLiveBudget} from './intelligence/oacaa/live-budget.mjs';
import {createLiveCoordinator} from './intelligence/oacaa/live-coordinator.mjs';
import {createShotSemanticQa} from './intelligence/oacaa/live-shot-semantic-qa.mjs';

const openaiEnv={CUTLOOPZ_OACAA_REASONING_ENABLED:'true',OBIN_OACAA_PROVIDER_ORDER:'openai',OPENAI_API_KEY:'offline-fixture',
 OBIN_OACAA_OPENAI_INPUT_USD_PER_MTOK:'.75',OBIN_OACAA_OPENAI_OUTPUT_USD_PER_MTOK:'4.5'};
const approvalId='manual-exact-sample-approval';
const hash=x=>createHash('sha256').update(x).digest('hex');
const concern=(reason,samples)=>({outcome:'concern-observed',reason,samples});
const abstain={outcome:'abstain',reason:'unknown',samples:[]};
const noConcern=samples=>({outcome:'no-concern-in-sample',reason:'none',samples});
async function fixture(cb,{solid=false}={}){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'shot-semantic-')));
 const ledger=openLiveBudget(root);
 try{
  const clip=path.join(root,'candidate-private.mp4'),ref=path.join(root,'approved-artist-private.png');
  const ff=(args,to)=>{
   const made=spawnSync('ffmpeg',['-nostdin','-y','-v','error',...args,to],{encoding:'utf8'});
   assert.equal(made.status,0,made.stderr);
  };
  ff(['-f','lavfi','-i',solid?'color=navy:s=96x128:r=24:d=2':'testsrc2=size=96x128:rate=24:duration=2',
   '-c:v','libx264','-threads','1','-pix_fmt','yuv420p'],clip);
  ff(['-f','lavfi','-i','color=blue:s=96x128','-frames:v','1','-threads','1'],ref);
  const fileProof=async p=>{await chmod(p,0o600);return hash(await readFile(p));};
  const asset={id:'bound-video',kind:'video',path:clip,expectedSha256:await fileProof(clip)};
  const reference={id:'ref-1',kind:'reference',path:ref,expectedSha256:await fileProof(ref)};
  const mediaEvidence=await collectMediaEvidence({root,assets:[asset,reference]});
  const shot={id:'shot-1',renderKey:hash('render'),referenceIds:['ref-1'],firstFrameReferenceId:null,trimInMs:500,startMs:0,endMs:1500,
   lipSync:'isolated-vocal',cueDistanceMs:10};
  const contractFingerprint=hash('locked timeline'),scope={tenantId:'tenant-fixture',projectId:'project-fixture'};
  const input={planning:{order:{plan:{photoPath:ref,creativeBrief:'Do not send this private brief'}}},
   assets:[asset],observedShots:[{assetId:asset.id,shotId:shot.id,expectedSha256:asset.expectedSha256}]};
  const prepared={approvalDigest:hash('baseline'),qualificationOnly:true,paidGenerationAllowed:false,mediaEvidence,
   footageReview:{status:'owner-review-required',timelineFingerprint:contractFingerprint},executive:{stagingOnly:true,dispatchAllowed:false,
    checkpoint:{revisionDigest:hash('revision')},contract:{kind:'oacaa-variable-timeline',sendAllowed:false,contractFingerprint,shots:[shot]},
    preview:{plan:{scenes:[{id:shot.id,camera:{size:'MCU',movement:'orbit'},extras:['opaque-extra']}]},
      planningInput:{references:[{id:'ref-1',privateFingerprint:reference.expectedSha256}]}}}};
  const authorize=({scope:s,prepared:p,input:i})=>s.tenantId===scope.tenantId&&s.projectId===scope.projectId&&p===prepared&&i===input;
  const request={scope,prepared,input,shotId:shot.id,mode:'reference-pair'};
  const makeReasoner=fetchImpl=>createLiveCoordinator({ledger,env:openaiEnv,fetchImpl});
  const approve=(packet,coordinator,ids=packet.imageIds)=>ledger.approve(scope,{id:approvalId,digest:packet.approvedDigest,
   configDigest:coordinator.config.configDigest,limitMicros:50000,maxCalls:1,providers:['openai'],allowText:true,
   imageIds:ids,operator:'fixture-owner',expiresAt:Date.now()+60000});
  await cb({root,clip,ref,asset,reference,ledger,request,makeReasoner,authorize,approve});
 }finally{ledger.close();await rm(root,{recursive:true,force:true});}
}
const wireAnswer=checks=>Response.json({model:'gpt-5.4-mini',status:'completed',usage:{input_tokens:100,output_tokens:50,total_tokens:150},
 output:[{role:'assistant',type:'message',status:'completed',content:[{type:'output_text',text:JSON.stringify({checks})}]}]});

test('reference pair performs exact safeguarded mock review, never passes footage',()=>fixture(async({root,asset,reference,request,makeReasoner,ledger,authorize,approve})=>{
 let sent=0;
 const coordinator=makeReasoner(async(_url,options)=>{
  sent++;const wire=JSON.parse(options.body),outbound=JSON.stringify(wire);
  for(const x of [root,asset.expectedSha256,reference.expectedSha256,request.scope.tenantId,request.scope.projectId,'candidate-private','Do not send'])
   assert.ok(!outbound.includes(x),x);
  assert.equal(wire.input[0].content.filter(x=>x.type==='input_image').length,2);
  const both=['approved-appearance','candidate-frame'];
  return wireAnswer({character:concern('possible-face-artifact',both),wardrobe:noConcern(both),camera:abstain});
 });
 const qa=createShotSemanticQa({root,coordinator,ledger,authorize});
 const packet=await qa.prepare(request);
 assert.deepEqual(packet.checks,['character','wardrobe','camera']);
 assert.equal(packet.rawImagesInResult,false);
 await assert.rejects(qa.prepare({...request,scope:{...request.scope,tenantId:'other-tenant'}}),/scope is not authorized/);
 const run={...request,approvalId,approvedDigest:packet.approvedDigest};
 await assert.rejects(qa.review(run),/approval missing/);
 assert.equal(sent,0);
 approve(packet,coordinator);
 const result=await qa.review(run);
 assert.equal(result.status,'held-for-targeted-review');
 assert.equal(result.acceptedFootage,false);
 assert.equal(result.correctionAuthorized,false);
 assert.equal(result.independentQualityVerified,false);
 assert.equal(result.musicalSynchronizationVerified,false);
 assert.deepEqual(result.checks.find(x=>x.dimension==='character').guidance,'compare-approved-appearance-and-add-angle-reference');
 assert.equal(result.checks.find(x=>x.dimension==='wardrobe').status,'no-concern-in-sample');
 assert.equal(result.checks.find(x=>x.dimension==='lip-sync').status,'unknown');
 assert.equal((await qa.review(run)).providerStatus,'duplicate-or-uncertain');
 assert.equal(sent,1);
}));

test('temporal pair rejects reversed evidence roles and cannot qualify music or actual motion',()=>fixture(async({root,request,makeReasoner,ledger,authorize,approve})=>{
 const temporal={...request,mode:'temporal-pair'};
 let sent=0;
 const coordinator=makeReasoner(async()=>{
  sent++;
  return wireAnswer({camera:noConcern(['candidate-earlier','candidate-later']),
   motion:concern('possible-action-discontinuity',['candidate-later','candidate-earlier']),background:abstain});
 });
 const qa=createShotSemanticQa({root,coordinator,ledger,authorize});
 const packet=await qa.prepare(temporal);
 assert.deepEqual(packet.checks,['camera','motion','background']);
 approve(packet,coordinator);
 const result=await qa.review({...temporal,approvalId,approvedDigest:packet.approvedDigest});
 assert.equal(sent,1);
 assert.equal(result.providerStatus,'all-settled-responses-failed-validation');
 assert.ok(result.checks.every(x=>x.status==='unknown'));
 assert.equal(result.localEvidence.distinctTemporalSamples,true);
 assert.equal(result.localEvidence.singingPlanned,true);
 assert.equal(result.paidGenerationAllowed,false);
}));

test('identical temporal samples are held locally without a provider request',()=>fixture(async({root,request,makeReasoner,ledger,authorize,approve})=>{
 const temporal={...request,mode:'temporal-pair'};
 const coordinator=makeReasoner(async()=>assert.fail('static temporal pair uploaded'));
 const qa=createShotSemanticQa({root,coordinator,ledger,authorize});
 const packet=await qa.prepare(temporal);
 assert.equal(packet.status,'held-insufficient-distinct-coverage');
 assert.deepEqual(packet.checks,[]);
 approve(packet,coordinator);
 const result=await qa.review({...temporal,approvalId,approvedDigest:packet.approvedDigest});
 assert.equal(result.providerStatus,'not-called-insufficient-distinct-coverage');
 assert.equal(result.acceptedFootage,false);
 assert.ok(result.checks.every(x=>x.status==='unknown'));
},{solid:true}));

test('changed bytes or a missing exact image grant never use the network',()=>fixture(async({root,ref,request,makeReasoner,ledger,authorize,approve})=>{
 const coordinator=makeReasoner(async()=>assert.fail('changed or unapproved media uploaded'));
 const qa=createShotSemanticQa({root,coordinator,ledger,authorize});
 const packet=await qa.prepare(request);
 approve(packet,coordinator,[packet.imageIds[0]]);
 const run={...request,approvalId,approvedDigest:packet.approvedDigest};
 await assert.rejects(qa.review(run),/sample disclosure is missing/);
 await writeFile(ref,Buffer.concat([await readFile(ref),Buffer.from([1])]));
 await assert.rejects(qa.review(run),/fingerprint|checksum|match|probe\/decode/);
}));

test('uniform no-concern observations still cannot qualify, correct or deliver a shot',()=>fixture(async({root,request,makeReasoner,ledger,authorize,approve})=>{
 const temporal={...request,mode:'temporal-pair'};
 const saw=['candidate-earlier','candidate-later'];
 const coordinator=makeReasoner(async()=>wireAnswer({
  camera:noConcern(saw),motion:noConcern(saw),background:noConcern(saw),
 }));
 const qa=createShotSemanticQa({root,coordinator,ledger,authorize});
 const packet=await qa.prepare(temporal);
 approve(packet,coordinator);
 const result=await qa.review({...temporal,approvalId,approvedDigest:packet.approvedDigest});
 assert.equal(result.providerStatus,'accepted');
 assert.equal(result.status,'held-for-independent-quality-review');
 assert.equal(result.checks.filter(x=>x.status==='no-concern-in-sample').length,3);
 assert.equal(result.correctionAuthorized,false);
 assert.equal(result.deliveryAllowed,false);
 assert.equal(result.knowledgePromotionAllowed,false);
 assert.equal(result.acceptedFootage,false);
}));
