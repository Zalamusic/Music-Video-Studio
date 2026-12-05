// Private local word timing. A soundtrack sample coordinate is a clock map, not
// a claim of sample-accurate words, phonemes, speaker identification or lip sync.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {constants} from 'node:fs';
import {link,lstat,open,realpath,rm} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {performanceMediaFingerprint,verifyVocalSampleGrid} from './customer-vocal-separation.mjs';

const exec=promisify(execFile);
const entry=fileURLToPath(new URL('./intelligence/stage6-transcribe.py',import.meta.url));
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const sampleRate=44100,maxWords=512,minimumConfidence=.82;
const noFile=e=>e.code==='ENOENT'?null:Promise.reject(e);
const unit=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1;
const fixed=(v,n=4)=>Number(v.toFixed(n));

export const approvedWordTimingModel=Object.freeze({
 source:'Systran/faster-whisper-tiny.en',
 revision:'0d3d19a32d3338f10357c0889762bd8d64bbdeba',
 artifacts:Object.freeze({
  'config.json':'14b1b421a90349bc551b881461426b561a874049cb9e4c4864f2ca384f6a7cc5',
  'model.bin':'1a5afae06a4db91c975c9a9d78be5cc110ee4ea022ad57d55492e4550e936b2a',
  'tokenizer.json':'929c5252409436dce1b38a75d1abbcb5e132d170d8e324e4e04ed915fa2d22df',
  'vocabulary.txt':'ff77588746d3a2595d32ab5b69ffd7b95ce2441ac57533cb66fc3eb575a115cf'
 })
});
const registered=new Set(['provisional-local-word-times','no-reliable-local-word-estimates','local-word-model-not-configured',
 'local-word-model-not-verified','local-word-engine-unavailable','no-verified-vocal-clock']);
function base(status,clock,extra={}){
 return {version:1,status,...clock,sampleRate,intervals:[],groundTruthVerified:false,leadIdentityVerified:false,privateAudioTransferred:false,
  limitation:'Recognizer timing is approximate and confidence is heuristic. Sample indices preserve the original score clock, not phoneme timing; an independent review is required.',
  ...extra};
}
const coordinate=(v,count)=>Number.isSafeInteger(v)&&v>=0&&v<=count;
function activityIntervals(activity,count){
 const out=[];
 for(const a of (Array.isArray(activity)?activity:[]).slice(0,2048)){
  if(!Number.isFinite(a?.startSeconds)||!Number.isFinite(a?.endSeconds))continue;
  const startSample=Math.round(a.startSeconds*sampleRate),endSample=Math.round(a.endSeconds*sampleRate);
  if(coordinate(startSample,count)&&coordinate(endSample,count)&&endSample>startSample&&(!out.length||startSample>=out.at(-1).endSample))
   out.push({startSample,endSample});
 }
 return out;
}
const tokens=t=>typeof t==='string'&&t.length<=14000?
 (t.normalize('NFKC').toLowerCase().replaceAll('’',"'").match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)?/gu)??[]).slice(0,1600):[];
