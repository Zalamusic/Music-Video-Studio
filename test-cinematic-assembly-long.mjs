// Offline release check. Kept separate from the fast suite because it encodes
// and decodes the full six-minute limit at the real product resolution.
import assert from 'node:assert/strict';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createAssembly} from './customer-assembly.mjs';
const root=await fs.mkdtemp('/tmp/long-cinematic-');
try {
 const src=path.join(root,'scene.mp4'),music=path.join(root,'bass-and-breaks.mp3');
 const ff=args=>execFileSync('ffmpeg',['-nostdin','-v','error','-y',...args]);
 ff(['-f','lavfi','-i','color=c=navy:s=144x256:r=24:d=5','-threads','2','-c:v','libx264',src]);
 // At 64.8 seconds the composition is deliberately silent. Other checks
 // should still detect exact original bass at 46Hz and its 104Hz overtone.
 ff(['-f','lavfi','-i',"aevalsrc=if(between(t\\,64\\,66)\\,0\\,0.13*sin(2*PI*46*t)+0.03*sin(2*PI*104*t)):d=360",
  '-ac','2','-codec:a','libmp3lame','-q:a','0',music]);
 const job={id:randomUUID(),status:'ready',durationSeconds:360,format:'vertical',songPath:music,
  clips:Array.from({length:72},(_,i)=>({number:i+1,status:'ready',pilotId:'fixture',startSeconds:i*5,durationSeconds:5,
   intelligence:{singing:false,edit:{entry:'cut',exit:'cut',beatCutFrames:i===0?0:i%2?2:-2}}}))};
 const start=Date.now();
 const result=await createAssembly({root,adapter:{download:(_,out)=>fs.copyFile(src,out)}})(job);
 const report=JSON.parse(await fs.readFile(result.reportPath));
 assert.equal(report.technical.frames,8640);
 assert.equal(report.technical.fullDecode,true);
 assert.equal(report.technical.soundtrack.quiet,1);
 assert.equal(report.technical.soundtrack.compared,3);
 assert.equal(report.technical.soundtrack.status,'matched-at-sampled-times');
 assert.equal(report.technical.pictureSignals.freeze[0].start,0);
 assert.equal(report.creative.finalEditorialQuality,'not-assessed');
 assert.equal(report.scenes.length,72);
 console.log(`72 inputs, 8640 frames, 360 seconds, intentional silent window + original sub bass, static signal advisory only; real render/decode took ${((Date.now()-start)/1000).toFixed(1)}s. No remote calls.`);
}finally{await fs.rm(root,{recursive:true,force:true});}
