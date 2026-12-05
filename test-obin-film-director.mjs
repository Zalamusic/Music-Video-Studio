import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildLocalDirection,createDirectProductionPlanner} from './customer-direct-production.mjs';
import {affordableOrderBudget,productionMode} from './customer-production-capabilities.mjs';
import {makeFilmTreatment} from './intelligence/obin-film.mjs';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';

const budget={prices:{minimax:.46,ltx:.51},maximumUSD:40,hasPerformance:true,hasNarrative:true};
const brief='Setting: a rainy station waiting room. Goal: return the borrowed ring. Obstacle: the owner walks past without noticing it. Choice: set the ring on the empty seat. Ending: the owner notices the ring after Zala is gone.';
const draft=(durationSeconds=30)=>({id:'film-fixture',title:'The Borrowed Ring',artistName:'Zala',durationSeconds,format:'landscape',genre:'reunion',vibe:'reflective',
 productionStyle:'short-film',creativeDirectionMode:'vision',creativeDirection:brief,
 photoPaths:['/fixture/reference.jpg'],photoPath:'/fixture/reference.jpg',songPath:'/fixture/music.wav'});
const inputs=(d)=>({draftId:d.id,music:{durationSeconds:d.durationSeconds,bpmEstimate:92,accentSeconds:[4.95,9.96],
 scenes:[{startSeconds:0,endSeconds:d.durationSeconds,intensity:'medium',energyChange:'steady'}]},
 guidance:{audio:{beatSeconds:[4.95,9.96]}},
 beats:Array.from({length:d.durationSeconds/5},(_,i)=>({startSeconds:i*5,endSeconds:(i+1)*5,vocalActivity:i===1,vocalCoverage:i===1?.9:0}))});

test('short film preserves author intent, costs and narrative state across 10–360 seconds',()=>{
 const f=makeFilmTreatment(draft());
 assert.equal(f.setting,'a rainy station waiting room');
 assert.match(f.goal,/return the borrowed ring/);assert.doesNotMatch(f.anchor,/letter/);assert.match(f.ending,/after Zala is gone/);
 assert.deepEqual(productionMode({productionStyle:'short-film'}),{productionStyle:'short-film',creativeDirectionMode:'obin',performanceMode:'story'});
 assert.throws(()=>affordableOrderBudget({prices:{ltx:.51}},15,40,'short-film'),/unavailable/);
 for(const n of [10,15,20,30,60,65,360]){
  const d=draft(n),a=inputs(d),p=buildLocalDirection(d,a,budget);
  assert.equal(p.method,'obin-short-film-director');
  assert.equal(p.beats.length,n/5);assert.equal(p.beats[0].directing.phase,'setup');assert.equal(p.beats.at(-1).directing.phase,'consequence');
  if(n>=20)for(const phase of ['pressure','choice'])assert(p.beats.some(b=>b.directing.phase===phase));
  assert.match(p.beats.at(-1).action,/after Zala is gone/);
  assert.ok(p.beats.every(x=>x.singing===false&&x.edit.beatCutFrames===0));
  for(let i=1;i<p.beats.length;i++){
   assert.equal(p.beats[i].blocking.start,p.beats[i-1].blocking.end);
   assert.notEqual(p.beats[i].cinematography.size,p.beats[i-1].cinematography.size);
  }
  const result=planCustomerScenes(d,p.beats.map(b=>routeManagedBeat(b,{minimax:.46})));
  assert.equal(result.sceneIntelligence.length,n/5);assert.ok(result.sceneEngines.every(e=>e==='minimax'));
 }
 const exact=draft();exact.creativeDirection='Solo with a locked-off camera. Setting: a coastal hut. Goal: return the ring. Ending: face the open door.';
 const kept=buildLocalDirection(exact,inputs(exact),budget).beats;
 assert.ok(kept.every(x=>x.blocking.castPolicy==='solo'&&x.blocking.extras.length===0&&x.cinematography.movement==='static'));
 assert.match(kept[0].blocking.setting,/coastal hut/);
});

test('real planner and job ledger store film intent and reject any singing-route substitution',async()=>{
 const work=await mkdtemp(path.join(tmpdir(),'obin-film-'));
 try{
  const d=draft(),a=inputs(d);
  const planner=createDirectProductionPlanner({root:work,budget,env:{OPENAI_API_KEY:'would-be-configured',CUTLOOPZ_OBIN_MODEL:'fixture'},
   analyze:async()=>a.music,guidanceFor:async()=>a.guidance,fetchImpl:async()=>assert.fail('No cloud call allowed for film plan'),
   separate:async()=>assert.fail('Short film should never isolate singing')});
  const plan=await planner({id:d.id,plan:d,renderBudgetUSD:3.06});
  assert.equal(plan.directionMethod,'obin-short-film-director');
  const coord=createPilotOrchestrator({baseDir:work,enginePrices:budget.prices,pricingVerified:true,adapter:{submit:async()=>assert.fail('No generation'),status:async()=>assert.fail('No provider poll')}});
  const args={...plan,approved:true,maximumEstimatedUSD:3.06};
  const job=await coord.create(args);
  const stored=await coord.read(job.id);
  assert.equal(stored.directionMethod,'obin-short-film-director');
  assert.deepEqual(stored.clips.map(c=>c.intelligence.directing.phase),['setup','pressure','pressure','choice','consequence','consequence']);
  const spoof={...args,sceneEngines:['ltx',...args.sceneEngines.slice(1)],sceneFrames:[d.photoPath,...args.sceneFrames.slice(1)]};
  await assert.rejects(coord.create(spoof),/exclusively verified dramatic coverage/);
 }finally{await rm(work,{force:true,recursive:true});}
});

test('music video keeps explicit singing on LTX and requires viable performance before dispatch',async()=>{
 const d={...draft(15),productionStyle:'hybrid',creativeDirection:'Confident luxury lounge performance'},a=inputs(d);
 const planner=intervals=>createDirectProductionPlanner({root:'/fixture',budget,env:{},analyze:async()=>a.music,guidanceFor:async()=>a.guidance,
  separate:async()=>({intervals})});
 const plan=await planner([{startSeconds:5,endSeconds:9.8}])({id:d.id,plan:d,renderBudgetUSD:1.53});
 assert.deepEqual(plan.sceneEngines,['minimax','ltx','minimax']);
 assert.equal(plan.sceneIntelligence[1].cinematography.singing,true);
 assert.equal(plan.sceneIntelligence[1].blocking.extras.length,0);
 await assert.rejects(planner([])({id:d.id,plan:d,renderBudgetUSD:1.53}),{code:'OBIN_SINGING_PLAN_REQUIRED'});
 const noVocalStory=await planner([])({id:d.id,plan:{...d,productionStyle:'story'},renderBudgetUSD:1.53});
 assert.ok(noVocalStory.sceneEngines.every(engine=>engine==='minimax'));
});
