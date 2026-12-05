import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildLocalDirection,createDirectProductionPlanner} from './customer-direct-production.mjs';
import {directorViolations} from './intelligence/obin-candidate-gate.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';

const seq=Array.from({length:12},(_,i)=>({startSeconds:5*i,endSeconds:5*i+5,intensity:['low','medium','high'][i%3],
 energyChange:i%2?'falling':'rising',vocalActivity:false,vocalCoverage:0}));
const music={durationSeconds:60,scenes:seq,analysis:{},accentSeconds:seq.map(b=>b.startSeconds+2.5)};
const draft={id:'long-direction-fixture',durationSeconds:60,photoPaths:['/fixture/lead.jpg'],photoPath:'/fixture/lead.jpg',songPath:'/fixture/audio.wav',
 format:'vertical',creativeDirectionMode:'obin',creativeDirection:'A confident host receives guests in a late-night lounge',productionStyle:'story'};
const budget={prices:{minimax:.46,ltx:.51},maximumUSD:9,hasNarrative:true,hasPerformance:true};
const analysis={draftId:draft.id,music,guidance:{},beats:seq};
const travel=/\b(?:walk|steps?|enter|arrive|approach)\b/i;
test('sixty-second owner plan follows the performance instead of asking for repeated entrances',()=>{
 const beats=buildLocalDirection(draft,analysis,budget).beats;
 assert.equal(beats.length,12);
 assert.deepEqual(beats.map(b=>b.startSeconds),seq.map(b=>b.startSeconds));
 const scales=[...new Set(beats.map(b=>b.cinematography.size))];
 assert.ok(['WS','MS','CU','ECU'].every(s=>scales.includes(s)));
 const postOpeningMovement=beats.slice(1).filter(b=>travel.test(b.blocking.body)&&!/\b(?:no|not|without)\b.*\b(?:approach|steps?|arriv)\w*\b/i.test(b.blocking.body));
 assert.equal(postOpeningMovement.length,0);
 assert.ok(beats.filter(b=>/conversation|greeting|rhythmic cue/i.test(b.blocking.body)).length>=2);
 assert.ok(beats.filter(b=>/conversation|greeting|rhythmic cue/i.test(b.blocking.body))
  .every(b=>b.blocking.extras.length&&b.blocking.extras.every(e=>e.trigger&&e.reaction)));
 assert.ok(beats.every(b=>b.blocking.lookId==='lead-original'&&!b.blocking.changeLook));
 assert.match(beats[2].action,/do not clone a lead/i);
 assert.ok(beats.slice(1).every((b,i)=>b.blocking.start===beats[i].blocking.end));
 assert.deepEqual(directorViolations(beats,draft,beats),[]);
 const duplicate=structuredClone(beats);
 duplicate[3].blocking.extras=[{id:'lead-performer'}];
 assert.ok(directorViolations(duplicate,draft,beats).includes('shot-4:lead-recast-as-extra'));
 assert.ok(!directorViolations(duplicate,{...draft,creativeDirection:'A mirror double of the lead is deliberate.'},beats).includes('shot-4:lead-recast-as-extra'));
 assert.ok(directorViolations(duplicate,{...draft,creativeDirection:'Do not make a mirror double of the lead.'},beats).includes('shot-4:lead-recast-as-extra'));
 const physical=planCustomerScenes(draft,beats.map(b=>routeManagedBeat(b,budget.prices)));
 assert.equal(physical.scenePrompts.length,12);
 console.log(JSON.stringify({kind:'cinematic-planning-fixture',scales,shots:beats.length,unmotivatedWalkAfterOpening:postOpeningMovement.length,
  plannedReciprocalInteractions:beats.filter(b=>/conversation|greeting|rhythmic cue/i.test(b.blocking.body)).length,reviewEvidence:'plan-only'}));
});
test('solitary and artist-locked framing preserve creative constraints while vocal shots remain unobstructed',()=>{
 const solitary={...draft,creativeDirection:'Solo at an empty studio. No extras. Only wide shots. Static camera.'};
 const b=buildLocalDirection(solitary,analysis,budget).beats;
 assert.ok(b.every(x=>x.blocking.extras.length===0&&x.cinematography.movement==='static'&&x.cinematography.size==='WS'));
 const vocal={...analysis,beats:seq.map((s,i)=>({...s,vocalActivity:i===3,vocalCoverage:i===3?.85:0}))};
 const mv=buildLocalDirection({...draft,productionStyle:'hybrid'},vocal,budget).beats;
 assert.equal(mv[3].singing,true);
 assert.ok(['MS','MCU','CU'].includes(mv[3].cinematography.size));
 assert.equal(mv[3].blocking.extras.length,0);
 assert.equal(mv[3].engine,'ltx');
});
test('degraded candidate with repeated walks and only medium scales uses the better no-provider fallback',async()=>{
 const problems=[];
 const planner=createDirectProductionPlanner({root:'/fixture',env:{OPENAI_API_KEY:'fixture',CUTLOOPZ_OBIN_MODEL:'fixture'},
  fetchImpl:()=>{throw Error('Network forbidden');},budget,analyze:async()=>music,guidanceFor:async()=>({}),separate:async()=>({intervals:[]}),
  onDirectorFallback:e=>problems.push(e.message),direct:async(f)=>{
   const b=structuredClone(f.beats);
   b.forEach((x,i)=>{
    x.cinematography.size='MS';x.blocking.start='Starts near the rail';x.blocking.end='Ends near the platform';
    x.blocking.body=['Walk along the rail until the platform comes into view.','Approach the platform in three grounded steps.',
     'Return from the platform to the first position.','Cross the corner and walk through to the platform.'][i%4];
   });
   return {...f,beats:b};
  }});
 const result=await planner({id:draft.id,renderBudgetUSD:8,plan:draft});
 assert.equal(result.directionMethod,'obin-local-director');
 assert.ok(result.sceneIntelligence.some(x=>x.cinematography.size==='ECU'));
 assert.match(problems[0],/unmotivated-consecutive-transit/);
 assert.match(problems[0],/insufficient-shot-scale-coverage/);
 assert.match(problems[0],/missing-readable-facial-detail/);
});
