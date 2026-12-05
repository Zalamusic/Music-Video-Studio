import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileTimeline,makeMockOutput,validateMockOutput} from './intelligence/oacaa/timeline.mjs';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';

const brief='Preserve the artist’s approved appearance and walk each route once.';
const fixture=()=>{
 const lens=[8000,5000,7500,9500,6000,6000,10000,8000];
 const plan=[],board=[],scenes=[];
 let at=0;
 for(const [i,d] of lens.entries()){
  const id='scene-'+(i+1),end=at+d,approvedFirst=i===1?'ref-1':null,mode=i===0?'opening':i===1?'continue':'cut',prev=mode==='continue'?plan.at(-1).id:null;
  const singing=[2,3].includes(i),generator=approvedFirst?'kling':singing?'ltx':'minimax',continuity={mode,fromSceneId:prev,referenceIds:['ref-1']};
  const edit={transition:'cut',durationMs:0,atMs:at};
  const datum={id,startMs:at,endMs:end,sectionId:'section-1',energy:'medium',vocalActivity:singing?'present':'absent',singing};
  const lipSync=singing?'isolated-vocal':'none';
  plan.push({...datum,generator,continuity,edit,enginePrompt:brief+'\n\nLocal '+generator+' prompt.',lipSync,
   approvedVocalWindows:singing?[{startMs:13000,endMs:30000}]:[]});
  board.push({id,startMs:at,endMs:end,dependsOnShotId:prev,inputRevision:'a'.repeat(64),referenceIds:['ref-1'],
   approvedOpeningFrameId:approvedFirst,boundary:'beat',transition:{...edit},lipSync});
  scenes.push({...datum,firstFrameReferenceId:approvedFirst,policy:{generator,referenceIds:['ref-1'],continuityMode:mode,editTransition:'cut',editDurationMs:0}});
  at=end;
 }
 return {previewOnly:true,dispatchAllowed:false,plan:{creativeBrief:brief,scenes:plan},planningInput:{creativeBrief:brief,format:'vertical',scenes,
  music:{durationMs:at,beatsMs:[7999,13000,20490,29998],downbeatsMs:[8000],onsetsMs:[13001]},references:[{id:'ref-1'},{id:'unassigned-asset'}]},
  visual:{board,review:{status:'owner-review-required'}}};
};
const changeTransition=(x,i,transition,durationMs)=>{
 x.plan.scenes[i].edit={...x.plan.scenes[i].edit,transition,durationMs};
 x.visual.board[i].transition={...x.plan.scenes[i].edit};
 Object.assign(x.planningInput.scenes[i].policy,{editTransition:transition,editDurationMs:durationMs});
 return x;
};

