import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {loadProviderImage} from './customer-provider-image.mjs';
const root=await mkdtemp(path.join(tmpdir(),'provider-still-'));
try{
 const picture=path.join(root,'owned-reference');
 execFileSync('ffmpeg',['-nostdin','-v','error','-filter_threads','1','-f','lavfi','-i','color=blue:s=1640x2000','-frames:v','1','-threads','1','-c:v','png','-f','image2',picture]);
 const image=await loadProviderImage(picture);
 assert.equal(image.type,'image/jpeg');
 const streamed=Buffer.from(await image.arrayBuffer());
 const {streams:[shape]}=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height','-of','json','pipe:0'],{input:streamed,encoding:'utf8'}));
 assert.equal(shape.height,1024);assert.ok(Math.abs(shape.width-1640/2000*1024)<2);
 console.log('PASS provider-input bounding: 1640×2000 owned still normalized to a 1024 px long edge. No network or video output.');
}finally{await rm(root,{recursive:true,force:true});}
