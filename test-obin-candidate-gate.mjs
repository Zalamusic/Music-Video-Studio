import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directorViolations} from './intelligence/obin-candidate-gate.mjs';
import {buildLocalDirection,createDirectProductionPlanner} from './customer-direct-production.mjs';
const draft={id:'heldout-baddie-v1',title:"I'm A Baddie",durationSeconds:15,format:'vertical',genre:'R&B / Hip Hop',vibe:'confident luxurious energetic',photoPath:'/mock/lead.jpg',photoPaths:['/mock/lead.jpg'],songPath:'/mock/music.wav',creativeDirectionMode:'obin',productionStyle:'auto'};
const scenes=[0,5,10].map((startSeconds,i)=>({startSeconds,endSeconds:startSeconds+5,intensity:i===1?'high':'medium',energyChange:i===2?'falling':'rising'}));
const music={durationSeconds:15,scenes,accentSeconds:[2.3,7.3,12.8],analysis:{lowEnergyScenes:0,highEnergyScenes:1}};
const guidance={genre:{value:draft.genre},directionMemory:{avoidApproachReset:true,preferSingleLeadPlate:true,requireDistinctBackgroundActions:true}};
const vocal=[{startSeconds:5.3,endSeconds:9.8}];
const analysis={draftId:draft.id,music,guidance,beats:scenes.map((s,i)=>({...s,vocalActivity:i===1,vocalCoverage:i===1?.9:0}))};
const budget={prices:{minimax:.46,ltx:.51},maximumUSD:3,hasPerformance:true,hasNarrative:true};
const baseline=buildLocalDirection(draft,analysis,budget).beats;
test('held-out Baddie checks protected vocal windows and a distinct narrative payoff',()=>{
 assert.deepEqual(baseline.map(b=>b.singing),[false,true,false]);
 assert.deepEqual(directorViolations(baseline,draft,baseline),[]);
 const defect=structuredClone(baseline);
 defect[0].singing=true;defect[0].engine='minimax';
 defect[1].blocking.extras=[{id:'bystander'}];
 assert.deepEqual(directorViolations(defect,draft,baseline),[
  'shot-1:outside-planned-vocal-window','shot-1:not-audio-driven','shot-1:multiple-featured-faces-in-vocal-shot','shot-1:vocal-mouth-not-readable','shot-2:multiple-featured-faces-in-vocal-shot']);
});
test('repeated approach rejected in OBIN mode, not imposed on directed repetition',()=>{
 const narrative=buildLocalDirection({...draft,productionStyle:'story'},analysis,budget).beats;
 const defect=structuredClone(narrative);
 defect[1].blocking.body=defect[0].blocking.body;
 assert.deepEqual(directorViolations(defect,draft,narrative),['shot-2:repeated-action']);
 assert.deepEqual(directorViolations(defect,{...draft,creativeDirectionMode:'vision'},narrative),[]);
});
test('the real planner falls back before any queue submission when an optional candidate chooses a crowd vocal',async()=>{
 const failure=[];
 const plan=await createDirectProductionPlanner({root:'/mock',env:{OPENAI_API_KEY:'fixture',CUTLOOPZ_OBIN_MODEL:'fixture'},
  fetchImpl:async()=>{throw Error('Network prohibited');},budget,analyze:async()=>music,guidanceFor:async()=>guidance,
  separate:async()=>({intervals:vocal}),onDirectorFallback:e=>failure.push(e.message),direct:async f=>{
   const beats=structuredClone(f.beats);beats[1].blocking.extras=[{id:'bystander'}];return {...f,beats};
  }})({id:draft.id,renderBudgetUSD:1.53,plan:draft});
 assert.equal(plan.directionMethod,'obin-local-director');
 assert.deepEqual(plan.sceneEngines,['minimax','ltx','minimax']);
 assert.match(failure[0],/multiple-featured-faces/);
});
