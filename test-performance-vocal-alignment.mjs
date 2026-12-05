import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {copyFile,mkdtemp,rm,realpath,stat,writeFile} from 'node:fs/promises';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createPerformanceVocals,validatePerformanceAudio} from './customer-performance-vocals.mjs';
import {verifyVocalReconstruction,verifyVocalSampleGrid,withSeparatedVocals} from './customer-vocal-separation.mjs';
const exec=promisify(execFile);
const ff=(...a)=>exec('ffmpeg',['-nostdin','-v','error',...a]);
const newRoot=async t=>{const root=await mkdtemp(path.join(tmpdir(),'obin-vocal-verify-'));t.after(()=>rm(root,{recursive:true,force:true}));return root;};

test('zero-offset check rejects a jointly shifted isolated and backing output even when durations match',()=>{
 const n=16000;
 const accompaniment=new Float32Array(n),vocal=new Float32Array(n),mix=new Float32Array(n);
 let seed=64;
 for(let i=0;i<n;i++){
  seed=(1664525*seed+1013904223)>>>0;
  vocal[i]=Math.sin(i*.127)*.25;accompaniment[i]=((seed>>>8)/0xffffff-.5)*.8;mix[i]=vocal[i]+accompaniment[i];
 }
 assert.equal(verifyVocalReconstruction(mix,vocal,accompaniment).bestOffsetEstimateMs,0);
 const shift=8,lateVocal=new Float32Array(n),lateBacking=new Float32Array(n);
 lateVocal.set(vocal.subarray(0,n-shift),shift);lateBacking.set(accompaniment.subarray(0,n-shift),shift);
 assert.throws(()=>verifyVocalReconstruction(mix,lateVocal,lateBacking),/timing/);
});

test('stereo sample-grid validation rejects wrong length and mono; pinned Demucs cannot download automatically',async t=>{
 const root=await newRoot(t), file=path.join(root,'tone.wav'),mono=path.join(root,'mono.wav');
 await ff('-f','lavfi','-i','sine=frequency=433:sample_rate=44100:d=10','-ac','2','-c:a','pcm_f32le',file);
 await ff('-i',file,'-ac','1',mono);
 assert.equal((await verifyVocalSampleGrid(file,{durationSeconds:10})).sampleCount,441000);
 await assert.rejects(()=>verifyVocalSampleGrid(file,{durationSeconds:11}),/sample-grid duration mismatch/);
 await assert.rejects(()=>verifyVocalSampleGrid(mono,{durationSeconds:10}),/sample-grid duration mismatch/);
 await assert.rejects(()=>withSeparatedVocals({root,songPath:file,durationSeconds:10,env:{PATH:process.env.PATH}},()=>assert.fail('no model')),/model download is not allowed/);
});

test('cache reopens only for the original source and refuses unchecked or modified stems in strict mode',async t=>{
 const root=await newRoot(t),file=path.join(root,'original.wav'),vocal=path.join(root,'fake-vocal.wav');
 await ff('-f','lavfi','-i','sine=frequency=440:sample_rate=44100:d=10','-ac','2','-c:a','pcm_f32le',file);
 await ff('-f','lavfi','-i','sine=frequency=330:sample_rate=44100:d=10','-ac','2','-c:a','pcm_f32le',vocal);
 const draft={id:randomUUID(),songPath:file,durationSeconds:10,productionStyle:'hybrid'};
 const stem=await createPerformanceVocals({root,separate:async(o,use)=>use(vocal,{intervals:[]}),transcribe:async()=>null})(draft);
 assert.equal(stem.alignment,null);
 assert.equal((await stat(stem.audioPath)).mode&0o777,0o600);
 const restart=createPerformanceVocals({root,separate:async()=>assert.fail('verified cache should recover'),transcribe:async()=>null});
 assert.equal((await restart(draft)).stemFingerprint,stem.stemFingerprint);
 await assert.rejects(()=>validatePerformanceAudio(stem.audioPath,{root,expectedSha256:stem.stemFingerprint,durationSeconds:10,requireAligned:true}),
  /did not pass independent local alignment/);
 await writeFile(stem.audioPath,'fixtures never promote themselves');
 await assert.rejects(()=>restart(draft),/media|stem changed/);
});

const qualification=process.env.CUTLOOPZ_CPU_VOCAL_QUALIFICATION_FILE;
test('authorized actual local soundtrack runs pinned CPU Demucs and strict restarted cache validation',{
 skip:qualification?false:'operator must select the approved private local qualification file',timeout:300000
},async t=>{
 const root=await newRoot(t),durationSeconds=Number(process.env.CUTLOOPZ_CPU_VOCAL_QUALIFICATION_SECONDS??60);
 const source=await realpath(qualification),songPath=path.join(root,'score');
 await copyFile(source,songPath);
 const draft={id:randomUUID(),songPath,durationSeconds,productionStyle:'hybrid'};
 const start=Date.now();
 const result=await createPerformanceVocals({root,transcribe:async()=>null})(draft);
 assert.equal(result.alignment.status,'zero-offset-verified');
 assert.equal(result.privateAudioTransferred,false);
 assert.equal(result.performanceReviewed,false);
 assert.equal(result.alignment.sampleCount,durationSeconds*44100);
 assert.equal(await validatePerformanceAudio(result.audioPath,{root,expectedSha256:result.stemFingerprint,durationSeconds,requireAligned:true}),result.audioPath);
 const after=await createPerformanceVocals({root,transcribe:async()=>null,separate:async()=>assert.fail('same inspected cache expected')})(draft);
 assert.equal(after.stemFingerprint,result.stemFingerprint);
 t.diagnostic(JSON.stringify({durationSeconds,model:result.model,alignment:result.alignment,activityIntervals:result.intervals.length,
  wallMs:Date.now()-start,performanceReviewed:false,privateAudioTransferred:false}));
});
