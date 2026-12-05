import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,realpath,rm,copyFile,readFile,writeFile,chmod,readdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createVariableQuality,variableQualityDimensions} from './customer-variable-qa.mjs';
import {variableRenderer} from './customer-variable-production.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {openLiveBudget} from './intelligence/oacaa/live-budget.mjs';
import {createLiveCoordinator} from './intelligence/oacaa/live-coordinator.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const bases={
 identity:'approved-appearance-over-retained-clip',wardrobe:'approved-wardrobe-over-retained-clip',
 environment:'approved-setting-over-retained-clip',camera:'approved-camera-over-retained-clip',
 'human-motion':'human-motion-over-retained-clip','background-purpose':'purpose-and-timing-over-retained-clip',
 'physical-interaction':'interaction-and-contact-over-retained-clip',
};
const expectHold=e=>e.code==='OBIN_VARIABLE_QA_WAITING';
async function fixture(fn){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'variable-candidate-quality-'))),ledger=openLiveBudget(root);
 let downloads=0;
 try{
  const ref=path.join(root,'private-photo.png'),video=path.join(root,'source.mp4'),file=path.join(root,'working.mp4'),userId=randomUUID();
  function ff(args){
   const r=spawnSync('ffmpeg',['-nostdin','-y','-v','error',...args],{encoding:'utf8'});
   assert.equal(r.status,0,r.stderr);
  }
  ff(['-f','lavfi','-i','testsrc2=size=128x96:rate=24:duration=5','-c:v','libx264','-pix_fmt','yuv420p','-threads','1',video]);
  ff(['-f','lavfi','-i','color=blue:s=128x96','-frames:v','1','-threads','1',ref]);
  await chmod(ref,0o600);await chmod(video,0o600);
  const shots=[0,1].map(i=>({id:'shot-'+(i+1),startMs:i*5000,endMs:(i+1)*5000,sourceMs:5000,engine:'minimax',
   refIndices:[0],frame:null,singing:false,renderKey:sha('render-'+i),prompt:'Do not disclose private brief',
   purpose:'private-purpose',phase:'intro',entry:'cut',exit:'cut',nominalCostMicros:500000}));
  const snap={kind:variableRenderer,preparationId:randomUUID(),timelineFingerprint:sha('timeline'),mediaProof:{score:sha('original-score'),
   references:[sha(await readFile(ref))]},durationSeconds:10,format:'landscape',shots,estimatedMicros:1000000};
  snap.reviewDigest=fingerprint(snap);
  const clips=shots.map((s,i)=>({number:i+1,pilotId:'minimax:max:fixture-'+i,status:'ready',engine:s.engine,variableRenderKey:s.renderKey,
   startSeconds:i*5,durationSeconds:5,intelligence:{singing:false,cinematography:{size:'MCU',movement:'orbit'},blocking:{extras:['purposeful-extra']}}}));
  const job={id:randomUUID(),format:'landscape',variableOrder:{id:randomUUID(),userId},oacaaVariable:snap,photoPaths:[ref],clips};
  const adapter={async download(_id,dest){downloads++;await copyFile(video,dest);}};
  const mockEnv={CUTLOOPZ_OACAA_REASONING_ENABLED:'true',OBIN_OACAA_PROVIDER_ORDER:'openai',OPENAI_API_KEY:'offline-fixture',
   OBIN_OACAA_OPENAI_INPUT_USD_PER_MTOK:'.75',OBIN_OACAA_OPENAI_OUTPUT_USD_PER_MTOK:'4.5'};
  const scope={tenantId:userId,projectId:job.id};
  await fn({root,ledger,ref,video,file,job,clip:clips[0],adapter,mockEnv,scope,downloads:()=>downloads});
 }finally{ledger.close();await rm(root,{recursive:true,force:true});}
}
const approval=(offer,extra={})=>({...offer,independentFullFootageReview:true,reviewer:'fixture-only',expiresAt:Date.now()+300000,
 checks:Object.fromEntries(offer.required.map(k=>[k,'pass'])),...extra});

test('receipt-bound CPU footage cannot be approved by decode alone and an edited copy is held',()=>fixture(async ({root,file,job,clip,adapter,downloads})=>{
 const qa=createVariableQuality({root,adapter}),run=qa.prepare(job);
 await run.download(clip.pilotId,file);
 await assert.rejects(run.reviewQuality({file,clip}),expectHold);
 const folder=await qa.shotFolder(job,clip),ticket=JSON.parse(await readFile(path.join(folder,'quality-request.json'),'utf8'));
 assert.deepEqual(ticket.required,variableQualityDimensions);
 const grant=path.join(folder,'quality-approval.json');
 await writeFile(grant,JSON.stringify(approval(ticket)),{mode:0o600});
 assert.equal((await run.reviewQuality({file,clip})).verdict,'pass');
 await writeFile(file,Buffer.concat([await readFile(file),Buffer.from([0])]));
 await assert.rejects(run.reviewQuality({file,clip}),expectHold);
 await assert.rejects(run.reviewQuality({file,clip:{...clip,number:2}}),/changed/);
 assert.equal(downloads(),1);
}));

