import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {collectMediaEvidence} from './intelligence/oacaa/media-evidence.mjs';
import {analyzeFilmAudio,summarizeFilmAudio,summarizeIsolatedVocalTiming} from './intelligence/oacaa/film-audio-analysis.mjs';
test('compares observed cut proximity without inferring intent and discards lyrics',()=>{
 const beats=Array.from({length:16},(_,i)=>i*500);
 const score={durationMs:8000,rhythm:{tempoBpm:120,beatMs:beats,downbeatCandidatesMs:[0,2000,4000,6000]},sections:[{startMs:0,endMs:8000,label:'untrusted prose'}],vocals:{transcript:'do not keep'}};
 const report=summarizeFilmAudio(score,{cutsMs:beats.slice(1)});
 assert.equal(report.cutTiming.beats.matchFraction,1);
 assert.ok(report.cutTiming.beats.shiftedBaselineMean<1);
 assert.match(report.cutTiming.beats.limitation,/does not establish/);
 assert.equal(report.cutTiming.downbeats.status,'insufficient-samples');
 assert.equal(report.vocals.intervals.length,0);
 assert.equal(report.sections[0].label,'section');
 assert.throws(()=>summarizeFilmAudio(score,{authorizedVocalCues:{authorized:false}}),/Authorized/);
 const reviewed=summarizeFilmAudio(score,{authorizedVocalCues:{authorized:true,aligned:true,source:'isolated-vocal-reviewed',intervals:[{startMs:100,endMs:200,confidence:.9,text:'private words'}]}});
 assert.deepEqual(reviewed.vocals.intervals,[{startMs:100,endMs:200,confidence:.9}]);
 assert.ok(!JSON.stringify(reviewed).includes('lyrics'));
 assert.equal(summarizeFilmAudio(score,{offsetMs:250}).rhythm.beatMs[0],250);
});
test('decodes previous approved local audiovisual asset and rejects fingerprint mismatch',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'film-audio-test-')); t.after(()=>rm(root,{recursive:true,force:true}));
 const file=path.join(root,'study.mp4');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=64x64:r=24:d=4','-f','lavfi','-i','sine=frequency=440:duration=4','-c:v','libx264','-c:a','aac','-shortest',file]);
 const asset={id:'authorized-study',kind:'video',path:file,expectedSha256:createHash('sha256').update(await readFile(file)).digest('hex')};
 const evidence=await collectMediaEvidence({root,assets:[asset]});
 await assert.rejects(()=>analyzeFilmAudio({root,asset:{...asset,expectedSha256:'0'.repeat(64)},evidence}),/approved media/);
 const report=await analyzeFilmAudio({root,asset,evidence,cutsMs:[1000,2000,3000]});
 assert.equal(report.status,'analyzed-local-track');
 assert.equal(report.vocals.status,'unavailable-no-authorized-aligned-cues');
 const stem=path.join(root,'vocal.wav');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=4',stem]);
 const isolated={id:'approved-vocal',kind:'audio',path:stem,expectedSha256:createHash('sha256').update(await readFile(stem)).digest('hex')};
 const vocalEvidence=await collectMediaEvidence({root,assets:[isolated]});
 const request={root,asset,evidence,authorizedIsolatedVocal:{asset:isolated,evidence:vocalEvidence,authorized:true,aligned:true}};
 await assert.rejects(analyzeFilmAudio({...request,authorizedIsolatedVocal:{...request.authorizedIsolatedVocal,aligned:false}}),/aligned isolated/);
 const isolatedReport=await analyzeFilmAudio(request);
 assert.equal(isolatedReport.status,'analyzed-local-track');
 assert.equal(isolatedReport.vocals.status,'unavailable-local-word-estimates');
 assert.equal(isolatedReport.vocals.fallback,'use-isolated-vocal-activity-only');
 assert.equal(isolatedReport.vocals.activity.status,'observed-isolated-stem-activity');
 assert.ok(isolatedReport.vocals.activity.intervals[0].endMs>3800);
 const reviewedWordTimes={schemaVersion:1,reviewed:true,sourceSha256:asset.expectedSha256,vocalSha256:isolated.expectedSha256,
  reviewDigest:'c'.repeat(64),intervals:[{startMs:200,endMs:390},{startMs:500,endMs:900}]};
 const calibrated=await analyzeFilmAudio({...request,authorizedIsolatedVocal:{...request.authorizedIsolatedVocal,reviewedWordTimes}});
 assert.equal(calibrated.vocals.reviewedWordTimes.status,'reviewed-word-times-supported-by-stem');
 assert.equal(calibrated.vocals.reviewedWordTimes.diagnostics.status,'insufficient-independent-word-comparison');
 assert.deepEqual(calibrated.vocals.reviewedWordTimes.intervals,reviewedWordTimes.intervals);
 await assert.rejects(analyzeFilmAudio({...request,authorizedIsolatedVocal:{...request.authorizedIsolatedVocal,
  reviewedWordTimes:{...reviewedWordTimes,vocalSha256:'a'.repeat(64)}}}),/exact source and stem/);
 assert.equal(report.externalCalls,0);
});

