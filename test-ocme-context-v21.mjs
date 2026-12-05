import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildContextV21,contextualIntentV21} from './intelligence/ocme-v2/context-v21.mjs';
import {interpretIntent} from './intelligence/ocme-v2/director.mjs';
const fixture=(a,b,c,carry1=true,carry2=true)=>({
 durationSeconds:15,
 scenePrompts:[a,b,c].map((prompt,i)=>({startSeconds:i*5,prompt})),
 clips:[false,carry1,carry2].map((frameContinuation,i)=>({number:i+1, startSeconds:i*5, durationSeconds:5,frameContinuation})),
});
function assess(job,index,brief='',opts={}) {
 const contextV21=buildContextV21(job,index),shotText=job.scenePrompts[index].prompt;
 const context={contextV21,brief,shotText,singing:false,hasRequestedExtras:true,...opts};
 return {contextV21,...contextualIntentV21(context,interpretIntent(context))};
}
test('approved neighbors carry state but never copy private neighboring prose',()=>{
 const job=fixture('Keep the same wardrobe. The secret handle is OMIT_NEIGHBOR.','Without another entrance, she turns.','She rests.');
 const r=assess(job,1);
 assert.deepEqual(r.contextV21.incomingState,['wardrobe']);
 assert.equal(r.contextV21.continuityFrom,1);
 assert.equal(r.contextV21.continuityTo,3);
 assert.ok(r.intent.exclude.includes('entrance'));
 assert.ok(r.intent.locks.includes('wardrobe'));
 assert.ok(!JSON.stringify(r).includes('OMIT_NEIGHBOR'));
 assert.ok(r.executionNotes.some(n=>n.includes('preceding approved end state')));
 assert.ok(r.executionNotes.some(n=>n.includes('next approved continuation')));
});
test('intentional timeline change and explicit next-shot change do not inherit a continuity beat',()=>{
 const r=assess(fixture('Retain the outfit.','Intentional flashback: new wardrobe at the party.','Cut to a different setting.'),1);
 assert.equal(r.contextV21.continuityFrom,null);
 assert.equal(r.contextV21.continuityTo,null);
 assert.deepEqual(r.contextV21.plannedChange,['wardrobe']);
 assert.ok(r.blockedKernels.includes('continuity'));
 assert.ok(r.intent.locks.includes('wardrobe'));
 assert.ok(!r.intent.weights.carry);
 assert.ok(r.executionNotes.every(n=>!n.includes('preceding approved end')));
});
test('negated transition does not become an intentional change',()=>{
 const r=assess(fixture('She watches.','No flashback. She turns.','She rests.'),1);
 assert.equal(r.contextV21.intentionalChange,false);
 assert.equal(r.contextV21.continuityFrom,1);
 assert.ok(r.executionNotes.some(n=>n.includes('preceding approved end')));
});
test('obvious state conflicts request review without additive prose',()=>{
 const r=assess(fixture('She watches.','She changes into a new outfit.','She rests.'),1,'Keep wardrobe unchanged.');
 assert.equal(r.needsIntentReview,true);
 assert.deepEqual(r.executionNotes,[]);
});
test('local cast, singing and camera negatives do not bleed into nearby shots',()=>{
 const job=fixture('Crowd greets the performers.','No extra background people; without visible singing; do not pan.','Crowd greets the performers.');
 const r=assess(job,1,'',{singing:true});
 for(const cue of ['group','duet','singing','tracking','handheld'])assert.ok(r.intent.exclude.includes(cue));
 assert.ok(r.blockedKernels.includes('performance')&&r.blockedKernels.includes('ensemble'));
 assert.ok(!assess(job,2).blockedKernels.includes('ensemble'));
});
test('a gap or absent approval cannot fabricate continuity',()=>{
 const job=fixture('She watches.','She turns.','She rests.',true,false);
 job.clips[0].durationSeconds=4;
 const r=assess(job,1);
 assert.equal(r.contextV21.continuityFrom,null);
 assert.equal(r.contextV21.continuityTo,null);
 assert.equal(r.contextApplied,false);
 assert.deepEqual(r.executionNotes,[]);
 assert.equal(buildContextV21(job,-1),null);
});

test('an affirmed flashback after a negated choice is recognized independently',()=>{
 const r=assess(fixture('She watches.','No flashback of the lobby, but add a flashback of the hall.','She rests.'),1);
 assert.equal(r.contextV21.intentionalChange,true);
 assert.equal(r.contextV21.continuityFrom,null);
});
