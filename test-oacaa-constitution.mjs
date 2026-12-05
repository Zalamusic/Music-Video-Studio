import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {evaluateConstitution,optimizePlan} from './intelligence/oacaa/constitution.mjs';
import {compileTimeline,makeMockOutput,validateMockOutput} from './intelligence/oacaa/timeline.mjs';

function fixture({singing=false}={}){
 const creativeBrief='Keep my bespoke jacket and exact room layout.  ';
 const camera={lens:50,movement:'static',size:'MCU',angle:'eye-level'};
 const references=[{id:'ref-1'}];
 const frames=[0,4000,10000];
 const scenes=[0,1].map(i=>{
  const startMs=frames[i],endMs=frames[i+1],id='scene-'+(i+1);
  const performance=singing&&i===1;
  return {id,startMs,endMs,camera:{...camera},
   sectionId:'part-1',energy:'medium',vocalActivity:performance?'present':'absent',
   generator:performance?'ltx':'minimax',singing:performance,lipSync:performance?'isolated-vocal':'none',
   continuity:{mode:i?'continue':'opening',fromSceneId:i?'scene-1':null,referenceIds:['ref-1']},
   wardrobe:'bespoke jacket', environment:'room',extras:[],edit:{transition:'cut',durationMs:0,atMs:startMs},
   enginePrompt:creativeBrief+'\n\nProvider-specific direction.',approvedVocalWindows:performance?[{startMs,endMs}]:[]};
 });
 const approved=scenes.map(s=>({...Object.fromEntries(['id','startMs','endMs','sectionId','energy','vocalActivity','singing'].map(k=>[k,s[k]])),
  firstFrameReferenceId:null,policy:{generator:s.generator,referenceIds:['ref-1'],extrasIds:[],continuityMode:s.continuity.mode,
   state:{wardrobe:'bespoke jacket',environment:'room'},editTransition:'cut',editDurationMs:0}}));
 const blocking={shots:scenes.map(s=>({id:s.id,opening:{actors:[]},closing:{actors:[]},environmentId:null})),issues:[]};
 const board=scenes.map((s,i)=>({...blocking.shots[i],id:s.id,startMs:s.startMs,endMs:s.endMs,camera:{...camera},
  lipSync:s.lipSync,referenceIds:['ref-1'],transition:{...s.edit},dependsOnShotId:s.continuity.fromSceneId,approvedOpeningFrameId:null,
  inputRevision:(i?'a':'b').repeat(64)}));
 const r={previewOnly:true,approvalRequired:true,dispatchAllowed:false,
  plan:{creativeBrief,scenes},planningInput:{creativeBrief,references,format:'landscape',scenes:approved,
   music:{durationMs:10000,beatsMs:[1000,2000,3000,4000],downbeatsMs:[4000],onsetsMs:[]}},
  visual:{board,blocking,bible:{characters:[],wardrobe:[],shots:[],issues:[]},review:{status:'owner-review-required',generationAllowed:false,issues:[]}}};
 return {r,t:compileTimeline(r),creativeBrief,camera};
}
const has=(review,code)=>review.issues.some(i=>i.code===code);
test('consistent packet is reviewable, never approved or portrayed as measured footage',()=>{
 const {r,t,creativeBrief}=fixture();
 const review=evaluateConstitution(r,t,{creativeBrief});
 assert.equal(review.score.block,0,JSON.stringify(review.issues));
 assert.equal(review.status,'owner-review-required');
 assert.equal(review.dispatchAllowed,false);
 assert.equal(review.approved,false);
 assert.equal(review.evidence.renderEvaluated,false);
 assert.equal(review.evidence.measuredLipSync,false);
});
test('independent review catches exact brief, identity, wardrobe, geography, camera and soundtrack drift',()=>{
 const {r,t,creativeBrief,camera}=fixture();
 r.plan.creativeBrief=r.plan.creativeBrief.trim();
 r.plan.scenes[1].continuity.referenceIds=['alien'];
 r.plan.scenes[1].wardrobe='different jacket';
 r.plan.scenes[1].environment='other room';
 r.plan.scenes[1].camera.angle='low';
 const changed=structuredClone(t);changed.soundtrack.endMs=8000;
 const review=evaluateConstitution(r,changed,{creativeBrief,cameraByShot:{'scene-2':camera}});
 for(const code of ['exact-creative-brief-changed','approved-identity-reference-changed','locked-wardrobe-changed',
  'locked-environment-changed','locked-camera-changed','approved-soundtrack-clock-changed'])assert.ok(has(review,code),code);
 assert.equal(optimizePlan(r,changed).passes,0);
});
test('protects actual selected shot and marks unseen prior revisions separately',()=>{
 const {r,t}=fixture(),previousResult=structuredClone(r);
 const protectedShotIds=['scene-1'];
 const noPrior=evaluateConstitution(r,t,{protectedShotIds});
 assert.ok(has(noPrior,'protected-shot-prior-revision-not-supplied'));
 r.plan.scenes[0].action='New unapproved action';
 r.plan.scenes[0].edit.atMs=5;
 const optimize=optimizePlan(r,t,{previousResult,protectedShotIds});
 assert.ok(has(optimize.review,'protected-approved-shot-changed'));
 assert.equal(optimize.passes,0);
});
test('unapproved roles and changed lip performance fail without fabricated measured scores',()=>{
 const {r,t}=fixture({singing:true});
 assert.equal(evaluateConstitution(r,t).score.block,0);
 r.plan.scenes[1].extras=[{id:'unauthorized'}];
 r.plan.scenes[1].approvedVocalWindows=[];
 const review=evaluateConstitution(r,t);
 for(const code of ['approved-background-cast-changed','background-purpose-missing','approved-artist-only-lip-sync-changed'])assert.ok(has(review,code),code);
});
test('a missing visual plan is held without a simulation claim',()=>{
 const r={previewOnly:true,dispatchAllowed:false,approvalRequired:true,visual:{review:{generationAllowed:false}}};
 const result=evaluateConstitution(r);
 assert.equal(result.score.block,0);
 assert.equal(result.status,'insufficient-evidence');
 assert.equal(result.approved,false);
});
test('two bounded metadata repairs explicitly revalidate and preserve all other data',()=>{
 const {r,t}=fixture(),altered=structuredClone(t),before=structuredClone(r);
 r.plan.scenes[1].edit.atMs=1000;altered.shots[0].editorial.atMs=250;
 const result=optimizePlan(r,altered,{maxPasses:10});
 assert.equal(result.passes,2,JSON.stringify(result));
 assert.ok(result.history.every(x=>x.priorBlockers>x.remainingBlockers));
 assert.equal(result.review.score.block,0);
 assert.deepEqual(result.result,before);
 assert.deepEqual(result.timeline,t);
 assert.equal(validateMockOutput(result.timeline,makeMockOutput(result.timeline)).renderedMediaVerified,false);
 assert.equal(r.plan.scenes[1].edit.atMs,1000);
 assert.equal(altered.shots[0].editorial.atMs,250);
 assert.equal(optimizePlan(r,altered,{maxPasses:1}).passes,1);
 assert.equal(optimizePlan(r,altered,{maxPasses:0}).passes,0);
});
test('rejects changed surrounding editorial data instead of rebasing unapproved input',()=>{
 const {r,t}=fixture(),altered=structuredClone(t);
 altered.shots[1].editorial.atMs=10;altered.shots[1].editorial.unapprovedCue=true;
 r.visual.board[1].transition.atMs=10;
 const result=optimizePlan(r,altered);
 assert.equal(result.passes,0);
 assert.ok(has(result.review,'board-edit-revision-needs-regeneration'));
 assert.ok(has(result.review,'timeline-contract-fingerprint-mismatch'));
});
test('pre-existing spatial blocks remain active and no ordinary issue grants dispatch',()=>{
 const {r,t}=fixture();
 r.visual.blocking.issues.push({code:'action-restarted',shotId:'scene-2',severity:'block'});
 r.visual.review.issues.push(r.visual.blocking.issues[0]);
 r.plan.scenes[1].edit.atMs=1000;
 const fixed=optimizePlan(r,t);
 assert.equal(fixed.passes,1);
 assert.equal(fixed.review.status,'blocked');
 assert.deepEqual(fixed.review.issues.filter(i=>i.severity==='block').map(i=>i.code),['action-restarted']);
 assert.equal(fixed.review.dispatchAllowed,false);
});
test('existing visual and V33 music planner feed the independent constitution with no network',async()=>{
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'oacaa-constitution-')));
 try{
  const songPath=path.join(root,'score.wav'),photoPath=path.join(root,'lead.png');
  const clip=(...args)=>{const p=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
  clip('-f','lavfi','-i','sine=frequency=320:sample_rate=22050:duration=13',songPath);
  clip('-f','lavfi','-i','color=c=navy:s=96x128','-frames:v','1','-threads','1',photoPath);
  const creativeDirection='Retain the approved outfit and original room. Do not move the camera.';
  const planner=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.5},maximumUSD:10},
   fetchImpl:async()=>assert.fail('Local staging must not call the network')});
  const r=await planner.previewVisualPreproduction({order:{id:'ocfixture',renderBudgetUSD:8,plan:{songPath,photoPath,durationSeconds:13,format:'landscape',productionStyle:'story',creativeDirection}}});
  const t=compileTimeline(r);
  const review=evaluateConstitution(r,t,{creativeBrief:creativeDirection});
  assert.equal(review.score.block,0,JSON.stringify(review.issues));
  assert.equal(t.soundtrack.endMs,13000);
  assert.ok(t.shots.length>1);
 }finally{await rm(root,{force:true,recursive:true});}
});
