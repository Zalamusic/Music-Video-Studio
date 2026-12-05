import test from 'node:test';
import assert from 'node:assert/strict';
import {planBlocking} from './intelligence/visual-blocking.mjs';
const shots=[{id:'approach',startMs:0,endMs:4200,environmentId:'ramp',policy:{continuityMode:'establish'}},
 {id:'stairs',startMs:4200,endMs:9100,environmentId:'stairs',policy:{continuityMode:'continue'}},
 {id:'cabin',startMs:9100,endMs:15100,environmentId:'cabin',policy:{continuityMode:'continue'}}];
const room=(id,portals)=>({id,bounds:[0,0,10,10],lightKey:id==='cabin'?'warm left window':'blue overcast',portals});
const portal=(id,to,x,y)=>({id,to,x,y});
function layout(){
 return {
  rooms:[room('ramp',[portal('foot','stairs',9,4)]),room('stairs',[portal('foot','ramp',2,2),portal('top','cabin',8,2)]),
   room('cabin',[portal('door','stairs',2,2)])],
  cast:[{id:'lead',role:'lead'},{id:'greeter',role:'background',purpose:'welcome the lead',appearance:'braided hair and burgundy jacket'},
   {id:'steward',role:'background',purpose:'make space for boarding',appearance:'cropped hair and navy trousers'}],
  shots:[
   {id:'approach',environmentId:'ramp',cameraSide:'left',actors:[
    actor('lead',[2,4],[9,4],0,.4,{exit:'foot'}),
    actor('greeter',[2,8],[3,8],0,.4,{activity:'raise a hand',phaseMs:540,eyeline:'lead'}),
    actor('steward',[7,8],[7,6],0,.4,{activity:'clear the walkway',phaseMs:1120})]},
   {id:'stairs',environmentId:'stairs',cameraSide:'left',actors:[actor('lead',[2,2],[8,2],.4,.8,{enter:'foot',exit:'top'})]},
   {id:'cabin',environmentId:'cabin',cameraSide:'left',actors:[actor('lead',[2,2],[4,2],.8,1,{enter:'door'})]},
  ],
 };
}
function actor(id,start,end,startProgress,endProgress,m={}){return {id,start,end,actionId:id==='lead'?'board':'work',startProgress,endProgress,...m};}
const has=(r,code,shotId)=>r.issues.some(x=>x.code===code&&(!shotId||x.shotId===shotId));
test('boarding carries start/end markers and progress across linked environments',()=>{
 const r=planBlocking(shots,layout());
 assert.deepEqual(r.issues,[]);
 assert.deepEqual(r.shots[1].opening.actors[0],{actorId:'lead',position:[2,2],actionId:'board',progress:.4});
 assert.equal(r.shots[1].status,'blocking-checked');
 assert.deepEqual(r.shots[0].roomBounds,[0,0,10,10]);
 assert.match(r.shots[0].backgroundGuidance[0],/welcome the lead/);
});
test('unverified floor plan is not invented and existing extras still receive draft guidance',()=>{
 const r=planBlocking([{...shots[0],policy:{extrasIds:['bg-1']}}]);
 assert.equal(r.shots[0].status,'unverified');
 assert.deepEqual(r.shots[0].opening.actors,[]);
 assert.equal(r.shots[0].roomBounds,null);
 assert.ok(r.shots[0].backgroundGuidance.length);
 assert.ok(has(r,'blocking-layout-missing'));
});
test('blocks an approach being restarted and an unlinked cabin entrance',()=>{
 const input=layout();
 input.shots[2].actors[0].startProgress=.1;
 delete input.shots[2].actors[0].enter;
 const r=planBlocking(shots,input);
 assert.ok(has(r,'action-restarted','cabin'));
 assert.ok(has(r,'unlinked-room-transition','cabin'));
 assert.equal(r.shots[2].status,'blocked');
});
test('separately checks light, screen direction and matching marks within a room',()=>{
 const input=layout();
 input.shots[1]={id:'stairs',environmentId:'ramp',cameraSide:'right',lightKey:'bright front sunlight',
  actors:[actor('lead',[3,4],[4,4],.4,.8)]};
 const same=[shots[0],{...shots[1],environmentId:'ramp'}];
 const r=planBlocking(same,input);
 for(const code of ['screen-direction-axis-crossing','lighting-jump','position-reset-between-shots'])assert.ok(has(r,code,'stairs'));
 const approved=[shots[0],{...same[1],policy:{continuityMode:'approved-change'}}];
 input.shots[1].ellipsisReason='Story-authorized flash-forward';
 assert.ok(!has(planBlocking(approved,input),'position-reset-between-shots','stairs'));
});
test('flags continuous actor collision, walker clipping furniture, and invalid room bounds',()=>{
 const input=layout();
 input.rooms[0].objects=[{id:'crate',rect:[6,3,6.2,5]}];
 input.shots[0].actors[1]=actor('greeter',[5,2],[5,20],0,.4,{activity:'cross',phaseMs:700});
 input.shots[0].actors[2]=actor('steward',[9,4],[2,4],0,.4,{activity:'walk away',phaseMs:800});
 const r=planBlocking(shots,input);
 for(const code of ['actor-path-collision','object-path-intersection','path-outside-room'])assert.ok(has(r,code,'approach'));
});
test('duplicate cast and synchronized background loops are not passed unremarked',()=>{
 const input=layout();
 input.cast[1].appearance=input.cast[2].appearance;
 input.shots[0].actors[1].activity=input.shots[0].actors[2].activity;
 input.shots[0].actors[1].phaseMs=input.shots[0].actors[2].phaseMs;
 input.shots[0].actors[1].eyeline='camera';
 input.shots[0].actors.push(input.shots[0].actors[0]);
 const r=planBlocking(shots,input);
 for(const code of ['duplicate-actor','unmotivated-camera-stare','lookalike-background-appearance','synchronized-background-loop'])assert.ok(has(r,code,'approach'));
});
test('intentional matched actor contact is not treated as an accidental collision',()=>{
 const input=layout();
 const lead=input.shots[0].actors[0],listener=input.shots[0].actors[1];
 listener.end=[9,4];
 listener.approvedActorContacts=['lead'];
 lead.approvedActorContacts=['greeter'];
 assert.ok(!planBlocking(shots,input).issues.some(i=>i.code==='actor-path-collision'&&i.actorIds.includes('greeter')&&i.actorIds.includes('lead')));
 lead.approvedActorContacts=[];
 assert.ok(planBlocking(shots,input).issues.some(i=>i.code==='actor-path-collision'&&i.actorIds.includes('greeter')&&i.actorIds.includes('lead')));
});
test('locks environment even with missing geometry and flags omitted action in a continuous cut',()=>{
 const input=layout();
 input.shots[1].actors[0].startProgress=.65;
 assert.ok(has(planBlocking(shots,input),'action-progress-skipped','stairs'));
 input.shots[1].environmentId='unapproved';
 input.rooms.splice(1,1);
 const r=planBlocking(shots,input);
 assert.ok(has(r,'locked-environment-mismatch','stairs'));
 assert.equal(r.shots[1].status,'blocked');
});
