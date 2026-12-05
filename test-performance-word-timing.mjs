import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,lstat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {summarizePerformanceWordTiming,getPerformanceWordTiming,estimatePerformanceWordTiming} from './customer-performance-word-timing.mjs';

const sourceFingerprint='a'.repeat(64),stemFingerprint='b'.repeat(64);
const params={sourceFingerprint,stemFingerprint,durationSeconds:15,vocalActivity:[{startSeconds:2,endSeconds:8}]};
const ready={status:'zero-offset-verified',sampleCount:661500,sampleRate:44100,startSample:0};
const mock={schemaVersion:1,capped:false,words:[
 {start:.2,end:.65,confidence:.99,text:'before'},
 {start:2.02,end:2.40,confidence:.28,text:'uncertain'},
 {start:2.43,end:2.64,confidence:.88,text:'distinct'},
 {start:2.66,end:3.0,confidence:.92,text:'phrase'},
 {start:3.03,end:3.5,confidence:.96,text:'anchors'},
 {start:3.1,end:3.9,confidence:.99,text:'overlap'},
 {start:7.8,end:8.25,confidence:.94,text:'beyond'},
 {start:18,end:19,confidence:.98,text:'impossible'},
]};
test('isolated acoustic overlap and confidence preserve the soundtrack clock, with no retained words',()=>{
 const result=summarizePerformanceWordTiming(mock,{...params,knownLyrics:'open with distinct phrase anchors then finish'});
 assert.equal(result.status,'provisional-local-word-times');
 assert.equal(result.groundTruthVerified,false);
 assert.equal(result.leadIdentityVerified,false);
 assert.deepEqual(result.intervals,[
  {startSample:107163,endSample:116424,confidence:.88},
  {startSample:117306,endSample:132300,confidence:.92},
  {startSample:133623,endSample:154350,confidence:.96}
 ]);
 assert.equal(result.lexicalContext.supportedWordCount,3);
 assert.equal(result.lexicalContext.reviewedWordTiming,false);
 assert.equal(JSON.stringify(result).includes('anchors'),false);
 const repeat=summarizePerformanceWordTiming(mock,{...params,knownLyrics:'distinct phrase anchors repeated distinct phrase anchors'});
 assert.equal(repeat.lexicalContext.supportedWordCount,0);
 const empty=summarizePerformanceWordTiming(mock,{...params,vocalActivity:[]});
 assert.equal(empty.status,'no-reliable-local-word-estimates');assert.equal(empty.fallback,'no-qualified-vocal-timing');
});
test('word timing is private across restart and rejects a changed stem or clock',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'word-timing-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const stem=path.join(dir,'vocals.wav'),options={...params,stem,alignment:ready};
 const result=await getPerformanceWordTiming(options,{calculate:async input=>summarizePerformanceWordTiming(mock,input)});
 assert.equal(result.intervals.length,3);
 const receipt=path.join(dir,'word-timing-v1.json');
 assert.equal((await lstat(receipt)).mode&0o777,0o600);
 assert.equal((await readFile(receipt,'utf8')).includes('phrase'),false);
 const recovered=await getPerformanceWordTiming(options,{calculate:async()=>assert.fail('Preserved timing expected')});
 assert.deepEqual(recovered,result);
 assert.equal((await getPerformanceWordTiming({...options,stemFingerprint:'d'.repeat(64)},{calculate:async()=>assert.fail('Wrong cache')})).status,
  'local-word-engine-unavailable');
 assert.equal((await getPerformanceWordTiming({...options,alignment:{...ready,startSample:1}})).status,'no-verified-vocal-clock');
 await writeFile(receipt,JSON.stringify({...result,modelRevision:'wrong'}));
 assert.equal((await getPerformanceWordTiming(options,{calculate:async()=>assert.fail('Malformed cache')})).status,'local-word-engine-unavailable');
});
test('offline model opt-in rejects missing, unpinned or relative weights without spawning recognizer',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'word-unpinned-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const run=()=>assert.fail('No executable recognizer may run here');
 assert.equal((await estimatePerformanceWordTiming({...params,env:{},run})).status,'local-word-model-not-configured');
 assert.equal((await estimatePerformanceWordTiming({...params,env:{CUTLOOPZ_WORD_TIMING_MODEL_DIR:dir},run})).status,'local-word-model-not-verified');
 assert.equal((await estimatePerformanceWordTiming({...params,env:{CUTLOOPZ_WORD_TIMING_MODEL_DIR:'tiny.en'},run})).status,'local-word-model-not-verified');
});

