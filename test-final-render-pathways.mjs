import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {makeVariableRenderSnapshot,requireVariableRenderSnapshot,createVariableCorrectionAuthority} from './customer-variable-production.mjs';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
const proof={score:fingerprint('score'),references:[fingerprint('approved starting frame')]};
function plan(durations,prices,{alternatives=false}={}){
 let at=0;
 const shots=durations.map((n,i)=>{
  const q={id:'s-'+i,startMs:at,endMs:at+n*1000,sourceMs:n*1000,trimInMs:0,trimOutMs:0,
   engine:'minimax',lipSync:'none',firstFrameReferenceId:alternatives?'ref-1':null,referenceIds:['ref-1'],
   continuityFromShotId:null,generatorPrompt:'Preserve the approved artist, reference and edit.',renderKey:fingerprint(['shot',i]),editorial:{type:'cut'}};
  at=q.endMs;return q;
 });
 return makeVariableRenderSnapshot({preparationId:randomUUID(),format:'landscape',durationSeconds:at/1000,prices,mediaProof:proof,
  executive:{review:{status:'owner-review-required'},contract:{kind:'oacaa-variable-timeline',format:'landscape',durationMs:at,
   soundtrack:{preserve:true},inserts:[],shots,contractFingerprint:fingerprint(shots)},
   preview:{plan:{scenes:shots.map(s=>({id:s.id,objective:'bounded coverage'}))},
    planningInput:{scenes:shots.map(s=>({id:s.id,visualRouteChoices:alternatives?[{engine:'minimax'},{engine:'kling'}]:[]}))}}}});
}
async function fixture(fn){
 const root=await mkdtemp(path.join(os.tmpdir(),'obin-final-pathways-'));
 try{
  const ref=path.join(root,'artist.png'),song=path.join(root,'song.wav');
  await writeFile(ref,'receipt-only fixture');
  await writeFile(song,'receipt-only fixture');
  await fn({root,ref,song});
 }finally{await rm(root,{recursive:true,force:true});}
}
test('a 360-second mixed-duration staged provider job resumes from receipts and obeys exact budget and bounded concurrency',()=>fixture(async({root,ref,song})=>{
 const rates={minimax:.50};const durations=Array.from({length:48},(_,i)=>i%2===0?5:10);
 const p=plan(durations,rates), seen=[];
 assert.equal(p.estimatedMicros,36e6);assert.equal(p.shots.at(-1).endMs,360000);
 const conf={baseDir:path.join(root,'jobs'),sceneWindow:2,pricingVerified:true,enginePrices:rates,
  authorizeVariable:async()=>({allow:true,correctionReserveMicros:0}),attestVariable:async()=>proof,
  adapter:{async submit(q){seen.push([q.startSeconds,q.durationSeconds]);return {id:'minimax:max:long-'+seen.length,status:'queued'};},async status(){return {status:'ready'};}}};
 const api=createPilotOrchestrator(conf);
 const spec={oacaaVariable:p,variableOrder:{id:randomUUID(),userId:randomUUID()},approved:true,
  format:'landscape',photoPath:ref,photoPaths:[ref],songPath:song,durationSeconds:360,maximumEstimatedUSD:36};
 await assert.rejects(api.create({...spec,maximumEstimatedUSD:35.99}),/cap|quote/);
 const job=await api.create(spec);
 for(let i=0;i<13;i++)await api.advance(job.id);
 const part=await api.read(job.id);assert.ok(part.clips.some(x=>x.pilotId));
 const resumed=createPilotOrchestrator(conf);
 for(let i=0;i<120;i++){
  const step=await resumed.advance(job.id);
  assert.ok(step.clips.filter(c=>['submitted','processing'].includes(c.status)).length<=2);
  if(step.status==='ready')break;
 }
 const final=await resumed.read(job.id);
 assert.equal(final.status,'ready');assert.equal(seen.length,48);assert.equal(new Set(seen.map(x=>x[0])).size,48);
 assert.deepEqual(seen.map(x=>x[1]),durations);assert.equal(final.clips.at(-1).startSeconds+final.clips.at(-1).durationSeconds,360);
}));
test('only a settled, exact, pre-priced narrative shot may switch to a reviewed compatible generator',()=>fixture(async({root,ref,song})=>{
 const rates={minimax:.5,kling:.7};
 const p=plan([5,5],rates,{alternatives:true});const seen=[];
 assert.equal(p.shots[0].fallback.engine,'kling');
 assert.throws(()=>requireVariableRenderSnapshot(p,{prices:{...rates,kling:.8}}),/fallback/);
 const grantPath=path.join(root,'approved-variable-production');await mkdir(grantPath,{mode:0o700});
 const conf={baseDir:path.join(root,'jobs'),pricingVerified:true,enginePrices:rates,
  authorizeVariable:async()=>({allow:true,correctionReserveMicros:700000}),
  authorizeVariableCorrection:createVariableCorrectionAuthority({root}),attestVariable:async()=>proof,
  adapter:{async submit(q){seen.push(q);return {id:(q.engine==='minimax'?'minimax:max:':'kling:')+'sim-'+seen.length,status:'queued'};},async status(){return {status:'ready'};}}};
 const api=createPilotOrchestrator(conf), order={id:randomUUID(),userId:randomUUID()};
 const job=await api.create({oacaaVariable:p,variableOrder:order,approved:true,format:'landscape',photoPath:ref,photoPaths:[ref],songPath:song,durationSeconds:10,maximumEstimatedUSD:1.7});
 for(let i=0;i<4;i++)await api.advance(job.id);
 const before=await api.read(job.id),prior=before.clips[0],req={scene:1,pilotId:prior.pilotId,issues:['camera']};
 const packet={version:1,orderId:order.id,jobId:job.id,reviewDigest:p.reviewDigest,priorReceipt:prior.pilotId,renderKey:prior.variableRenderKey,
  shotNumber:1,issue:'camera',priorBillingSettled:true,providerSettlementDigest:fingerprint('test-only settled outcome'),
  exactRetryApproved:true,expiresAt:Date.now()+300000};
 const f=path.join(grantPath,p.preparationId+'.correction.json');
 await writeFile(f,JSON.stringify({...packet,targetEngine:'ltx'}),{mode:0o600});
 await assert.rejects(api.retryRejected(job.id,req),e=>e.code==='OBIN_VARIABLE_QA_WAITING');assert.equal(seen.length,2);
 await writeFile(f,JSON.stringify({...packet,targetEngine:'kling'}),{mode:0o600});
 await api.retryRejected(job.id,req);
 const runner=createPilotOrchestrator(conf);
 await runner.advance(job.id);await runner.advance(job.id);
 const after=await runner.read(job.id);assert.equal(after.status,'ready');
 assert.equal(after.clips[0].pilotId,'kling:sim-3');assert.deepEqual(after.clips[1],before.clips[1]);
 assert.equal(seen[2].sceneFramePath,ref);assert.equal(seen[2].startSeconds,0);assert.equal(seen[2].durationSeconds,5);
 assert.equal(after.clips[0].retryHistory[0].pilotId,'minimax:max:sim-1');assert.equal(after.maximumEstimatedUSD,1.7);
}));
