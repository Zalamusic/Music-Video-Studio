import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createLiveWorkflow} from './intelligence/oacaa/live-workflow.mjs';
import {openCinemaQualification} from './intelligence/oacaa/cinema-qualification.mjs';
import {openProtectedFootageBaseline} from './intelligence/oacaa/live-baseline.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';

const clock=()=>1_500_000_000_000, scope={tenantId:'private-artist',projectId:'fixture-project',revisionId:'v1'};
const baselineScope={tenantId:scope.tenantId,projectId:scope.projectId,baselineVersion:'v1'};
const encode=(args,file)=>assert.equal(spawnSync('ffmpeg',['-nostdin','-v','error',...args,file]).status,0);
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(fn){
 const root=await mkdtemp(path.join(os.tmpdir(),'oacaa-baseline-'));
 try{
  const audio=path.join(root,'score.wav'),photo=path.join(root,'lead.png');
  encode(['-f','lavfi','-i','sine=frequency=120:duration=13'],audio);
  encode(['-f','lavfi','-i','color=blue:s=96x128','-frames:v','1','-threads','1'],photo);
  const planning={order:{id:'fixture',renderBudgetUSD:8,plan:{durationSeconds:13,songPath:audio,photoPath:photo,format:'vertical',genre:'RnB',productionStyle:'story',
   creativeDirection:'A performer explores a blue stage; preserve all details of wardrobe, cast and set.'}}};
  const previewExecutive=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.5},maximumUSD:40},fetchImpl:()=>assert.fail('No provider call allowed')}).previewOacaa;
  const flow=createLiveWorkflow({root,previewExecutive});
  const base=await flow.prepare({planning}),assets=[],observedShots=[];
  for(const [i,shot] of base.executive.contract.shots.entries()){
   const file=path.join(root,shot.id+'.mp4'), color=['yellow','blue','red','white'][i%4];
   encode(['-f','lavfi','-i','color='+color+':s=96x128:d='+shot.sourceMs/1000+':r=24','-c:v','libx264','-pix_fmt','yuv420p'],file);
   const expectedSha256=hash(await readFile(file));
   assets.push({id:shot.id,kind:'video',path:file,expectedDurationMs:shot.sourceMs,expectedSha256});
   observedShots.push({shotId:shot.id,assetId:shot.id,expectedSha256});
  }
  const input={planning,assets,observedShots},prepared=await flow.prepare(input);
  assert.equal(prepared.footageReview.coverage.structurallyCheckedShots,assets.length,JSON.stringify(prepared.footageReview.issues));
  const approvals=[], authorize=async(handle,request)=>{
   approvals.push(request);
   if(handle!=='test-operator-only')return null;
   return {authorized:true,actionDigest:fingerprint(request),actorId:'review-lead',expiresAt:clock()+1000};
  };
  const reopen=()=>openCinemaQualification({root,prepare:flow.prepare,authorize,clock});
  const vault=await openProtectedFootageBaseline({root,authorize,clock});
  const d=reopen();
  try{await fn({root,input,prepared,vault,reopen,flow,approvals,d});}finally{d.close();}
 }finally{await rm(root,{recursive:true,force:true});}
}

test('review binds variable-length footage and original audio, then exact authorization yields a private MP4 with durable validated reuse',()=>fixture(async({root,input,prepared,vault,reopen,approvals,d})=>{
 const first=input.observedShots[0].shotId;
 const baseline=await vault.capture({scope:baselineScope,prepared,input,protectedShotIds:[first],approvalHandle:'test-operator-only'});
 const protection={vault,scope:baselineScope,baselineDigest:baseline.baselineDigest,targetShotIds:[]};
 const review=await d.review({scope,input});
 assert.equal(review.footageStatus,'private-review-ready');
 assert.equal(review.semanticVerification.characterIdentity,false);
 assert.equal(review.semanticVerification.noNPCs,false);
 assert.equal(review.originalScoreSha256,hash(await readFile(input.planning.order.plan.songPath)));
 const common={scope,input,approvedReviewDigest:review.reviewDigest,protection};
 await assert.rejects(d.assemble(common),/exact bounded operator authorization/);
 assert.throws(()=>d.inspect({scope:{...scope,tenantId:'other'},reviewDigest:review.reviewDigest}),/no persisted review/);
 assert.ok(new Set(prepared.executive.contract.shots.map(s=>s.endMs-s.startMs)).size>1, 'fixture must use variable lengths');
 const ok=await d.assemble({...common,approvalHandle:'test-operator-only'});
 assert.equal(ok.status,'private-cinema-cut-ready');
 assert.equal(ok.durationMs,13000);
 assert.equal(ok.frames,312);
 assert.equal(ok.published,false);
 assert.equal(ok.originalSoundtrackRetained,true);
 assert.equal(ok.requiresCreativeReview,true);
 assert.equal(ok.sha256,hash(await readFile(path.join(root,ok.output))));
 assert.equal(approvals.at(-1).protection.baselineDigest,baseline.baselineDigest);
 const restarted=reopen();
 try{
  const next=await restarted.assemble({...common,approvalHandle:'test-operator-only'});
  assert.equal(next.idempotentReuse,true);
  assert.equal(next.sha256,ok.sha256);
  const file=path.join(root,ok.output), data=await readFile(file);
  data[300]^=7;await writeFile(file,data);
  await assert.rejects(restarted.assemble({...common,approvalHandle:'test-operator-only'}),/retained output differs/);
 }finally{restarted.close();}
}));

