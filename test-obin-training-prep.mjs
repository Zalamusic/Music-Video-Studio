import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareTraining} from './scripts/obin-prepare-training.mjs';
import {buildLocalDirection} from './customer-direct-production.mjs';
function reviewed(id,songGroup,split){
 const d={id,title:'City Lights',genre:'soul',vibe:'quiet',durationSeconds:10,format:'vertical',creativeDirectionMode:'obin',productionStyle:'story'};
 const t=[0,5].map((startSeconds,i)=>({startSeconds,endSeconds:startSeconds+5,intensity:i?'medium':'low',energyChange:i?'falling':'rising'}));
 const a={draftId:id,music:{durationSeconds:10,scenes:t,analysis:{}},guidance:{genre:{value:'soul'}},beats:t.map(x=>({...x,vocalActivity:false}))};
 const approvedBeats=buildLocalDirection(d,a,{hasPerformance:false}).beats;
 return {id,songGroup,split,rightsCleared:true,trainingRights:true,verifiedBy:'owner-review',brief:{genre:d.genre,mood:d.vibe,goal:'Tell the story in one room.',format:d.format,creativeDirectionMode:d.creativeDirectionMode,productionStyle:d.productionStyle,timeline:[0,5].map(startSeconds=>({startSeconds,energy:'low',allowSinging:false}))},approvedBeats};
}
const train=reviewed('row-one','song-one','train'),val=reviewed('row-two','song-two','validation'),min={minimumTrain:1,minimumValidation:1};
test('exports text JSONL only from explicit human-reviewed rows, excludes irrelevant fields',()=>{
 const result=prepareTraining([{...train,customerEmail:'excluded@example.com',songPath:'/app/private.wav'},val],min);
 assert.equal(result.train[0].messages.length,3);
 assert.ok(!JSON.stringify(result).includes('excluded@example.com'));assert.ok(!JSON.stringify(result).includes('/app/private.wav'));
 assert.throws(()=>prepareTraining([train,val]),/Need at least 50/);
});
test('rejects song leak, unapproved rows, and retained Baddie case',()=>{
 assert.throws(()=>prepareTraining([train,{...val,songGroup:train.songGroup}],min),/song-group leakage/);
 assert.throws(()=>prepareTraining([{...train,trainingRights:false},val],min),/training rights/);
 assert.throws(()=>prepareTraining([{...train,songGroup:'baddie-holdout'},val],min),/reserved acceptance/);
});
