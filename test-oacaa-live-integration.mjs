import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createLiveCoordinator} from './intelligence/oacaa/live-coordinator.mjs';
import {openLiveBudget} from './intelligence/oacaa/live-budget.mjs';
import {createLiveWorkflow} from './intelligence/oacaa/live-workflow.mjs';
import {openFutureRenderPort} from './intelligence/oacaa/live-render-port.mjs';
import {editPreparedFootage,projectProviderQualification} from './intelligence/oacaa/live-delivery.mjs';

const scope={tenantId:'local-tenant',projectId:'qualification-demo'}, digest='a'.repeat(64);
const supported={type:'object',properties:{value:{type:'string'}},required:['value'],additionalProperties:false};
const env={
 CUTLOOPZ_OACAA_REASONING_ENABLED:'true',GEMINI_API_KEY:'fixture-only-key',ANTHROPIC_API_KEY:'fixture-only-key',OPENAI_API_KEY:'fixture-only-key',
 ...Object.fromEntries(['GEMINI','ANTHROPIC','OPENAI'].flatMap(x=>[[`OBIN_OACAA_${x}_INPUT_USD_PER_MTOK`,'.10'],[`OBIN_OACAA_${x}_OUTPUT_USD_PER_MTOK`,'.30']]))
};
const make=(opts,out)=>{
 const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...opts,out],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
};
async function work(cb){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'oacaa-qual-')));
 try{await cb(root);}finally{await rm(root,{recursive:true,force:true});}
}
function approval(ledger,c,d=digest,o={}){
 return ledger.approve(scope,{id:'scope-one',digest:d,configDigest:c.config.configDigest,operator:'fixture-owner',limitMicros:100000,maxCalls:16,
  providers:['gemini','anthropic','openai'],allowText:true,imageIds:[],expiresAt:Date.now()+60000,...o});
}
const as=(options={})=>({scope,approvalId:'scope-one',approvedDigest:digest,callId:'executive-directions',input:{story:'fixture'},schema:supported,maxOutputTokens:120,...options});
const ok=(value,provider='fixture')=>({value,usage:{inputTokens:100,outputTokens:20,totalTokens:120},provider});
async function fixture(root){
 const song=path.join(root,'score.wav'),image=path.join(root,'ref.png');
 make(['-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=13'],song);
 make(['-f','lavfi','-i','color=c=navy:s=96x128','-frames:v','1','-threads','1'],image);
 const planning={order:{id:'fixture-qual',renderBudgetUSD:8,plan:{songPath:song,photoPath:image,durationSeconds:13,format:'vertical',
  genre:'R&B',productionStyle:'story',creativeDirection:'A contained nightclub story. Keep this performer, location and the original artwork. Use the original soundtrack.'}}};
 const exec=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.50},maximumUSD:40},
  fetchImpl:()=>{assert.fail('unapproved provider call');}}).previewOacaa;
 return {planning,exec};
}
test('real coordinator controls contender fallback, reserves cost and refuses unapproved model disclosures',()=>work(async root=>{
 const ledger=openLiveBudget(root),calls=[];
 try{
  const c=createLiveCoordinator({env,ledger,adapters:{gemini:{run:async x=>{calls.push(x.model);return ok({value:'wrong'});}},
   anthropic:{run:async x=>{calls.push(x.model);return ok({value:'approved'});}}}});
  approval(ledger,c);
  const answer=await c.call(as({validate:v=>{if(v.value!=='approved')throw Error('fixture business rule');return v;}}));
  assert.equal(answer.provider,'anthropic');
  assert.equal(answer.status,'accepted');
  assert.deepEqual(calls,['gemini-3.5-flash-lite','claude-haiku-5-5']);
  assert.equal(ledger.summary(scope,'scope-one').filter(r=>r.state==='observed').length,2);
  assert.equal((await c.call(as())).status,'duplicate-or-uncertain');
  await assert.rejects(c.call(as({images:[{id:'private-frame'}]})),/not approved/);
  assert.equal(calls.length,2);
 }finally{ledger.close();}
}));
test('a timed-out post holds spent capacity on restart, without trying the fallback or sending again',()=>work(async root=>{
 let ledger=openLiveBudget(root);let seen=0;
 const adapters={gemini:{run:async()=>{seen++;throw Error('ambiguous network');}},anthropic:{run:async()=>assert.fail('fallback after unknown')}};
 try{
  let c=createLiveCoordinator({env,ledger,adapters});approval(ledger,c);
  assert.equal((await c.call(as())).status,'provider-outcome-held');
  assert.equal(ledger.summary(scope,'scope-one')[0].state,'uncertain');
  ledger.close();ledger=openLiveBudget(root);c=createLiveCoordinator({env,ledger,adapters});
  assert.equal((await c.call(as())).status,'duplicate-or-uncertain');assert.equal(seen,1);
  const changed=createLiveCoordinator({env:{...env,OBIN_OACAA_GEMINI_OUTPUT_USD_PER_MTOK:'10'},ledger,adapters});
  await assert.rejects(changed.call(as()),/changed after approval/);
 }finally{ledger.close();}
}));
test('pre-disclosure budget, expiry, tenant and non-configured provider reject without network',()=>work(async root=>{
 const ledger=openLiveBudget(root);
 try{
  const c=createLiveCoordinator({env,ledger,adapters:{gemini:{run:async()=>assert.fail('tiny budget')}}});
  approval(ledger,c,digest,{limitMicros:1,providers:['gemini']});
  assert.equal((await c.call(as())).status,'approval-budget-exhausted');
  await assert.rejects(c.call(as({scope:{...scope,tenantId:'other'}})),/missing/);
  assert.throws(()=>approval(ledger,c,digest,{expiresAt:Date.now()-1}),/Invalid/);
  const off=createLiveCoordinator({env:{},ledger,fetchImpl:()=>assert.fail('disabled')});
  await assert.rejects(off.call(as()),/not armed/);
  assert.equal(ledger.summary(scope,'scope-one').length,0);
 }finally{ledger.close();}
}));
test('real CPU assets → private briefing → exact approval → mocked official-shaped reasoning → scoped expert advice → qualification package',()=>work(async root=>{
 const {planning,exec}=await fixture(root),ledger=openLiveBudget(root);
 try{
  const posted=[];
  const fetchImpl=async(url,request)=>{
   assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
   assert.equal(request.redirect,'error');
   const wire=JSON.parse(request.body),params=JSON.parse(wire.contents[0].parts[0].text);
   assert.ok(!request.body.includes(root));
   posted.push({params,parts:wire.contents[0].parts.length});
   const value=params.unlocked?{scenes:[{shotId:params.unlocked[0].shotId,objective:'Establish the approved existing nightclub from the entrance.',
    action:'Follow the same approved performer as she reaches the first mark.',expression:'Quiet confidence, not directed at camera.',
    executionNotes:'Keep the original wardrobe and timing.'}]}:{specialist:params.specialist,status:'abstain',advice:[]};
   return Response.json({modelVersion:'gemini-3.5-flash-lite',candidates:[{finishReason:'STOP',content:{role:'model',parts:[{text:JSON.stringify(value)}]}}],
     usageMetadata:{promptTokenCount:100,candidatesTokenCount:20,totalTokenCount:120}});
  };
  const c=createLiveCoordinator({env,ledger,fetchImpl});
  const topics=[];
  const flow=createLiveWorkflow({root,previewExecutive:exec,coordinator:c,ledger,research:async x=>{topics.push(x);return {status:'review-only',candidates:[]};}});
  const input={planning};
  const pre=await flow.prepare(input);
  assert.equal(pre.executive.contract.durationMs,13000);
  assert.equal(pre.mediaEvidence.assets.length,2);
  await assert.rejects(flow.run(input,{scope,approvalId:'scope-one',approvedDigest:pre.approvalDigest}),/missing/);
  approval(ledger,c,pre.approvalDigest,{limitMicros:250000,allowResearch:true,providers:['gemini'],imageIds:['ref-1']});
  const res=await flow.run(input,{scope,approvalId:'scope-one',approvedDigest:pre.approvalDigest});
  assert.equal(res.executiveStatus,'accepted');
  assert.equal(res.executive.preview.plan.scenes[0].objective,'Establish the approved existing nightclub from the entrance.');
  assert.equal(posted[0].parts,2);assert.ok(posted.slice(1).every(p=>p.parts===1&&p.params.evidence));
  assert.ok(res.specialists.some(s=>s.status==='accepted'));
  assert.ok(topics.length>0&&topics.length<=2);
  assert.equal(res.paidGenerationAllowed,false);
  assert.equal(res.footageReview.coverage.identityMeasured,false);
  const now=Date.now();
  const q=projectProviderQualification(pre,{currency:'USD',quoteId:'fixture-quote',verifiedAt:now-1000,expiresAt:now+5000,fiveSecondMinor:{minimax:50},fixedFeeMinor:0},
   {...scope,revisionId:'revision-fixture'});
  assert.equal(q.job.shots.length,pre.executive.contract.shots.length);
  assert.equal(q.job.sendAllowed,false);assert.equal(q.job.quote.providerCapVerified,false);
 }finally{ledger.close();}
}));
test('complete local CutLoopz handoff assembles a private Cinema-compatible MP4 from already owned fixtures',()=>work(async root=>{
 const {planning,exec}=await fixture(root),flow=createLiveWorkflow({root,previewExecutive:exec});
 const outline=await flow.prepare({planning});
 const assets=[],observedShots=[];
 for(const shot of outline.executive.contract.shots){
  const name=shot.id+'.mp4',clip=path.join(root,name);
  make(['-f','lavfi','-i','color=c=blue:s=96x128:r=24:d='+String(shot.sourceMs/1000),'-c:v','libx264','-pix_fmt','yuv420p'],clip);
  const expectedSha256=createHash('sha256').update(await readFile(clip)).digest('hex');
  assets.push({id:shot.id,kind:'video',path:clip,expectedDurationMs:shot.sourceMs,expectedSha256});
  observedShots.push({shotId:shot.id,assetId:shot.id,expectedSha256});
 }
 const input={planning,assets,observedShots},p=await flow.prepare(input);
 assert.equal(p.footageReview.coverage.structurallyCheckedShots,assets.length,JSON.stringify(p.footageReview.issues));
 const r=await editPreparedFootage({root,prepared:p,input,output:'qualified-review.mp4'});
 assert.equal(r.durationMs,13000);assert.equal(r.published,false);assert.equal(r.paidGenerationAllowed,false);assert.equal(r.fps,24);
 assert.ok((await readFile(path.join(root,'qualified-review.mp4'))).length>500);
 await assert.rejects(editPreparedFootage({root,prepared:p,input,output:'qualified-review.mp4'}),/already exists/);
}));

