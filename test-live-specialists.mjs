import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath,chmod} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {compileTimeline} from './intelligence/oacaa/timeline.mjs';
import {evaluateConstitution} from './intelligence/oacaa/constitution.mjs';
import {collectMediaEvidence} from './intelligence/oacaa/media-evidence.mjs';
import {buildSpecialistRequests,validateSpecialistAdvice,evaluateObservedFootage,resolveSpecialistActions} from './intelligence/oacaa/live-specialists.mjs';

const H='c'.repeat(64), id='scene-1';
function fixture({singing=false,extras=false}={}){
 const creativeBrief='Private dramatic direction secret customer brief.';
 const camera={size:'MCU',angle:'eye-level',movement:'static',lens:50};
 const plan=[],board=[],policy=[];
 for(const [i,d,startMs] of [[0,4000,0],[1,6000,4000]]){
  const id='scene-'+(i+1),endMs=startMs+d,mode=i?'cut':'opening',visible=singing&&i===1,generator=visible?'ltx':'minimax';
  const shared={id,startMs,endMs,sectionId:'section-1',energy:'medium',vocalActivity:visible?'present':'absent',singing:visible};
  const edit={transition:'cut',durationMs:0,atMs:startMs},lipSync=visible?'isolated-vocal':'none';
  const actors=extras&&i===0?[{id:'local-performer-alias',purpose:'Do not send this private background direction.'}]:[];
  plan.push({...shared,generator,camera,continuity:{mode,fromSceneId:null,referenceIds:['ref-1']},edit,lipSync,
   enginePrompt:creativeBrief+'\n\nPrivate reconstructed prompt.',environment:'locked-environment',wardrobe:'locked-wardrobe',
   approvedVocalWindows:visible?[{startMs,endMs}]:[],extras:actors});
  board.push({...shared,camera,dependsOnShotId:null,inputRevision:H,referenceIds:['ref-1'],
   approvedOpeningFrameId:null,boundary:'beat',transition:{...edit},lipSync,backgroundGuidance:['Secret customer text']});
  policy.push({...shared,firstFrameReferenceId:null,policy:{generator,referenceIds:['ref-1'],extrasIds:actors.map(a=>a.id),
   state:{wardrobe:'locked-wardrobe',environment:'locked-environment'},continuityMode:mode,editTransition:'cut',editDurationMs:0}});
 }
 const preview={previewOnly:true,dispatchAllowed:false,approvalRequired:true,
  planningInput:{creativeBrief,format:'vertical',scenes:policy,
   music:{durationMs:10000,beatsMs:[4000],downbeatsMs:[],onsetsMs:[],privateMediaDigest:H},
   references:[{id:'ref-1',path:'/my/private/owned.png'}]},
  plan:{creativeBrief,scenes:plan},visual:{board,
   bible:{characters:[],wardrobe:[],shots:[],issues:[]},blocking:{shots:[],issues:[]},
   review:{status:'owner-review-required',generationAllowed:false,issues:[]}}};
 const contract=compileTimeline(preview);
 return {stagingOnly:true,dispatchAllowed:false,providerNetworkCalls:0,preview,contract,
  review:evaluateConstitution(preview,contract),delegation:{selected:['character','music','quality'],results:{}}};
}
const clip=(overrides={})=>({id:'private-clip-asset',kind:'video',sha256:H,durationMs:4000,durationEvidence:'stream-reported',
 observed:{bytes:50000,video:{width:720,height:1280,codec:'h264',fps:30,startMs:0},audio:null,
  frames:[{requestedMs:200,observedMs:200,lumaMean:.5,lumaStd:.15},{requestedMs:3700,observedMs:3700,lumaMean:.55,lumaStd:.12}]},
 ...overrides});
const report=(assets)=>({kind:'oacaa-local-media-evidence',version:1,assets,inferences:[],externalCalls:0});
const link=(shotId=id,x=clip())=>({shotId,assetId:x.id,expectedSha256:x.sha256});
const has=(r,c)=>r.issues.some(i=>i.code===c);
async function offlineModel(q){
 const matched=q.evidence.find(e=>e.shotId);
 return q.requiresAbstention?{specialist:q.id,status:'abstain',advice:[]}:
  {specialist:q.id,status:'advisory',advice:[{shotId:matched?.shotId??'production',action:q.actions[0],
   priority:'first',evidenceIds:[matched?.id??q.evidence[0].id]}]};
}