test('two mock independently qualified full-coverage host inspectors unlock shot only, without manual receipt',()=>fixture(async({root,file,job,clip,adapter,downloads})=>{
 const inspectors=['stack-one','stack-two'].map(id=>({
  id,lineage:id,mode:'calibrated-full-coverage',dimensions:Object.keys(bases),
  qualification:{status:'operationally-validated',suiteDigest:sha('simulated-suite-'+id),expiresAt:Date.now()+60000},
  async inspect({requestDigest,assetDigest,required,scope}){
   assert.equal(scope.renderKey,clip.variableRenderKey);
   return {requestDigest,assetDigest,rows:required.map(d=>({dimension:d,status:'pass',basis:bases[d],
    coverage:'exact-retained-clip',evidenceDigest:sha(assetDigest+'-'+id+'-'+d),absence:null}))};
  },
 }));
 const qa=createVariableQuality({root,adapter,inspectors}),run=qa.prepare(job);
 await run.download(clip.pilotId,file);
 const passing=await run.reviewQuality({file,clip});
 assert.equal(passing.verdict,'pass');
 assert.equal(passing.scope,'shot-only-final-mux-still-required');
 const contents=await readdir(await qa.shotFolder(job,clip));
 assert.ok(contents.includes('machine-'+passing.consensusReceiptDigest+'.json'));
 assert.ok(!contents.includes('quality-approval.json'));
 const restarted=createVariableQuality({root,adapter}); // old audit receipt confers no authority
 await assert.rejects(restarted.prepare(job).reviewQuality({file,clip}),expectHold);
 assert.equal(downloads(),1);
}));

test('named private sample approval runs through the existing ledger; a concern only holds this candidate',()=>fixture(async({root,file,job,clip,adapter,ledger,scope,mockEnv})=>{
 let sent=0,authority=false;
 const coordinator=createLiveCoordinator({ledger,env:mockEnv,fetchImpl:async(_url,opts)=>{
  sent++;const wire=JSON.parse(opts.body);
  assert.equal(wire.input[0].content.filter(x=>x.type==='input_image').length,2);
  for(const never of [root,scope.tenantId,job.oacaaVariable.reviewDigest,'private-photo','Do not disclose private brief'])
   assert.ok(!JSON.stringify(wire).includes(never));
  const unknown={outcome:'abstain',reason:'unknown',samples:[]};
  const checks={character:{outcome:'concern-observed',reason:'possible-face-artifact',samples:['approved-appearance','candidate-frame']},
   wardrobe:unknown,camera:unknown};
  return Response.json({model:'gpt-5.4-mini',status:'completed',usage:{input_tokens:100,output_tokens:50,total_tokens:150},
   output:[{role:'assistant',type:'message',status:'completed',content:[{type:'output_text',text:JSON.stringify({checks})}]}]});
 }});
 const qa=createVariableQuality({root,adapter,semanticReview:{coordinator,ledger,authorize:q=>authority&&q.scope.tenantId===scope.tenantId}}),port=qa.prepare(job);
 await port.download(clip.pilotId,file);
 await assert.rejects(port.reviewQuality({file,clip}),expectHold);assert.equal(sent,0);
 const args={clip,mode:'reference-pair'};
 await assert.rejects(port.prepareSampledReview(args),/scope is not authorized/);assert.equal(sent,0);
 authority=true;
 const prep=await port.prepareSampledReview(args),approvalId='fixture-sample-grant';
 const active={...args,approvalId,approvedDigest:prep.approvedDigest};
 await assert.rejects(port.reviewSamples(active),/approval missing/);assert.equal(sent,0);
 ledger.approve(scope,{id:approvalId,digest:prep.approvedDigest,configDigest:coordinator.config.configDigest,limitMicros:50000,maxCalls:1,
   providers:['openai'],allowText:true,imageIds:prep.imageIds,operator:'fixture-owner',expiresAt:Date.now()+60000});
 const result=await port.reviewSamples(active);
 assert.equal(sent,1);assert.equal(result.providerStatus,'accepted');
 assert.equal(result.acceptedFootage,false);
 assert.match(result.sampledConcernDigest,/^[a-f0-9]{64}$/);
 assert.equal((await port.reviewSamples(active)).providerStatus,'duplicate-or-uncertain');assert.equal(sent,1);
 const folder=await qa.shotFolder(job,clip),ticket=JSON.parse(await readFile(path.join(folder,'quality-request.json'),'utf8'));
 const grant=path.join(folder,'quality-approval.json');
 await writeFile(grant,JSON.stringify(approval(ticket)),{mode:0o600});
 await assert.rejects(port.reviewQuality({file,clip}),expectHold);
 await writeFile(grant,JSON.stringify(approval(ticket,{sampledConcernDigest:result.sampledConcernDigest})),{mode:0o600});
 assert.equal((await port.reviewQuality({file,clip})).verdict,'pass');
 assert.equal(sent,1);
}));