test('future paid port is not self-arming, reuses the managed adapter only behind exact trusted authority, never repeats uncertain work',()=>work(async root=>{
 const {planning,exec}=await fixture(root),flow=createLiveWorkflow({root,previewExecutive:exec});
 const pre=await flow.prepare({planning}),now=Date.now();
 const {job}=projectProviderQualification(pre,{currency:'USD',quoteId:'fixture-quote',verifiedAt:now-1000,expiresAt:now+90000,
  fiveSecondMinor:{minimax:50},fixedFeeMinor:0},{...scope,revisionId:'fixture-rev'});
 const first=job.shots[0],asset=pre.mediaEvidence.assets.find(a=>a.id==='ref-1');
 assert.throws(()=>openFutureRenderPort({root}),/not installed/);
 let attempts=0;
 const future=openFutureRenderPort({root,authorize:async (handle,c)=>handle==='local-owned-test-approval'?{
  authorized:true,mode:'paid-qualified',planDigest:c.planDigest,contractDigest:c.contractDigest,shotId:c.shotId,
  renderKey:c.renderKey,approvalId:'fixture-paid-test',expiresAt:Date.now()+10000,providerCapEnforceable:true,retryLimit:0,
  assetDisclosureApproved:true,totalCeilingMinor:job.quote.ceilingMinor,variableRendererQualified:true}:null,
  hybrid:{submit:async p=>{attempts++;assert.equal(p.engine,'minimax');assert.equal(p.photoPaths[0],planning.order.plan.photoPath);throw Error('fixture response lost');}}});
 try{
  const req={job,timeline:pre.executive.contract,shotId:first.shotId,planDigest:job.revisionDigest,
   approvedAssets:{'ref-1':{path:planning.order.plan.photoPath,kind:'reference',expectedSha256:asset.sha256}}};
  await assert.rejects(future.submitApprovedShot(req),/Missing explicit/);assert.equal(attempts,0);
  const accepted=await future.submitApprovedShot({...req,approvalHandle:'local-owned-test-approval'});
  assert.equal(accepted.status,'held-for-reconciliation');
  const resumed=await future.submitApprovedShot({...req,approvalHandle:'local-owned-test-approval'});
  assert.equal(resumed.duplicatePrevented,true);assert.equal(attempts,1);
 }finally{future.close();}
}));