test('word hypotheses outside measured vocal activity are dropped and private text is not retained',()=>{
 const audio={vocals:{status:'observed-isolated-stem-activity',transcriptStatus:'whisper-local-estimate',intervals:[
  {startMs:200,endMs:600,confidence:.78}],transcript:[
  {startMs:100,endMs:230,confidence:.95,text:'phantom word'},
  {startMs:240,endMs:290,confidence:.5,text:'uncertain word'},
  {startMs:300,endMs:440,confidence:.95,text:'private word'},
  {startMs:500,endMs:550,confidence:null,text:'no confidence'}]}};
 const value=summarizeIsolatedVocalTiming(audio,1000,50);
 assert.equal(value.status,'provisional-local-word-estimates');
 assert.deepEqual(value.intervals,[{startMs:350,endMs:490,confidence:.95}]);
 assert.ok(!JSON.stringify(value).includes('private word'));
 audio.vocals.transcript.splice(2,1);
 assert.equal(summarizeIsolatedVocalTiming(audio,1000,50).fallback,'use-isolated-vocal-activity-only');
});

test('role and energy progression stay distinct and cut correlations carry uncertainty',()=>{
 const score={durationMs:10000,sections:[
  {startMs:0,endMs:2500,label:'low-energy',energy:.21,formLabel:'intro',confidence:0,formConfidence:.45},
  {startMs:2500,endMs:5500,label:'mid-energy',energy:.50,formLabel:'untrusted section',confidence:.3},
  {startMs:5500,endMs:10000,label:'high-energy',energy:.80,formLabel:'chorus',confidence:.71,formConfidence:.62}]};
 const report=summarizeFilmAudio(score,{cutsMs:[500,1000,1500,2000,2500,3000,4000,5500]});
 assert.equal(report.sections[0].label,'intro');
 assert.equal(report.sections[1].label,'section');
 assert.equal(report.sections[2].energyLabel,'high-energy');
 assert.equal(report.sections[2].formConfidence,.62);
 assert.equal(report.cutTiming.sections.matchedCuts,2);
 assert.match(report.cutTiming.sections.limitation,/editorial intent/);
});

function renderFixture(measure){
 const rate=22050, seconds=18, samples=rate*seconds;
 const data=Buffer.alloc(44+samples*2);
 data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);
 data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);
 data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);data.writeUInt16LE(2,32);
 data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(samples*2,40);
 for(let i=0;i<34;i++){
  const offset=Math.floor((i*.50+.3)*rate), amplitude=(!measure||i%measure===0)?.8:.22;
  for(let j=0;j<rate*.055;j++){
   const value=Math.sin(2*Math.PI*208*j/rate)*Math.exp(-j/(.018*rate))*amplitude;
   data.writeInt16LE(Math.round(value*32000),44+2*(offset+j));
  }
 }
 return data;
}
test('offline decoding distinguishes repeated three- and five-beat accents from equal accents',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'film-accent-test-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 for(const measure of [3,5,null]){
  const file=path.join(root,'accent-'+measure+'.wav'),wav=renderFixture(measure);
  await writeFile(file,wav,{mode:0o600});
  const asset={id:'accent-audio',kind:'audio',path:file,expectedSha256:createHash('sha256').update(wav).digest('hex')};
  const evidence=await collectMediaEvidence({root,assets:[asset]});
  const result=await analyzeFilmAudio({root,asset,evidence}),rhythm=result.rhythm;
  assert.equal(result.status,'analyzed-local-track');
  assert.ok(rhythm.beatMs.length>=25, JSON.stringify(rhythm));
  assert.equal(rhythm.meter,measure,JSON.stringify(rhythm));
  if(measure){
   assert.equal(rhythm.downbeatMethod,'split-window-accent-hypothesis');
   assert.ok(Math.abs(rhythm.downbeatCandidatesMs[1]-rhythm.downbeatCandidatesMs[0]-measure*500)<=30);
  }else assert.deepEqual(rhythm.downbeatCandidatesMs,[]);
 }
});
