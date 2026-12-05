import assert from 'node:assert/strict';
import {buildLocalDirection,createDirectProductionPlanner} from './customer-direct-production.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';

const directorMemory={avoidApproachReset:true,preferSingleLeadPlate:true,requireDistinctBackgroundActions:true};
const music={durationSeconds:15,bpmEstimate:96,accentSeconds:[2.4,7.32,12.6],
 scenes:[{startSeconds:0,endSeconds:5,intensity:'medium',energyChange:'rising'},{startSeconds:5,endSeconds:10,intensity:'high',energyChange:'rising'},{startSeconds:10,endSeconds:15,intensity:'medium',energyChange:'falling'}],
 analysis:{lowEnergyScenes:0,highEnergyScenes:1}};
const guidance={directionMemory:directorMemory,genre:{value:'R&B / Hip Hop'},audio:{},lyrics:{source:'artist_supplied',text:"I'm a baddie / I call my own shots"},
 obin:[{discipline:'cinematography',confidence:.98,tags:['salon'],recommendation:'Let the floor lamp establish lighting direction before the reverse.'}]};
const draft={id:'fixture',title:"I'm A Baddie",artistName:'Zala QI',durationSeconds:15,format:'vertical',genre:'R&B / Hip Hop',vibe:'confident, luxurious and energetic',
 photoPaths:['/fixture/artist.jpg'],photoPath:'/fixture/artist.jpg',songPath:'/fixture/song.wav',creativeDirectionMode:'obin',productionStyle:'hybrid'};
const analysis={draftId:draft.id,music,guidance,beats:Array.from({length:3},(_,i)=>({startSeconds:i*5,endSeconds:i*5+5,vocalActivity:i===1}))};
const budget={prices:{minimax:.46,ltx:.51},maximumUSD:1.53,hasPerformance:true,hasNarrative:true};
const b=buildLocalDirection(draft,analysis,budget).beats;
assert.deepEqual(b.map(x=>x.singing),[false,true,false]);
assert.deepEqual(b.map(x=>x.directing.music.accentOffset),[2.4,2.32,2.6]);
assert.equal(b[0].directing.music.accentSource,'estimated-audio-transients');
assert.equal(new Set(b.map(x=>x.cinematography.size)).size,3);
assert.equal(new Set(b.map(x=>x.blocking.locationId)).size,1);
assert.equal(b[1].blocking.start,b[0].blocking.end);
assert.equal(b[2].blocking.start,b[1].blocking.end);
assert.ok(b[0].blocking.extras.every(e=>e.activity&&e.trigger&&e.reaction));
assert.equal(b[1].blocking.extras.length,0);
assert.match(b[1].action,/single-lead plate/i);
assert.doesNotMatch(b[1].action,/rack focus|full profile or rear angle\.$/i);
assert.match(b[0].action,/floor lamp|lighting direction/);
assert.match(b[0].action,/side-profile/);
assert.match(b[2].action,/settle|pivot/i);
assert.ok(b.every(x=>x.action.length<=1900));
const production=planCustomerScenes(draft,b.map(x=>routeManagedBeat(x,budget.prices)));
assert.deepEqual(production.sceneEngines,['minimax','ltx','minimax']);
assert.equal(production.sceneIntelligence[1].edit.kind,'match-action');
assert.equal(production.sceneIntelligence[1].matchFrame,false);
const quiet=buildLocalDirection({...draft,vibe:'lonely and dreamlike',productionStyle:'story'},analysis,budget).beats;
assert.match(quiet[0].blocking.setting,/atrium/);
assert.doesNotMatch(quiet[0].blocking.body,/walking|walk in/i);
assert.ok(quiet.every(x=>x.singing===false));
const solo=buildLocalDirection({...draft,creativeDirectionMode:'vision',creativeDirection:'Hold a still composition at an empty nightclub. No extras.',productionStyle:'story'},analysis,budget).beats;
assert.ok(solo.every(x=>x.blocking.extras.length===0&&x.cinematography.movement==='static'));
assert.match(solo[0].action,/Artist instructions:/);
const planned=await createDirectProductionPlanner({
 root:'/fixture',env:{OPENAI_API_KEY:'unused-in-owner-test',CUTLOOPZ_OBIN_MODEL:'unused'},
 fetchImpl:async()=>{throw Error('No remote calls allowed');},budget,
 analyze:async()=>music,guidanceFor:async()=>guidance,
 separate:async()=>({intervals:[{startSeconds:5.3,endSeconds:9.72}]}),
})({id:draft.id,ownerAuthorization:{verified:true},renderBudgetUSD:1.53,plan:draft});
assert.equal(planned.directionMethod,'obin-local-director');
assert.deepEqual(planned.sceneEngines,['minimax','ltx','minimax']);
assert.deepEqual(planned.frameContinuationScenes,[]);
assert.match(planned.scenePrompts[1].prompt,/exact audio window/);
assert.equal(planned.sceneIntelligence[1].directing.music.vocal,true);
assert.deepEqual(planned.scenePrompts.map(x=>x.startSeconds),[0,5,10]);
console.log(JSON.stringify(planned.sceneIntelligence.map(x=>({
 ...x.directing,shot:x.cinematography.size,angle:x.cinematography.angle,movement:x.cinematography.movement,
 blocking:x.blocking.body,edit:x.edit.kind??'cut',extras:x.blocking.extras.map(e=>e.id)
})),null,2));
console.log('PASS: owner production entry point, song-responsive coverage, release feedback, research into prompt, explicit artist choices, separate frame for new angle, timing and routing; no network or new media.');