function lexicalContext(words,known){
 // Only use unique, chronological three-word anchors from the provided lyrics.
 // Repeated choruses, ad-libs and mistranscriptions cannot be forced into place.
 const reference=tokens(known);
 if(!reference.length)return null;
 const phrases=new Map();
 for(let i=0;i+2<reference.length;i++){
  const phrase=reference.slice(i,i+3).join(' ');
  phrases.set(phrase,phrases.has(phrase)?-1:i);
 }
 const hypotheses=words.map(x=>tokens(x.text)[0]??null);
 const counts=new Map();
 for(let i=0;i+2<hypotheses.length;i++){
  const next=hypotheses.slice(i,i+3);
  if(next.some(x=>!x))continue;
  const phrase=next.join(' ');
  counts.set(phrase,(counts.get(phrase)??0)+1);
 }
 const supported=new Map();
 let last=-1;
 for(let i=0;i+2<hypotheses.length;i++){
  const next=hypotheses.slice(i,i+3);
  if(next.some(x=>!x)||words[i+2].endSample-words[i].startSample>3*sampleRate)continue;
  const phrase=next.join(' '),pos=phrases.get(phrase);
  if(counts.get(phrase)===1&&Number.isInteger(pos)&&pos>last){
   for(let j=0;j<3;j++)if(!supported.has(i+j))supported.set(i+j,pos+j);
   last=pos;
  }
 }
 return {type:'artist-supplied-lexical-context-only',supportedWordCount:supported.size,reviewedWordTiming:false,
  anchorCoordinates:[...supported.entries()].map(([i,lyricWordOrdinal])=>({lyricWordOrdinal,
   startSample:words[i].startSample,endSample:words[i].endSample}))};
}
export function summarizePerformanceWordTiming(raw,{sourceFingerprint,stemFingerprint,durationSeconds,vocalActivity,knownLyrics}={}){
 if(!sha(sourceFingerprint)||!sha(stemFingerprint)||sourceFingerprint===stemFingerprint||!Number.isInteger(durationSeconds)||durationSeconds<10||durationSeconds>60)
  throw Error('An exact original score and verified isolated stem are required for word timing');
 const sampleCount=durationSeconds*sampleRate,clock={sourceFingerprint,stemFingerprint,sampleCount,modelRevision:approvedWordTimingModel.revision};
 if(raw?.schemaVersion!==1||!Array.isArray(raw.words)||raw.words.length>maxWords||typeof raw.capped!=='boolean')
  return base('local-word-engine-unavailable',clock);
 const activity=activityIntervals(vocalActivity,sampleCount),proposals=[];
 for(const w of raw.words){
  if(!Number.isFinite(w?.start)||!Number.isFinite(w?.end)||!unit(w?.confidence)||w.confidence<minimumConfidence||
    typeof w.text!=='string'||!tokens(w.text).length||w.end-w.start>2.2)continue;
  const startSample=Math.round(w.start*sampleRate),endSample=Math.round(w.end*sampleRate);
  if(!coordinate(startSample,sampleCount)||!coordinate(endSample,sampleCount)||endSample<=startSample||
   proposals.length&&startSample<proposals.at(-1).endSample)continue;
  const cover=activity.reduce((n,a)=>n+Math.max(0,Math.min(endSample,a.endSample)-Math.max(startSample,a.startSample)),0);
  if(cover/(endSample-startSample)<.65)continue;
  proposals.push({startSample,endSample,confidence:fixed(w.confidence),text:w.text});
 }
 const lexical=lexicalContext(proposals,knownLyrics);
 return base(proposals.length?'provisional-local-word-times':'no-reliable-local-word-estimates',clock,{
  intervals:proposals.map(({startSample,endSample,confidence})=>({startSample,endSample,confidence})),rawCandidateCount:raw.words.length,
  capped:raw.capped,fallback:proposals.length?'review-word-times-before-use':activity.length?'use-isolated-vocal-activity-only':'no-qualified-vocal-timing',
  ...(lexical?{lexicalContext:lexical}:{})
 });
}
async function verifyArtifacts(model){
 if(typeof model!=='string'||!path.isAbsolute(model)||await realpath(model).catch(()=>null)!==model||(await lstat(model)).isDirectory()!==true)return false;
 if(await lstat(path.join(model,'preprocessor_config.json')).catch(noFile))return false; // not part of the pinned model revision
 for(const [name,digest] of Object.entries(approvedWordTimingModel.artifacts)){
  const filename=path.join(model,name);
  if(await performanceMediaFingerprint(filename).catch(()=>null)!==digest)return false;
 }
 return true;
}
export async function estimatePerformanceWordTiming({stem,sourceFingerprint,stemFingerprint,durationSeconds,vocalActivity,knownLyrics,env=process.env,run=exec}={}){
 const clock={sourceFingerprint,stemFingerprint,sampleCount:durationSeconds*sampleRate};
 const model=env.CUTLOOPZ_WORD_TIMING_MODEL_DIR;
 if(!model)return base('local-word-model-not-configured',clock);
 try{
  if(!await verifyArtifacts(model))return base('local-word-model-not-verified',clock);
  if(!sha(sourceFingerprint)||!sha(stemFingerprint)||sourceFingerprint===stemFingerprint||
     await performanceMediaFingerprint(stem)!==stemFingerprint)return base('no-verified-vocal-clock',clock);
  await verifyVocalSampleGrid(stem,{durationSeconds,env});
  const python=env.CUTLOOPZ_PYTHON??env.OBIN_MUSIC_PYTHON??'python3';
  if(python!=='python3'&&!path.isAbsolute(python))return base('local-word-engine-unavailable',clock);
  const {stdout}=await run(python,['-B',entry,stem,model,'--word-timestamps','--duration-seconds',String(durationSeconds)],{
   timeout:120000,killSignal:'SIGKILL',maxBuffer:160000,
   env:{PATH:env.PATH??'/usr/bin:/bin',LANG:'C',CUDA_VISIBLE_DEVICES:'',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',
    HF_HUB_DISABLE_TELEMETRY:'1',UCX_VFS_ENABLE:'n',OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2',MKL_NUM_THREADS:'2',PYTHONNOUSERSITE:'1'}
  });
  if(await performanceMediaFingerprint(stem)!==stemFingerprint)return base('no-verified-vocal-clock',clock);
  return summarizePerformanceWordTiming(JSON.parse(stdout),{sourceFingerprint,stemFingerprint,durationSeconds,vocalActivity,knownLyrics});
 }catch{return base('local-word-engine-unavailable',clock);}
}

function validPersisted(data,params){
 const {sourceFingerprint,stemFingerprint,durationSeconds}=params;
 const num=durationSeconds*sampleRate;
 return data?.version===1&&registered.has(data.status)&&data.sourceFingerprint===sourceFingerprint&&
  data.stemFingerprint===stemFingerprint&&data.sampleRate===sampleRate&&data.sampleCount===num&&
  data.modelRevision===approvedWordTimingModel.revision&&data.groundTruthVerified===false&&data.leadIdentityVerified===false&&data.privateAudioTransferred===false&&
  Array.isArray(data.intervals)&&data.intervals.length<=maxWords&&data.intervals.every((r,i)=>
   Object.keys(r??{}).length===3&&coordinate(r.startSample,num)&&coordinate(r.endSample,num)&&r.endSample>r.startSample&&
   (!i||r.startSample>=data.intervals[i-1].endSample)&&unit(r.confidence)&&r.confidence>=minimumConfidence);
}
function publicStored(d){
 return base(d.status,{sourceFingerprint:d.sourceFingerprint,stemFingerprint:d.stemFingerprint,sampleCount:d.sampleCount,modelRevision:d.modelRevision},{
  intervals:d.intervals.map(({startSample,endSample,confidence})=>({startSample,endSample,confidence})),
  rawCandidateCount:Number.isInteger(d.rawCandidateCount)&&d.rawCandidateCount>=0&&d.rawCandidateCount<=maxWords?d.rawCandidateCount:null,
  capped:d.capped===true,fallback:['review-word-times-before-use','use-isolated-vocal-activity-only','no-qualified-vocal-timing'].includes(d.fallback)?d.fallback:'no-qualified-vocal-timing'
 });
}
// Store timing only. Neither raw lyrics nor recognized words enter the receipt.
export async function getPerformanceWordTiming(params,{calculate=estimatePerformanceWordTiming}={}){
 const {stem,alignment,sourceFingerprint,stemFingerprint,durationSeconds,knownLyrics}=params;
 const clock={sourceFingerprint,stemFingerprint,sampleCount:durationSeconds*sampleRate};
 if(alignment?.status!=='zero-offset-verified'||alignment.sampleCount!==clock.sampleCount||alignment.sampleRate!==sampleRate||alignment.startSample!==0)
  return base('no-verified-vocal-clock',clock);
 const file=path.join(path.dirname(stem),'word-timing-v1.json');
 const load=async()=>{
  const metadata=await lstat(file).catch(noFile);
  if(!metadata)return null;
  if(!metadata.isFile()||metadata.nlink!==1||metadata.size>65536||metadata.mode&0o077||await realpath(file)!==file)
   throw Error('Unsafe persisted vocal timing');
  const handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
   const data=JSON.parse(await handle.readFile('utf8'));
   if(!validPersisted(data,params))throw Error('Persisted vocal timing closed on invalid provenance');
   return publicStored(data);
  }finally{await handle.close();}
 };
 try{
  if(!knownLyrics){const prior=await load();if(prior)return prior;}
  const result=await calculate(params);
  if(!['provisional-local-word-times','no-reliable-local-word-estimates'].includes(result?.status))return base(
   registered.has(result?.status)?result.status:'local-word-engine-unavailable',clock);
  if(!validPersisted(result,params))return base('local-word-engine-unavailable',clock);
  const sealed=publicStored(result);
  const tmp=file+'.'+randomUUID();
  try{
   const f=await open(tmp,'wx',0o600);
   try{await f.writeFile(JSON.stringify(sealed));await f.sync();}finally{await f.close();}
   await link(tmp,file).catch(async e=>{if(e.code!=='EEXIST')throw e;await load();});
  }finally{await rm(tmp,{force:true});}
  return {...sealed,...(result.lexicalContext?{lexicalContext:result.lexicalContext}:{})};
 }catch{return base('local-word-engine-unavailable',clock);}
}
