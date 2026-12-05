import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {musicPlanSchema} from './intelligence/ocme-music-planning.mjs';

const lead={id:'lead',role:'lead'};
const extraA={id:'reader',role:'background',purpose:'Finish studying the note',appearance:'short hair'};
const extraB={id:'host',role:'background',purpose:'Notice the arriving guest',appearance:'dark coat'};
const room={id:'hall',bounds:[0,0,12,9],lightKey:'left-window'};
const shot=(id,actors,interactionCues=[])=>({id,environmentId:'hall',cameraSide:'left',actors,interactionCues});
const mark=(id,start,end,extra={})=>({id,start,end,...extra});
const id='scene-1';
const has=(r,code)=>r.review.issues.some(x=>x.code===code);
async function staging(cb){
 const root=await realpath(await mkdtemp(join(tmpdir(),'locked-blocking-stage-')));
 try{
  const songPath=join(root,'song.wav'),photoPath=join(root,'artist.png');
  const run=(...args)=>{const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
  run('-f','lavfi','-i','sine=frequency=110:sample_rate=22050:duration=13',songPath);
  run('-f','lavfi','-i','color=c=blue:s=96x128','-frames:v','1','-threads','1',photoPath);
  const order={id:'blocking-stage',renderBudgetUSD:7,plan:{songPath,photoPath,durationSeconds:13,format:'vertical',productionStyle:'story',
   creativeDirection:'Keep the approved identities and original room. Preserve the exact soundtrack. Keep the camera static.'}};
  const planner=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.5},maximumUSD:8},
   fetchImpl:()=>{assert.fail('No external calls allowed');}});
  return await cb(planner,order);
 }finally{await rm(root,{recursive:true,force:true});}
}
const extrasControls={extrasIds:['reader','host'],scenePolicy:{'scene-1':{extrasIds:['reader','host']}}};
function dialogue(){
 const actors=[mark('reader',[2,2],[2,2],{activity:'Fold the note',eyeline:'note',phaseMs:500,actionEndMs:1300}),
  mark('host',[6,2],[6,2],{activity:'Turn to the reader',eyeline:'reader',phaseMs:900,actionEndMs:1800})];
 const cue={id:'arrival-reaction',actorId:'reader',partnerId:'host',kind:'exchange-look',atMs:850,responseMs:1100};
 return {layout:{rooms:[room],cast:[extraA,extraB],shots:[shot(id,actors,[cue])]}};
}

test('approved background goals, separate cue timing, response and existing marks become bounded planning guidance',()=>staging(async(planner,order)=>{
 const r=await planner.previewOacaa({order,controls:extrasControls,visual:dialogue()});
 assert.equal(r.status,'owner-review-required',JSON.stringify(r.review.issues));
 const s=r.preview.plan.scenes[0], d=r.preview.visual.board[0].blockingDirection;
 assert.equal(d.coverage,'establish-approved-interaction');
 assert.equal(d.renderMeasured,false);
 assert.equal(d.generationAllowed,false);
 assert.equal(r.dispatchAllowed,false);
 assert.equal(d.interactions[0].responseMs,1100);
 assert.equal(d.roles[1].actionEndMs,1800);
 assert.match(s.extras[0].purpose,/Fold the note/);
 assert.match(s.extras[0].purpose,/850 ms/);
 assert.match(s.extras[1].purpose,/1100 ms/);
 assert.match(s.extras[1].purpose,/Path 6, 2 to 6, 2/);
 assert.match(s.enginePrompt,/Keep approved background roles varied and independently paced/);
 assert.ok(s.enginePrompt.startsWith(order.plan.creativeDirection+'\n\n'));
 assert.notEqual(s.extras[0].purpose,s.extras[1].purpose);
 assert.ok(r.contract.soundtrack.preserve);
}));

test('checks exact approved time and holds imported rewrites rather than sending a new background role purpose',()=>staging(async(planner,order)=>{
 const visual=dialogue();
 const safe=await planner.previewOacaa({order,controls:extrasControls,visual});
 const fields=Object.keys(musicPlanSchema.properties.scenes.items.properties);
 const candidate={scenes:safe.preview.plan.scenes.map(s=>Object.fromEntries(fields.map(k=>[k,k==='edit'?{transition:s.edit.transition,durationMs:s.edit.durationMs}:s[k]])))};
 candidate.scenes[0].extras=candidate.scenes[0].extras.map(x=>({...x,purpose:'Synchronize both performers with the artist.'}));
 const blocked=await planner.previewOacaa({order,controls:extrasControls,visual,candidate});
 assert.equal(blocked.status,'blocked');
 assert.ok(has(blocked,'director-changed-approved-background-cue'));
 delete visual.layout.shots[0].actors[0].phaseMs;
 const missing=await planner.previewOacaa({order,controls:extrasControls,visual});
 assert.ok(has(missing,'background-role-lacks-approved-independent-direction'));
 assert.equal(missing.status,'blocked');
}));

