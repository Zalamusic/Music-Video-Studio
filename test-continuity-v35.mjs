import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {extractContinuityFrame} from './customer-continuity-frame.mjs';
const root=await mkdtemp(path.join(tmpdir(),'cl35-'));
try{
 const source=path.join(root,'shot.mp4');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=128x128:r=24:d=1','-c:v','libx264',source]);
 const args={root,source,orderId:'a',sourceOrderId:'a',sceneIndex:1,sourceSceneIndex:0,approved:true};
 const r=await extractContinuityFrame(args);assert.equal(r.approved,false);assert.equal(r.reviewRequired,true);assert.equal(r.sceneIndex,1);
 await assert.rejects(extractContinuityFrame({...args,sourceOrderId:'b'}));
 await assert.rejects(extractContinuityFrame({...args,sceneIndex:2}));
 await assert.rejects(extractContinuityFrame({...args,approved:false}));
 console.log('6 assertions passed');
}finally{await rm(root,{recursive:true,force:true});}