test('every specialist has a scoped dynamic reasoning contract that exposes no creative or asset data',async()=>{
 const r=fixture({singing:true,extras:true});
 const requests=buildSpecialistRequests({executive:r,includeAll:true,mediaEvidence:report([clip()]),observedShots:[link()],
  research:{eligibleCount:2,sourceUrl:'https://private.example/source',privateTitle:'customer data'}});
 assert.equal(requests.length,16);
 assert.equal(new Set(requests.map(q=>q.id)).size,16);
 const results=await Promise.all(requests.map(async q=>validateSpecialistAdvice(q,await offlineModel(q))));
 assert.ok(results.every(x=>x.dispatchAllowed===false&&x.writesEvidence===false&&x.tools.length===0&&x.authorizedChanges.length===0));
 assert.ok(results.every(x=>x.status==='advisory'));
 const safe=JSON.stringify(requests);
 for(const privateText of ['Private dramatic','customer data','Secret customer','private-clip-asset','owned.png','local-performer-alias','private.example',H,'Private reconstructed'])
  assert.ok(!safe.includes(privateText),privateText);
 assert.ok(!JSON.stringify(results).includes('private-clip-asset'));
});
test('dynamic activation is opt-in and blank performance or extras scope must abstain',async()=>{
 const x=fixture();
 assert.deepEqual(new Set(buildSpecialistRequests({executive:x}).map(q=>q.id)),new Set(['character','music','quality']));
 assert.deepEqual(buildSpecialistRequests({executive:{...x,dispatchAllowed:true}}),[]);
 const qs=buildSpecialistRequests({executive:x,includeAll:true}).filter(q=>['extras','performance','lipsync'].includes(q.id));
 assert.equal(qs.length,3);
 for(const q of qs){
  assert.equal(q.requiresAbstention,true);
  assert.equal(validateSpecialistAdvice(q,await offlineModel(q)).status,'abstain');
  assert.throws(()=>validateSpecialistAdvice(q,{specialist:q.id,status:'advisory',advice:[
   {shotId:'production',action:q.actions[0],priority:'first',evidenceIds:['observation-0']},
  ]}),/Invalid/);
 }
});
test('provider cannot switch roles, cite another shot, add facts, tools, media, or escalate a permitted action',async()=>{
 const q=buildSpecialistRequests({executive:fixture(),includeAll:true})[0];
 const allowed=await offlineModel(q);
 for(const make of [
  a=>{a.specialist='quality';},a=>{a.advice[0].shotId='scene-2';},a=>{a.advice[0].action='rerender';},
  a=>{a.advice[0].observedIdentity='perfect';},a=>{a.advice[0].url='https://example.org';},
  a=>{a.advice[0].evidenceIds=['unknown'];},a=>{a.tools=['shell'];},a=>{a.advice.push(a.advice[0]);},
  a=>{a.status='abstain';},a=>{a.authority='approved';},
 ]){const next=structuredClone(allowed);make(next);assert.throws(()=>validateSpecialistAdvice(q,next),/Invalid|escaped|Duplicate/);}
 assert.equal(validateSpecialistAdvice(q,allowed).advice.length,1);
});
test('an exact local footage binding verifies structure only and never substitutes generator audio',()=>{
 const x=fixture();
 const a=clip();a.observed.audio={channels:1};
 const r=evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[link(id,a)]});
 assert.equal(r.status,'owner-review-required');
 assert.equal(r.coverage.boundVideoShots,1);
 assert.equal(r.coverage.structurallyCheckedShots,1);
 assert.equal(r.coverage.decodedSampledShots,1);
 assert.ok(has(r,'generator-audio-cannot-replace-approved-score'));
 assert.ok(has(r,'no-shot-bound-video-evidence'));
 assert.ok(r.remedies.every(x=>x.effect==='advisory-only'&&x.mayRerender===false));
 for(const flag of ['identityMeasured','wardrobeMeasured','humanMotionMeasured','approvedLipSyncMeasured','achievedIntentMeasured'])
  assert.equal(r.coverage[flag],false);
 assert.equal(r.observedFootageVerified,false);
 assert.equal(r.dispatchAllowed,false);
 assert.equal(r.allowsRerender,false);
});
test('footage binding, qualified timing and aspect are checked independently',()=>{
 const x=fixture(), a=clip({durationMs:2600});
 a.observed.video.width=1280;a.observed.video.height=720;
 const r=evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[link(id,a)]});
 assert.equal(r.status,'blocked');
 assert.ok(has(r,'bound-video-source-duration-mismatch'));
 assert.ok(has(r,'bound-video-frame-orientation-mismatch'));
 assert.ok(has(evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[{...link(),expectedSha256:'b'.repeat(64)}]}),'footage-binding-unproven'));
 assert.ok(has(evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[link(),link('scene-2')]}),'footage-binding-unproven'));
 assert.equal(evaluateObservedFootage({executive:x,mediaEvidence:report([a])}).status,'held-for-footage-evidence');
});
test('locked creative changes and isolated artist performance remain gated',()=>{
 const x=fixture({singing:true}), original=fixture({singing:true}), a=clip({durationMs:6000});
 assert.ok(has(evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[link('scene-2',a)]}),'visible-artist-lip-sync-unmeasured'));
 x.preview.plan.scenes[0].action='A substituted action';
 const r=evaluateObservedFootage({executive:x,previousExecutive:original,mediaEvidence:report([a]),observedShots:[link('scene-2',a)]});
 assert.ok(has(r,'prior-approved-plan-changed'));
 assert.equal(r.status,'blocked');
});
test('a real synthetic local codec/clock/image sample and the existing executive integrate offline',async()=>{
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'live-specialists-')));
 try{
  const mk=(...args)=>{const p=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  const songPath=path.join(root,'fixture.wav'),photoPath=path.join(root,'lead.png'),videoPath=path.join(root,'mock.mp4');
  mk('-f','lavfi','-i','sine=frequency=420:sample_rate=22050:duration=13',songPath);
  mk('-f','lavfi','-i','color=c=navy:s=96x128','-frames:v','1','-threads','1',photoPath);
  const p=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.5},maximumUSD:10},
   fetchImpl:async()=>assert.fail('No provider calls in staging test')});
  const order={id:'fixture',renderBudgetUSD:8,plan:{songPath,photoPath,durationSeconds:13,format:'vertical',
   productionStyle:'story',creativeDirection:'Keep the approved costume and no camera movement.'}};
  const executive=await p.previewOacaa({order}), sourceMs=executive.contract.shots[0].sourceMs;
  mk('-f','lavfi','-i','testsrc2=size=96x128:rate=24:duration='+sourceMs/1000,'-c:v','libx264','-pix_fmt','yuv420p','-threads','1',videoPath);
  await chmod(videoPath,0o600);
  const mediaEvidence=await collectMediaEvidence({root,assets:[{id:'qa-video',kind:'video',path:videoPath,
   expectedDurationMs:sourceMs,timestampMs:[200,sourceMs-500]}]});
  const observedShots=[{shotId:id,assetId:'qa-video',expectedSha256:mediaEvidence.assets[0].sha256}];
  const report=evaluateObservedFootage({executive,mediaEvidence,observedShots});
  assert.equal(report.status,'owner-review-required',JSON.stringify(report));
  assert.equal(report.coverage.structurallyCheckedShots,1);
  assert.equal(report.coverage.decodedSampledShots,1);
  assert.equal(report.coverage.identityMeasured,false);
  const request=buildSpecialistRequests({executive,mediaEvidence,observedShots}).find(k=>k.id==='quality');
  assert.equal(request.evidence[0].facts.boundVideoShotCount,1);
  assert.equal(validateSpecialistAdvice(request,await offlineModel(request)).dispatchAllowed,false);
 }finally{await rm(root,{force:true,recursive:true});}
});