test('authorized local model recognizes a known passage and tracks an exact 1.5-second fixture shift',{
 skip:process.env.CUTLOOPZ_WORD_TIMING_MODEL_DIR?false:'optional pinned CPU recognizer not configured',timeout:120000
},async t=>{
 const {execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 const {analyzeVocalStem}=await import('./customer-vocal-intelligence.mjs');
 const {performanceMediaFingerprint}=await import('./customer-vocal-separation.mjs');
 const exec=promisify(execFile),ff=(...a)=>exec('ffmpeg',['-nostdin','-v','error',...a]);
 const dir=await mkdtemp(path.join(tmpdir(),'word-shift-fixture-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const lyrics='Soft rain falls tonight while bright morning birds sing beside the silent river';
 const raw=path.join(dir,'clean.wav'),source=path.join(dir,'source.wav');
 await ff('-f','lavfi','-i','flite=text='+lyrics+':voice=slt','-ac','2','-ar','44100','-c:a','pcm_f32le',raw);
 await ff('-i',raw,'-af','volume=0.9,apad=whole_dur=15','-t','15','-c:a','pcm_f32le',source);
 const originalFingerprint=await performanceMediaFingerprint(source),results=[];
 for(const delay of [1800,3300]){
  const stem=path.join(dir,'delayed-'+delay+'.wav');
  await ff('-i',raw,'-af','adelay='+delay+':all=1,apad=whole_dur=15','-t','15','-c:a','pcm_f32le',stem);
  // The core pipeline normally obtains a verified accompaniment-removed stem from Demucs.
  // For this deterministic alignment test, both the synthetic wave and offsets are known.
  const timing=await estimatePerformanceWordTiming({stem,sourceFingerprint:originalFingerprint,
   stemFingerprint:await performanceMediaFingerprint(stem),durationSeconds:15,knownLyrics:lyrics,
   vocalActivity:(await analyzeVocalStem(stem,{durationSeconds:15,thresholdDb:-45})).intervals});
  assert.equal(timing.status,'provisional-local-word-times');
  assert.ok(timing.intervals.length>=6,JSON.stringify(timing));
  assert.ok(timing.lexicalContext.supportedWordCount>=6,JSON.stringify(timing.lexicalContext));
  results.push(timing);
 }
 const [early,late]=results;
 const earlyByKnownWord=new Map(early.lexicalContext.anchorCoordinates.map(x=>[x.lyricWordOrdinal,x.startSample]));
 const offsets=late.lexicalContext.anchorCoordinates.filter(x=>earlyByKnownWord.has(x.lyricWordOrdinal))
  .map(x=>(x.startSample-earlyByKnownWord.get(x.lyricWordOrdinal))/44.1).sort((a,b)=>a-b);
 assert.ok(offsets.length>=5,JSON.stringify(offsets));
 const median=offsets[Math.floor(offsets.length/2)];
 assert.ok(Math.abs(median-1500)<150,JSON.stringify(offsets));
 assert.equal(late.groundTruthVerified,false);
 t.diagnostic(JSON.stringify({fixture:'offline synthetic English speech',acceptedWords:late.intervals.length,
  uniqueLexicalAnchors:late.lexicalContext.supportedWordCount,appliedShiftMs:1500,medianObservedShiftMs:Math.round(median),
  limitation:'Controlled shifted synthetic speech does not establish lyric error or singer identity in production.'}));
});
