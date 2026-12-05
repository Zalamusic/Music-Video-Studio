import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {runLocalArtistLipSync} from './intelligence/oacaa/local-artist-lipsync.mjs';

test('tightly scoped local mouth-only correction preserves every other decoded pixel and soundtrack packets',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'obin-lip-local-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const input=root+'/source.mp4',corrected=root+'/candidate.mp4',output=root+'/review.mp4';
 const ff=(...a)=>execFileSync('ffmpeg',['-nostdin','-v','error',...a]);
 ff('-f','lavfi','-i','testsrc2=size=96x64:rate=24:duration=2',
 '-f','lavfi','-i','sine=frequency=440:duration=2','-map','0:v','-map','1:a','-c:v','libx264','-c:a','aac',input);
 ff('-f','lavfi','-i','color=c=green:size=48x48:rate=24:d=1','-c:v','libx264',corrected);
 const src=async path=>({path,sha256:createHash('sha256').update(await readFile(path)).digest('hex')});
 const request={root,source:await src(input),candidate:await src(corrected),output,approvalHandle:'independent',
  window:{startFrame:12,endFrame:36,artistCrop:{x:8,y:4,w:48,h:48},mouthRect:{x:16,y:24,w:16,h:12},
   reviewedLeadOnly:true,noOccludingFaces:true,verifiedAlignedPerformance:true,reviewDigest:'d'.repeat(64)}};
 await assert.rejects(runLocalArtistLipSync({...request,authorize:()=>false}),/exact independent/);
 await assert.rejects(runLocalArtistLipSync({...request,authorize:()=>true,window:{...request.window,noOccludingFaces:false}}),/artist-scope/);
 const report=await runLocalArtistLipSync({...request,authorize:(handle,d)=>handle==='independent'&&/^[a-f0-9]{64}$/.test(d)});
 assert.equal(report.status,'verified-local-artist-only-composite');
 assert.equal(report.externalCalls,0);
 assert.equal(report.backgroundAndNonmouthPixelsUnchanged,true);
 assert.equal(report.originalSoundtrackPacketsAndTimingUnchanged,true);
 assert.equal(report.readyForCinemaDelivery,false);
 assert.equal(report.qualityStatus,'visual-and-singing-review-required');
 assert.equal(report.frames,48);assert.ok(report.changedMouthFrames>=20&&report.changedMouthFrames<=22);
 assert.equal((await src(output)).sha256,report.outputSha256);
 await assert.rejects(runLocalArtistLipSync({...request,authorize:()=>true}),/new output/);
});
