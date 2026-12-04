import assert from 'node:assert/strict';
import {test} from 'node:test';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';
const prices={kling:.53,minimax:.46,ltx:.51};
const beat={action:'quiet close-up',singing:false,blocking:{}};
const models={minimax:'minimax/h3-max/reference-to-video',kling:'fal-ai/kling-video/v3/standard/image-to-video'};
const reviews=Object.entries(models).flatMap(([engine,endpoint])=>Array.from({length:3},(_,i)=>({
 engine,endpoint,renderId:engine+'-run-'+i,verifiedBy:'owner-review',format:'vertical',task:'narrative',
 scores:Object.fromEntries(['motion','identity','camera','interaction','environment','reliability'].map(k=>[k,engine==='kling'?5:1]))
})));
test('quality evidence can choose between compatible models only when reviewed and task matched',()=>{
 assert.equal(routeManagedBeat(beat,prices).engine,'minimax');
 const selected=routeManagedBeat(beat,prices,{reviews,format:'vertical'});
 assert.equal(selected.engine,'kling');
 assert.equal(selected.routing.evidence,'matched-owner-reviews');
 assert.equal(routeManagedBeat(beat,prices,{reviews,format:'landscape'}).engine,'minimax');
 assert.equal(routeManagedBeat(beat,prices,{reviews:reviews.map(r=>({...r,renderId:r.engine+'-duplicate'})),format:'vertical'}).engine,'minimax');
 assert.equal(routeManagedBeat({...beat,singing:true},prices,{reviews,format:'vertical'}).engine,'ltx');
 assert.equal(routeManagedBeat(beat,{minimax:.46},{reviews,format:'vertical'}).engine,'minimax');
});