test('timed path crossing is held even when straight normalized paths would be clear',()=>staging(async(planner,order)=>{
 const v=dialogue();v.layout.shots[0].interactionCues=[];
 v.layout.shots[0].actors=[
  mark('reader',[1,3],[5,3],{activity:'Walk across the room',phaseMs:0,actionEndMs:2000}),
  mark('host',[3,2],[3,6],{activity:'Approach the other end',phaseMs:500,actionEndMs:2500}),
 ];
 const r=await planner.previewOacaa({order,controls:extrasControls,visual:v});
 assert.equal(r.status,'blocked');
 assert.ok(has(r,'timed-actor-path-conflict'));
 assert.ok(!has(r,'actor-path-collision'));
 assert.equal(r.preview.visual.board[0].blockingDirection.roles[0].pathVerifiedByPlan,false);
}));

test('unsupported contact or missing offscreen partner cannot be baked into background behavior',()=>staging(async(planner,order)=>{
 const v=dialogue();
 v.layout.shots[0].interactionCues[0].kind='approved-contact';
 const blocked=await planner.previewOacaa({order,controls:extrasControls,visual:v});
 assert.equal(blocked.status,'blocked');
 assert.ok(has(blocked,'approved-contact-geography-or-authorization-mismatch'));
 assert.equal(blocked.preview.visual.board[0].blockingDirection.interactions.length,0);
 v.layout.shots[0].interactionCues[0].partnerId='someone-else';
 const absent=await planner.previewOacaa({order,controls:extrasControls,visual:v});
 assert.ok(has(absent,'invalid-approved-interaction-cue'));
}));

test('continuation follows prior pose, phase and axis with stable untouched score; restarting action is refused',()=>staging(async(planner,order)=>{
 const controls={scenePolicy:{'scene-2':{continuityMode:'continue'}}};
 const visual={
  canon:{characters:[lead],shots:[{id,cast:[{characterId:'lead'}]},{id:'scene-2',cast:[{characterId:'lead'}]}]},
  layout:{rooms:[room],cast:[lead],shots:[
   shot(id,[mark('lead',[1,3],[3,3],{actionId:'cross-stage',startProgress:0,endProgress:.5})]),
   shot('scene-2',[mark('lead',[3,3],[5,3],{actionId:'cross-stage',startProgress:.5,endProgress:1})]),
  ]}};
 const r=await planner.previewOacaa({order,controls,visual});
 assert.equal(r.status,'owner-review-required');
 const b=r.preview.visual.board[1], s=r.preview.plan.scenes[1];
 assert.equal(b.blockingDirection.coverage,'continue-same-axis');
 assert.equal(b.blockingDirection.continuation,'approved-marks-across-cut');
 assert.equal(b.blockingDirection.continuesFrom,id);
 assert.equal(b.blockingDirection.lead.openProgress,.5);
 assert.match(s.entrance,/prior closing pose, axis and action phase/);
 assert.match(s.enginePrompt,/Do not reset or replay/);
 assert.deepEqual(r.contract.soundtrack,{startMs:0,endMs:13000,preserve:true});
 visual.layout.shots[1].actors[0].startProgress=.1;
 const restarted=await planner.previewOacaa({order,controls,visual});
 assert.equal(restarted.status,'blocked');
 assert.ok(has(restarted,'action-restarted'));
 assert.equal(restarted.preview.visual.board[1].blockingDirection.continuation,'continuation-needs-floor-mark-review');
}));

test('brief bilateral contact is preserved only within its approved beat and grounded object marks',()=>staging(async(planner,order)=>{
 const v=dialogue();
 v.layout.rooms=[{...room,objects:[{id:'letter-table',rect:[9,6,10,7]}]}];
 v.layout.shots[0].actors=[
  mark('reader',[4,4],[4,4],{activity:'Offer the object',phaseMs:0,actionEndMs:2000,
   approvedActorContacts:['host'],approvedObjectContacts:['letter-table']}),
  mark('host',[6,4],[3,4],{activity:'Acknowledge and pass',phaseMs:1000,actionEndMs:1600,
   approvedActorContacts:['reader'],approvedObjectContacts:['letter-table']}),
 ];
 const cue={id:'greeting',actorId:'reader',partnerId:'host',kind:'approved-contact',atMs:1360,responseMs:1460};
 v.layout.shots[0].interactionCues=[cue];
 const r=await planner.previewOacaa({order,controls:extrasControls,visual:v});
 assert.equal(r.status,'owner-review-required',JSON.stringify(r.review.issues));
 assert.equal(r.preview.visual.board[0].blockingDirection.interactions[0].kind,'approved-contact');
 v.layout.shots[0].interactionCues=[{...cue,kind:'hand-off',objectId:'letter-table'}];
 const blocked=await planner.previewOacaa({order,controls:extrasControls,visual:v});
 assert.equal(blocked.status,'blocked');
 assert.ok(has(blocked,'approved-contact-geography-or-authorization-mismatch'));
}));