test('a 60-second variable timeline preserves the entire source and exact approved shot bindings',()=>{
 const x=fixture(), timeline=compileTimeline(x,{inserts:[{id:'approved-cutaway',shotId:'scene-5',startMs:31000,endMs:32250,referenceId:'ref-1'}]});
 assert.deepEqual(timeline.soundtrack,{startMs:0,endMs:60000,preserve:true});
 assert.equal(timeline.shots.length,8);
 assert.equal(timeline.shots[1].continuityFromShotId,'scene-1');
 assert.equal(timeline.shots[1].firstFrameReferenceId,'ref-1');
 assert.equal(timeline.shots[2].sourceMs,7500);
 assert.equal(timeline.shots[2].lipSync,'isolated-vocal');
 assert.equal(timeline.shots[0].cueDistanceMs,0);
 assert.equal(timeline.inserts[0].pictureOnly,true);
 assert.equal(timeline.sendAllowed,false);
 const verified=validateMockOutput(timeline,makeMockOutput(timeline));
 assert.equal(verified.verified,true);
 assert.equal(verified.renderedMediaVerified,false);
 assert.equal(verified.durationMs,60000);
 assert.equal(verified.productionCalls,0);
});
test('route, continuity, cue, opening-frame and brief drift all fail closed',()=>{
 for(const [mutate,expected] of [
  [x=>{x.plan.scenes[0].generator='kling';},/route/],
  [x=>{x.visual.board[1].approvedOpeningFrameId='unassigned-asset';},/opening frame/],
  [x=>{x.visual.board[1].dependsOnShotId=null;},/continuity edge/],
  [x=>{x.plan.scenes[0].enginePrompt='Different brief';},/prompt lock/],
  [x=>{x.plan.scenes[3].edit.atMs++;},/editorial cue/],
  [x=>{x.plan.scenes[2].approvedVocalWindows=[];},/singing duration/],
  [x=>{x.planningInput.music.durationMs++;},/full original soundtrack/],
  [x=>{x.plan.scenes[1].sectionId='section-2';},/music or edit/]
 ]){
  const x=fixture();mutate(x);
  assert.throws(()=>compileTimeline(x),expected);
 }
});
test('picture transitions use reserved handles without retiming score, and do not compromise singing',()=>{
 const x=changeTransition(fixture(),5,'dissolve',700);
 assert.throws(()=>compileTimeline(x),/incoming picture handle/);
 const timeline=compileTimeline(x,{sourceByShot:{'scene-6':{sourceMs:8000,trimInMs:1000}}});
 assert.deepEqual(timeline.shots[5].editorial,{type:'dissolve',atMs:36000,startMs:35300,endMs:36000,incomingSourceStartMs:300,pictureOnly:true});
 assert.equal(timeline.shots[5].trimOutMs,1000);
 assert.equal(timeline.durationMs,60000);
 assert.throws(()=>compileTimeline(changeTransition(fixture(),2,'fade',400)),/protected singing/);
 assert.throws(()=>compileTimeline(fixture(),{sourceByShot:{'scene-3':{sourceMs:8000,trimInMs:500}}}),/singing trim/);
 assert.throws(()=>compileTimeline(fixture(),{sourceByShot:{'scene-2':{sourceMs:6000,trimInMs:0}}}),/provider span/);
});
test('inserts are bound to approved shot references and may not cover singing or picture transitions',()=>{
 const make=(shotId,startMs,endMs,referenceId='ref-1')=>[{id:'cutaway',shotId,startMs,endMs,referenceId}];
 assert.throws(()=>compileTimeline(fixture(),{inserts:make('scene-3',14500,15000)}),/without hiding singing/);
 assert.throws(()=>compileTimeline(fixture(),{inserts:make('scene-2',8500,13001)}),/in-shot/);
 assert.throws(()=>compileTimeline(fixture(),{inserts:make('scene-2',8500,9600,'unassigned-asset')}),/approved in-shot/);
 assert.throws(()=>compileTimeline(changeTransition(fixture(),5,'fade',800),{inserts:make('scene-5',35150,35600)}),/overlaps a transition/);
});
test('mock receipts reject stale fingerprints, shortened clips, duplicated source, leaked audio and nonmock attempts',()=>{
 const result=fixture();result.visual.review.status='blocked';
 const timeline=compileTimeline(result);
 assert.equal(timeline.visualReview,'blocked');
 for(const [mutate,expected] of [
  [r=>{r.editedDurationMs--;},/score or synthetic/],
  [r=>{r.productionCalls=1;},/score or synthetic/],
  [r=>{r.clips[0].generatorAudioDiscarded=false;},/picture contract/],
  [r=>{r.clips[0].durationMs--;},/picture contract/],
  [r=>{r.clips[1]={...r.clips[0]};},/duplicate result/],
  [r=>{r.clips[1].url='https://example.org/unused';},/mock clip schema/]
 ]){
  const r=makeMockOutput(timeline);mutate(r);
  assert.throws(()=>validateMockOutput(timeline,r),expected);
 }
 const damaged=structuredClone(timeline);damaged.shots[0].generatorPrompt='unbound';
 assert.throws(()=>validateMockOutput(damaged,makeMockOutput(timeline)),/fingerprint/);
});
test('existing visual planner with real CPU soundtrack probe produces the exact compilable schema',async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'oacaa-timeline-')));
 try{
  const songPath=join(root,'pulse.wav'),photoPath=join(root,'look.png');
  function ff(args,out){
   const p=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,out],{encoding:'utf8'});
   assert.equal(p.status,0,p.stderr);
  }
  ff(['-f','lavfi','-i','sine=frequency=110:sample_rate=22050:duration=13'],songPath);
  ff(['-f','lavfi','-i','color=c=navy:s=96x128','-frames:v','1','-threads','1'],photoPath);
  const planner=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.5},maximumUSD:10},fetchImpl:async()=>assert.fail('unexpected outbound request')});
  const visual=await planner.previewVisualPreproduction({order:{id:'test',renderBudgetUSD:5,
   plan:{durationSeconds:13,format:'vertical',productionStyle:'story',creativeDirection:brief,songPath,photoPath}}});
  const contract=compileTimeline(visual);
  assert.equal(contract.durationMs,13000);
  assert.ok(contract.shots.some(s=>s.sourceMs!==5000));
  assert.equal(validateMockOutput(contract,makeMockOutput(contract)).paidResources,false);
 }finally{await rm(root,{force:true,recursive:true});}
});