const reviewed={...directorMemory,motivateReactionShots:true,choreographInteraction:true};
const richer={...analysis,music:{...music,rhythmEvents:[{startSeconds:10,energyChange:'falling',energyBoundary:true}]},guidance:{...guidance,directionMemory:reviewed}};
const story=buildLocalDirection({...draft,productionStyle:'story'},richer,budget).beats;
assert.equal(story[1].cinematography.size,'CU');
assert.equal(story[1].edit.kind,'cutaway');
assert.deepEqual(story[1].blocking.extras.map(x=>x.id),['seated-guest']);
assert.equal(story[1].blocking.start,story[0].blocking.end);
assert.equal(story[2].blocking.start,story[0].blocking.end);
assert.match(story[2].action,/audio-energy boundary begins at song time 10s/);
assert.match(story[2].action,/grounded transfer of weight/);
const sung=buildLocalDirection(draft,richer,budget).beats;
assert.equal(sung[1].singing,true);
assert.equal(sung[1].blocking.extras.length,0);
assert.notEqual(sung[1].edit.kind,'cutaway');
const solitary=buildLocalDirection({...draft,creativeDirection:'Solo. No extras.',productionStyle:'story'},richer,budget).beats;
assert.ok(solitary.every(x=>x.blocking.extras.length===0));
const mildVocals={...richer,beats:[{startSeconds:0,endSeconds:5,vocalActivity:false,vocalCoverage:0},{startSeconds:5,endSeconds:10,vocalActivity:true,vocalCoverage:.42},{startSeconds:10,endSeconds:15,vocalActivity:true,vocalCoverage:.38}]};
assert.deepEqual(buildLocalDirection({...draft,productionStyle:'auto'},mildVocals,budget).beats.map(x=>x.singing),[false,true,false]);
assert.deepEqual(buildLocalDirection({...draft,productionStyle:'story'},mildVocals,budget).beats.map(x=>x.singing),[false,false,false]);
assert.deepEqual(buildLocalDirection({...draft,productionStyle:'auto'},mildVocals,{...budget,hasPerformance:false}).beats.map(x=>x.singing),[false,false,false]);
const unmeasured={...mildVocals,beats:mildVocals.beats.map(x=>({...x,vocalActivity:null,vocalCoverage:null}))};
assert.deepEqual(buildLocalDirection({...draft,productionStyle:'auto'},unmeasured,budget).beats.map(x=>x.singing),[false,false,false]);