test('correction budget survives restart and entries never authorize generation; missing footage cannot be assembled',()=>fixture(async({input,d,reopen})=>{
 const {assets,observedShots,...withoutFootage}=input, targetShotIds=[observedShots[0].shotId];
 const pending=await d.review({scope,input:withoutFootage});
 assert.equal(pending.footageStatus,'waiting-for-local-footage');
 await assert.rejects(d.assemble({scope,input,approvedReviewDigest:pending.reviewDigest,approvalHandle:'test-operator-only'}),/does not qualify/);
 const valid=await d.review({scope,input}),reviewDigest=valid.reviewDigest;
 const common={scope,reviewDigest,approvalHandle:'test-operator-only',targetShotIds,treatment:'check-framing'};
 await assert.rejects(d.recordCorrection({...common,targetShotIds:['foreign-shot']}),/exact issue-bearing/);
 const first=await d.recordCorrection(common);
 assert.equal(first.logicalAttempt,1);
 assert.equal(first.allowProviderSubmission,false);
 const reopened=reopen();
 try{
  const repeat=await reopened.recordCorrection(common);
  assert.equal(repeat.idempotentReuse,true);
  assert.equal(repeat.id,first.id);
  const second=await reopened.recordCorrection({...common,treatment:'check-animation'});
  assert.equal(second.logicalAttempt,2);
  const revision={...scope,revisionId:'v2'};
  const next=await reopened.review({scope:revision,input});
  await assert.rejects(reopened.recordCorrection({...common,scope:revision,reviewDigest:next.reviewDigest,treatment:'check-background'}),/budget exhausted/);
 }finally{reopened.close();}
}));

test('bounded replacement requires reviewed child revision, exact changed clips only, and versioned protected evidence',()=>fixture(async({root,input,prepared,vault,d})=>{
 const first=input.observedShots[0].shotId,second=input.observedShots[1].shotId;
 const baseline=await vault.capture({scope:baselineScope,prepared,input,protectedShotIds:[first],approvalHandle:'test-operator-only'});
 const current=await d.review({scope,input});
 const decision=await d.recordCorrection({scope,reviewDigest:current.reviewDigest,targetShotIds:[second],treatment:'check-framing',
  approvalHandle:'test-operator-only'});
 const protection={vault,scope:baselineScope,baselineDigest:baseline.baselineDigest,targetShotIds:[second]};
 const child={...scope,revisionId:'v2'};
 const copied=await d.review({scope:child,input});
 const options={scope:child,approvedReviewDigest:copied.reviewDigest,input,protection,approvalHandle:'test-operator-only'};
 await assert.rejects(d.assemble(options),/persisted correction/);
 await assert.rejects(d.assemble({...options,correctionId:decision.id}),/replace only/);
 const changed=structuredClone(input), replacement=path.join(root,'replacement.mp4'), target=prepared.executive.contract.shots[1];
 encode(['-f','lavfi','-i','color=white:s=96x128:d='+target.sourceMs/1000+':r=24','-c:v','libx264','-pix_fmt','yuv420p'],replacement);
 const expectedSha256=hash(await readFile(replacement));
 Object.assign(changed.assets[1],{path:replacement,expectedSha256});
 changed.observedShots[1].expectedSha256=expectedSha256;
 const revised=await d.review({scope:child,input:changed});
 const cut=await d.assemble({...options,input:changed,correctionId:decision.id,approvedReviewDigest:revised.reviewDigest});
 assert.equal(cut.published,false);
 assert.equal(cut.requiresCreativeReview,true);
 const next={...scope,revisionId:'v3'}, rereview=await d.review({scope:next,input:changed});
 await assert.rejects(d.assemble({...options,scope:next,input:changed,correctionId:decision.id,approvedReviewDigest:rereview.reviewDigest}),/already bound to an edition/);
}));
