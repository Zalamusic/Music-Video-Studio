import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,mkdir,rm,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {createWorkerVocalPreflight,protectedVocalWindow} from './customer-worker-vocals.mjs';
import {makeVariableRenderSnapshot} from './customer-variable-production.mjs';
import {createCustomerProduction} from './customer-production.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {prepareLtxAudioWindow} from './cutloopz-ltx-adapter.mjs';
const run=promisify(execFile);
const proof={score:fingerprint('mastered fixture'),references:[fingerprint('approved first frame')],isolatedVocal:fingerprint('isolated fixture')};
function setup(root){
 const preparationId=randomUUID(),id=randomUUID(),userId=randomUUID();
 const durationSeconds=10,format='vertical';
 let at=0;
 const shots=[5,5].map((n,i)=>{
  const s={id:'s-'+i,startMs:at,endMs:at+n*1000,sourceMs:n*1000,trimInMs:0,trimOutMs:0,engine:i?'ltx':'minimax',
   lipSync:i?'isolated-vocal':'none',firstFrameReferenceId:i?'ref-1':null,referenceIds:['ref-1'],continuityFromShotId:null,
   generatorPrompt:'Preserve the artist and original musical shape.',renderKey:fingerprint(['shot',i]),editorial:{type:'cut'}};
  at=s.endMs;return s;
 });
 const approved=makeVariableRenderSnapshot({preparationId,format,durationSeconds,mediaProof:proof,prices:{minimax:.5,ltx:.51},
  executive:{review:{status:'owner-review-required'},contract:{kind:'oacaa-variable-timeline',format,durationMs:at,
   soundtrack:{preserve:true},inserts:[],shots,contractFingerprint:fingerprint(shots)},preview:{plan:{scenes:shots.map(q=>({id:q.id,objective:'Fixture'}))}}}});
 const photoPath=path.join(root,'ref.png'),songPath=path.join(root,'score.wav'),performanceAudioPath=path.join(root,'customer-vocals',preparationId,'vocals.wav');
 return {id,userId,renderBudgetUSD:1.01,ownerAuthorization:{userId,orderId:id,approvalVersion:'real-production-cost-v1',renderBudgetMicros:1010000},
  plan:{photoPath,photoPaths:[photoPath],songPath,performanceAudioPath,durationSeconds,format,productionStyle:'hybrid',oacaaVariable:approved}};
}
const root='/tmp/audio-worker-fixture';
const env={CUTLOOPZ_LTX_VOCAL_STEM_ENABLED:'true',CUTLOOPZ_ISOLATED_STAGING:'true'};
const attest=async(_root,{performanceAudioPath})=>{
 const {isolatedVocal,...before}=proof;
 return performanceAudioPath?proof:before;
};
test('existing order worker recovers an absent exact stem before paid claim; no extra work after cache recovery',async()=>{
 const order=setup(root),events=[];let shaft=false,ready=true;
 const pre=createWorkerVocalPreflight({root,env,attest,
  validateStem:async(_p,o)=>{assert.equal(o.expectedSha256,proof.isolatedVocal);assert.equal(o.requireAligned,true);
   if(!shaft)throw Object.assign(Error('Absent'),{code:'ENOENT'});},
  prepareStem:async x=>{events.push('local-recovery');shaft=true;assert.equal(x.songPath,order.plan.songPath);assert.equal(x.id,order.plan.oacaaVariable.preparationId);
   return {audioPath:order.plan.performanceAudioPath,stemFingerprint:proof.isolatedVocal,sourceFingerprint:proof.score,
    alignment:{status:'zero-offset-verified'}};}});
 const orders={get:()=>order,claim:()=>assert.fail('must use scoped owner'),attach:(id,j)=>{order.jobId=j;events.push('attach');},
  ownerLifecycle:{claim:()=>{events.push('claim');return true;}},nextWork:()=>order,review:()=>assert.fail('unexpected review')};
 const coordinator={async create(p){assert.equal(p.songPath,order.plan.songPath);assert.equal(p.performanceAudioPath,order.plan.performanceAudioPath);events.push('create');return {id:'first'};},
  async read(){return {status:'processing',clips:[]};}};
 const production=createCustomerProduction({orders,coordinator,prepare:o=>o.plan,prepareWorkerVocal:pre,enabled:()=>ready,ownerAuthorized:()=>true});
 const worker=createCustomerWorker({orders,coordinator,enabled:()=>ready,experience:{dispatch:production.start,tick:async()=>{events.push('tick');}}});
 assert.deepEqual(await worker.runOnce(),{state:'dispatched'});
 assert.deepEqual(events,['local-recovery','claim','create','attach']);
 await pre(order);await worker.runOnce();
 assert.deepEqual(events,['local-recovery','claim','create','attach','tick']);
});
test('wrong recovered bytes or unsafe authority never attaches or replaces original score; exact clip clock rejects drift',async()=>{
 const order=setup(root);
 const pre=createWorkerVocalPreflight({root,env,attest,validateStem:async()=>{throw Object.assign(Error('Absent'),{code:'ENOENT'});},
  prepareStem:async()=>({audioPath:order.plan.performanceAudioPath,stemFingerprint:'wrong'})});
 await assert.rejects(pre(order),/not the exact approved stem/);
 await assert.rejects(pre({...order,ownerAuthorization:null}),/requires isolated staging/);
 const s=order.plan.oacaaVariable.shots[1];
 const c={number:2,engine:'ltx',startSeconds:5,durationSeconds:5,variableRenderKey:s.renderKey,intelligence:{singing:true}};
 assert.deepEqual(protectedVocalWindow(order.plan,c),{startMs:5000,endMs:10000,stemSha256:proof.isolatedVocal,scoreSha256:proof.score});
 assert.equal(protectedVocalWindow(order.plan,{number:1,intelligence:{singing:false}}),null);
 assert.throws(()=>protectedVocalWindow(order.plan,{...c,startSeconds:5.01}),/interval/);
});
test('provider audio clip contains the exact requested end-exclusive samples, not score intro or master replacement',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'obin-worker-slice-'));
 try{
  // Three contiguous four-second frequencies make beginning and ending cut
  // mistakes detectable independently of the duration check.
  const input=path.join(dir,'alternate-local-stem.wav'),out=path.join(dir,'provider.wav');
  await run('ffmpeg',['-v','error','-f','lavfi','-i','aevalsrc=0.35*sin(2*PI*if(lt(t\\,4)\\,110\\,if(lt(t\\,8)\\,230\\,470))*t):s=24000:d=12',
   '-c:a','pcm_s16le',input]);
  await prepareLtxAudioWindow({songPath:input,destination:out,startSeconds:5,durationSeconds:2});
  const decode=async p=>(await run('ffmpeg',['-v','error','-i',p,'-map','0:a:0','-f','s16le','pipe:1'],{encoding:'buffer',maxBuffer:800000})).stdout;
  const full=await decode(input),slice=await decode(out);
  assert.equal(slice.length,2*2*24000);
  assert.deepEqual(slice,full.subarray(5*2*24000,7*2*24000));
  assert.notDeepEqual(slice,full.subarray(0,slice.length));
  assert.ok((await readFile(input)).length>slice.length);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test('scoped pilot authorization must still bind lead and starting frame immediately before the local worker validates audio',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'obin-worker-grant-'));
 try{
  const order=setup(dir),{reviewDigest,...body}=order.plan.oacaaVariable,candidateDigest=fingerprint('scoped pilot candidate');
  const snapshot={...body,vocalCandidateDigest:candidateDigest};
  order.plan.oacaaVariable={...snapshot,reviewDigest:fingerprint(snapshot)};
  let validations=0;
  const pre=createWorkerVocalPreflight({root:dir,env,attest,validateStem:async()=>{validations++;},prepareStem:async()=>assert.fail('wrongly regenerated')});
  const grantDir=path.join(dir,'approved-manifests','pilot-vocal',order.userId);await mkdir(grantDir,{recursive:true,mode:0o700});
  const grantFile=path.join(grantDir,snapshot.preparationId+'.json');
  const grant={version:1,ownerId:order.userId,preparationId:snapshot.preparationId,candidateDigest,artistOnlyConfirmed:true,
   startReferenceConfirmed:true,expiresAt:Date.now()+600000};
  await assert.rejects(pre(order),/starting frame approval is absent/);
  await writeFile(grantFile,JSON.stringify({...grant,expiresAt:Date.now()-5}),{mode:0o600});
  await assert.rejects(pre(order),/starting frame approval is absent/);
  await writeFile(grantFile,JSON.stringify({...grant,candidateDigest:fingerprint('unrelated')}),{mode:0o600});
  await assert.rejects(pre(order),/starting frame approval is absent/);
  assert.equal(validations,0);
  await writeFile(grantFile,JSON.stringify(grant),{mode:0o600});
  assert.equal(await pre(order),order.plan.performanceAudioPath);
  assert.equal(validations,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});