function acceptedAdvice(executive,role,action,shotId,priority='first'){
 const req=buildSpecialistRequests({executive,includeAll:true}).find(r=>r.id===role);
 const e=req.evidence.find(o=>o.shotId===shotId);
 return {id:role,status:'accepted',advice:validateSpecialistAdvice(req,{specialist:role,status:'advisory',advice:[
  {action,shotId:shotId??'production',priority,evidenceIds:[e.id]},
 ]})};
}
test('arbitration consolidates duplicate per-shot advice and keeps observed audio separate from model opinion',()=>{
 const x=fixture(), a=clip();
 a.observed.audio={channels:2};
 const footageReview=evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[link(id,a)]});
 const fits=[
  acceptedAdvice(x,'models','review-route-estimate',id,'later'),acceptedAdvice(x,'cost','review-route-estimate',id),
  acceptedAdvice(x,'music','inspect-music-boundary','scene-2'),
 ];
 const before=structuredClone(x);
 const r=resolveSpecialistActions({executive:x,specialistReports:fits,footageReview});
 assert.deepEqual(r,resolveSpecialistActions({executive:x,specialistReports:[...fits].reverse(),footageReview}));
 assert.deepEqual(x,before);
 assert.equal(r.status,'owner-review-queue-ready');
 assert.equal(r.actions[0].action,'remove-generator-audio-in-review-preview');
 assert.deepEqual(r.actions[0].sources,['local-measurement']);
 assert.match(r.actions[0].instructions,/retain the exact approved soundtrack/);
 const estimate=r.actions.find(a=>a.action==='review-route-estimate');
 assert.deepEqual(estimate.specialists,['cost','models']);assert.deepEqual(estimate.sources,['model-advice']);
 assert.equal(estimate.priority,'first');
 assert.ok(r.actions.every(a=>a.mayChangeRoute===false&&a.mayRerender===false&&a.effect==='review-only'));
 assert.equal(r.dispatchAllowed,false);assert.deepEqual(r.authorizedChanges,[]);assert.deepEqual(r.tools,[]);
});
test('arbitration holds editorial proposals on protected/singing shots and structurally short clips',()=>{
 const x=fixture({singing:true}), a=clip({durationMs:2000});
 x.preview.visual.board[0].protectedFromSuggestedChange=true;
 const footageReview=evaluateObservedFootage({executive:x,mediaEvidence:report([a]),observedShots:[link(id,a)]});
 const advice=acceptedAdvice(x,'editing','review-existing-picture-handle','scene-2');
 const r=resolveSpecialistActions({executive:x,specialistReports:[advice],footageReview});
 assert.equal(r.status,'held');
 assert.ok(r.holds.some(h=>h.code==='source-timing-incompatible'&&h.shotId===id));
 assert.ok(r.holds.some(h=>h.code==='editorial-suggestion-conflicts-with-approved-lock'&&h.shotId==='scene-2'));
 assert.ok(!r.actions.some(a=>a.action==='review-existing-picture-handle'));
 assert.equal(r.actions.find(a=>a.action==='review-bound-source-duration').priority,'first');
});
test('stale footage and spliced or duplicate model reports never qualify any edit action',()=>{
 const x=fixture();
 const stale={...evaluateObservedFootage({executive:x}),timelineFingerprint:'a'.repeat(64)};
 const usable=acceptedAdvice(x,'music','inspect-music-boundary',id);
 const changed=structuredClone(usable);changed.advice.advice[0].action='auto-rerender';
 const duplicate=acceptedAdvice(x,'character','request-identity-reference-review',id);
 const r=resolveSpecialistActions({executive:x,specialistReports:[changed,duplicate,duplicate],footageReview:stale});
 assert.equal(r.status,'held');assert.deepEqual(r.actions,[]);
 assert.deepEqual(r.holds.map(x=>x.code),['ambiguous-specialist-report','specialist-advice-outside-validated-scope','stale-or-invalid-footage-review']);
 assert.equal(r.rendersAuthorized,false);
});
test('independent gate blocks despite model approval or tampered executive summary',()=>{
 const x=fixture();
 x.preview.plan.scenes[0].environment='unapproved location';
 x.review.status='owner-review-required';x.review.issues=[];
 const r=resolveSpecialistActions({executive:x,specialistReports:[acceptedAdvice(x,'set','review-light-direction',id)]});
 assert.equal(r.status,'held');
 assert.ok(r.holds.some(h=>h.code==='independent-plan-check-blocked'));
 assert.deepEqual(r.actions[0].sources,['structural-plan']);
});
