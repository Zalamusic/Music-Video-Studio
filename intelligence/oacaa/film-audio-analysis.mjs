import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants} from 'node:fs';
import {open,realpath,stat,mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assessReviewedWordTiming} from './film-word-alignment.mjs';
const engine=fileURLToPath(new URL('../../obin/music_intelligence_vnext.py',import.meta.url));
const maxMs=360200, maxBytes=180*1024*1024, hash=/^[a-f0-9]{64}$/;
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const round=v=>Number(v.toFixed(4));
const ratio=n=>Number.isFinite(n)&&n>=0&&n<=1?n:null;
const millis=(v,d)=>Array.isArray(v)?[...new Set(v.slice(0,5000).filter(t=>int(t,0,d)))].sort((a,b)=>a-b):[];
const labels=new Set(['intro','verse','chorus','bridge','outro','hook','instrumental','instrumental-break','break','transition','section','unknown','opening','middle','ending']);
const energyLabels=new Set(['quiet','low-energy','mid-energy','high-energy']);
const meterMethods=new Set(['split-window-accent-hypothesis','accent-periodicity-hypothesis','insufficient-accent-evidence','irregular-beat-grid-abstention','ambiguous-accent-cycle-abstention']);
const interval=(x,d)=>int(x?.startMs,0,d)&&int(x?.endMs,0,d)&&x.startMs<x.endMs;
const performanceModes=new Set(['isolated-stem-active','instrumental-candidate','quiet-mix','unknown']);
const tempoProfileStates=new Set(['insufficient-repeatable-local-beats','local-tempo-estimates','supported-tempo-change-hypotheses','metrical-level-ambiguity']);
const bpm=x=>Number.isFinite(x)&&x>=25&&x<=300?x:null;
export function normalizeLocalTempoProfile(raw,durationMs,offsetMs=0){
 if(!raw||!tempoProfileStates.has(raw.status)||!int(durationMs,1,maxMs)||!int(offsetMs,-30000,30000))return null;
 const windows=(Array.isArray(raw.windows)?raw.windows.slice(0,120):[]).map(x=>({
  startMs:Math.max(0,x?.startMs+offsetMs),endMs:Math.min(durationMs,x?.endMs+offsetMs),
  tempoBpm:bpm(x?.tempoBpm),confidence:ratio(x?.confidence),observedBeats:x?.observedBeats,
  beatMs:millis(Array.isArray(x?.beatMs)?x.beatMs.slice(0,50).map(t=>t+offsetMs):[],durationMs)
 })).filter(x=>interval(x,durationMs)&&x.tempoBpm!==null&&x.confidence!==null&&int(x.observedBeats,7,50)&&
  x.beatMs.every(t=>t>=x.startMs&&t<=x.endMs));
 const changes=(Array.isArray(raw.changes)?raw.changes.slice(0,30):[]).map(x=>({
  earliestMs:x?.earliestMs+offsetMs,latestMs:x?.latestMs+offsetMs,fromBpm:bpm(x?.fromBpm),toBpm:bpm(x?.toBpm),confidence:ratio(x?.confidence)
 })).filter(x=>int(x.earliestMs,0,durationMs)&&int(x.latestMs,x.earliestMs+1,durationMs)&&
  x.latestMs-x.earliestMs<=12001&&x.fromBpm!==null&&x.toBpm!==null&&x.confidence!==null);
 const status=windows.length===0?'insufficient-repeatable-local-beats':raw.status==='supported-tempo-change-hypotheses'&&changes.length===0?'local-tempo-estimates':raw.status;
 return {status,windows,changes,limitation:'Local tempo changes are hypotheses bracketed by repeated onsets; no exact change frame or notated tempo is asserted.'};
}
export function normalizePerformanceEvidence(raw){
 return {performanceMode:performanceModes.has(raw?.performanceMode)?raw.performanceMode:'unknown',
  performanceConfidence:ratio(raw?.performanceConfidence),isolatedStemCoverage:ratio(raw?.isolatedStemCoverage)};
}
function nearest(t,values){
 let left=0,right=values.length-1,dist=Infinity;
 while(left<=right){const mid=(left+right)>>1,at=values[mid];dist=Math.min(dist,Math.abs(t-at));if(at<t)left=mid+1;else right=mid-1;}
 return dist;
}
function association(cuts,marks,d,{minimumMarkers=8,toleranceMs=100}={}){
 if(cuts.length<8||marks.length<minimumMarkers)return {status:'insufficient-samples',cutCount:cuts.length,markerCount:marks.length};
 const observed=cuts.map(t=>nearest(t,marks)).sort((a,b)=>a-b);
 const hit=v=>v<=toleranceMs;
 const match=observed.filter(hit).length;
 const shifts=Array.from({length:64},(_,i)=>Math.round(d*(i+1)/65));
 const shifted=shifts.map(shift=>cuts.filter(t=>hit(nearest((t+shift)%d,marks))).length/cuts.length);
 return {status:'descriptive-comparison-only',cutCount:cuts.length,markerCount:marks.length,toleranceMs,matchedCuts:match,
  matchFraction:round(match/cuts.length),medianNearestMs:observed[Math.floor(observed.length/2)],
  shiftedBaselineMean:round(shifted.reduce((a,b)=>a+b,0)/shifted.length),shiftCount:shifts.length,
  limitation:'Proximity relative to a circular time-shift baseline is descriptive; it does not establish statistical significance, editorial intent, or causality.'};
}
export function summarizeFilmAudio(score,{durationMs=score?.durationMs,cutsMs=[],authorizedVocalCues,offsetMs=0}={}){
 if(!int(durationMs,1,maxMs)||!int(offsetMs,-30000,30000)||!Array.isArray(cutsMs)||cutsMs.length>2000||cutsMs.some(t=>!int(t,1,durationMs-1)))throw Error('Invalid verified film timing');
 const cuts=millis(cutsMs,durationMs), shift=v=>Array.isArray(v)?v.map(t=>Number.isInteger(t)?t+offsetMs:NaN):[];
 const rhythm=score?.rhythm??{};
 const beats=millis(shift(rhythm.beatMs),durationMs),downbeats=millis(shift(rhythm.downbeatCandidatesMs),durationMs);
 const move=x=>({startMs:Math.max(0,x?.startMs+offsetMs),endMs:Math.min(durationMs,x?.endMs+offsetMs)});
 const sections=(Array.isArray(score?.sections)?score.sections.slice(0,100):[]).filter(x=>interval(x,maxMs)).map((x,i)=>({...move(x),id:'section-'+(i+1),label:labels.has(x.formLabel)?x.formLabel:labels.has(x.label)?x.label:'section',
  formConfidence:ratio(x.formConfidence),energyLabel:energyLabels.has(x.label)?x.label:null,
  confidence:ratio(x.confidence),energy:ratio(x.energy),...normalizePerformanceEvidence(x)})).filter(x=>interval(x,durationMs));
 let vocals={status:'unavailable-no-authorized-aligned-cues',intervals:[]};
 if(authorizedVocalCues!==undefined){
  const {authorized,aligned,source,intervals}=authorizedVocalCues??{};
  if(authorized!==true||aligned!==true||!['isolated-vocal-reviewed','rights-cleared-verified-cues'].includes(source)||!Array.isArray(intervals)||intervals.length>500
    ||intervals.some((x,i)=>!interval(x,durationMs)||i>0&&x.startMs<intervals[i-1].endMs||typeof x.confidence!=='number'||x.confidence<.8||x.confidence>1||!Number.isFinite(x.confidence)))throw Error('Authorized already-aligned vocal timing with review confidence required');
  vocals={status:'authorized-aligned-cues',source,intervals:intervals.map(({startMs,endMs,confidence})=>({startMs,endMs,confidence}))};
 }
 const tempoBpm=Number.isFinite(rhythm.tempoBpm)&&rhythm.tempoBpm>=25&&rhythm.tempoBpm<=300?rhythm.tempoBpm:null;
 const onsets=millis(shift(rhythm.onsetMs),durationMs);
 const sectionBoundaries=millis(sections.map(x=>x.startMs).filter(t=>t>0),durationMs);
 const meterAlternatives=(Array.isArray(rhythm.meterAlternatives)?rhythm.meterAlternatives.slice(0,3):[])
  .filter(x=>int(x?.beatsPerAccentCycle,2,7)&&int(x.phase,0,x.beatsPerAccentCycle-1)&&int(x.barsCompared,4,2048)
    &&ratio(x.support)!==null&&ratio(x.phaseConsistency)!==null)
  .map(({beatsPerAccentCycle,phase,barsCompared,support,phaseConsistency})=>({beatsPerAccentCycle,phase,barsCompared,support,phaseConsistency}));
 const meter=int(rhythm.meter,2,7)&&downbeats.length?rhythm.meter:null;
 return {status:'analyzed-local-track',externalCalls:0,durationMs,
  rhythm:{tempoBpm,tempoConfidence:ratio(rhythm.tempoConfidence),beatMs:beats,beatStatus:beats.length?'detected-estimates':'unavailable',
   onsetMs:onsets,downbeatCandidatesMs:downbeats,downbeatConfidence:ratio(rhythm.downbeatConfidence),
   downbeatStatus:downbeats.length?'accent-periodicity-hypothesis':'unavailable',meter,meterAlternatives,tempoProfile:normalizeLocalTempoProfile(rhythm.tempoProfile,durationMs,offsetMs),
   downbeatMethod:meterMethods.has(rhythm.downbeatMethod)?rhythm.downbeatMethod:'not-reported',
   limitation:'Detected tempo, beat, and accent-cycle estimates are not a notated meter or calibrated confidence. Weak, irregular or competing hypotheses produce no usable downbeats.'},
  sections,sectionsAreEstimates:true,vocals,
  cutTiming:{beats:association(cuts,beats,durationMs),downbeats:association(cuts,downbeats,durationMs),
   onsets:association(cuts,onsets,durationMs),sections:association(cuts,sectionBoundaries,durationMs,{minimumMarkers:2,toleranceMs:250}),
   vocalStarts:association(cuts,vocals.intervals.map(x=>x.startMs),durationMs,{minimumMarkers:3,toleranceMs:150})}};
}
function processLocal(bin,args,{fd,timeout=120000,maxOut=2*1024*1024}={}){
 return new Promise((resolve,reject)=>{
  const child=spawn(bin,args,{stdio:fd===undefined?['ignore','pipe','pipe']:['ignore','pipe','pipe',fd],env:{PATH:process.env.PATH??'/usr/bin:/bin',LANG:'C',CUDA_VISIBLE_DEVICES:'',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',NUMBA_NUM_THREADS:'1',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'}});
  let size=0,err=0,stopped=false;const chunks=[];
  const stop=()=>{stopped=true;child.kill('SIGKILL');};
  const timer=setTimeout(stop,timeout);
  child.stdout.on('data',b=>{size+=b.length;if(size<=maxOut)chunks.push(b);else stop();});
  child.stderr.on('data',b=>{err+=b.length;if(err>65536)stop();});
  child.on('error',()=>{clearTimeout(timer);reject(Error('Offline film-audio runtime unavailable'));});
  child.on('close',c=>{clearTimeout(timer);if(c!==0||stopped)reject(Error('Offline film-audio decode or scoring failed'));else resolve(Buffer.concat(chunks));});
 });
}
const demuxers={'.mp4':'mov','.mov':'mov','.webm':'matroska','.wav':'wav','.mp3':'mp3','.m4a':'mov','.flac':'flac','.ogg':'ogg'};
export function summarizeIsolatedVocalTiming(result,durationMs,offsetMs=0){
 if(!int(durationMs,1,maxMs)||!int(offsetMs,-30000,30000))throw Error('Invalid verified film timing');
 const raw=result?.vocals;
 const successful=raw?.status==='observed-isolated-stem-activity'||raw?.status==='no-stem-activity-detected';
 const activity={status:successful?raw.status:'unavailable-local-stem-activity',intervals:[],
  limitation:'Local isolated-stem energy can include breaths, backing vocals or stem bleed and cannot establish lead vocal activity.'};
 if(raw?.status==='observed-isolated-stem-activity'&&Array.isArray(raw.intervals)){
  for(const rawInterval of raw.intervals.slice(0,2048)){
   const startMs=rawInterval?.startMs+offsetMs,endMs=rawInterval?.endMs+offsetMs,confidence=ratio(rawInterval?.confidence);
   if(interval({startMs,endMs},durationMs)&&confidence!==null&&(!activity.intervals.length||startMs>=activity.intervals.at(-1).endMs))activity.intervals.push({startMs,endMs,confidence});
  }
  if(!activity.intervals.length)activity.status='unavailable-local-stem-activity';
 }
 if(!['whisper-local-estimate','whisper-local-estimate-capped'].includes(raw?.transcriptStatus)||!Array.isArray(raw.transcript))
  return {status:'unavailable-local-word-estimates',intervals:[],activity,
   fallback:activity.intervals.length?'use-isolated-vocal-activity-only':'no-qualified-vocal-timing'};
 const intervals=[];
 let cursor=0;
 for(const word of raw.transcript.slice(0,2048)){
  const startMs=word?.startMs+offsetMs,endMs=word?.endMs+offsetMs,confidence=ratio(word?.confidence);
  if(!interval({startMs,endMs},durationMs)||confidence===null||confidence<.8||intervals.length&&startMs<intervals.at(-1).endMs)continue;
  while(activity.intervals[cursor]?.endMs<=startMs)cursor++;
  let overlap=0;
  for(let i=cursor;i<activity.intervals.length&&activity.intervals[i].startMs<endMs;i++){
   const active=activity.intervals[i];
   overlap+=Math.max(0,Math.min(endMs,active.endMs)-Math.max(startMs,active.startMs));
  }
  if(overlap/(endMs-startMs)>=.6)intervals.push({startMs,endMs,confidence});
 }
 return {status:intervals.length?'provisional-local-word-estimates':'unavailable-no-confident-words',intervals,activity,
  fallback:intervals.length?'none':activity.intervals.length?'use-isolated-vocal-activity-only':'no-qualified-vocal-timing',
  limitation:'Offline Whisper timing is provisional even when supported by isolated-stem activity; it does not establish exact acoustic alignment or singer identity.'};
}
async function isolatedWav(root,vocal,audioEnd){
 const {asset,evidence,authorized,aligned}=vocal??{};
 const row=Array.isArray(evidence?.assets)?evidence.assets.find(x=>x.id===asset?.id):evidence;
 const p=asset?.path,demux=typeof p==='string'?demuxers[path.extname(p).toLowerCase()]:null;
 if(authorized!==true||aligned!==true||asset?.kind!=='audio'||row?.kind!=='audio'||row?.id!==asset.id||!row.observed?.audio||row.observed.video||
  typeof asset.expectedSha256!=='string'||!hash.test(asset.expectedSha256)||row.sha256!==asset.expectedSha256||
  !demux||!p.startsWith(root+path.sep)||await realpath(p)!==p||!int(row.durationMs,1,maxMs)||Math.abs(row.durationMs-audioEnd)>120)
   throw Error('Authorized aligned isolated vocal asset and exact verified fingerprint required');
 const fd=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const first=await fd.stat();
  if(!first.isFile()||first.size!==row.observed.bytes||first.size<1||first.size>maxBytes)throw Error('Unsafe isolated vocal media');
  const sha=createHash('sha256');for await(const c of fd.createReadStream({start:0,autoClose:false}))sha.update(c);
  if(sha.digest('hex')!==row.sha256)throw Error('Approved isolated vocal changed');
  const handle=await open('/proc/self/fd/'+fd.fd,constants.O_RDONLY);
  try{
   const wav=await processLocal('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-protocol_whitelist','fd,pipe','-f',demux,
    ...(demux==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','3','-i','fd:','-map','0:a:0','-vn','-sn','-dn',
    '-t',String(audioEnd/1000),'-ar','22050','-ac','1','-c:a','pcm_s16le','-f','wav','pipe:1'],{fd:handle.fd,maxOut:17*1024*1024,timeout:30000});
   const after=await fd.stat();
   if(first.ino!==after.ino||first.size!==after.size||first.mtimeMs!==after.mtimeMs||first.ctimeMs!==after.ctimeMs)throw Error('Approved isolated vocal changed');
   return wav;
  }finally{await handle.close();}
 }finally{await fd.close();}
}
export async function analyzeFilmAudio({root,asset,evidence,cutsMs=[],authorizedVocalCues,authorizedIsolatedVocal}={}){
 const row=Array.isArray(evidence?.assets)?evidence.assets.find(x=>x.id===asset?.id):evidence;
 if(typeof root!=='string'||!path.isAbsolute(root)||await realpath(root)!==root||(await stat(root)).mode&0o077)throw Error('Private canonical film workspace required');
 const p=asset?.path,demux=typeof p==='string'?demuxers[path.extname(p).toLowerCase()]:null;
 if(!demux||!p.startsWith(root+path.sep)||await realpath(p)!==p||!hash.test(asset.expectedSha256??'')||row?.id!==asset.id||row?.sha256!==asset.expectedSha256||row?.kind!==asset.kind||!int(row?.durationMs,1,maxMs))throw Error('Exact approved media evidence is required');
 const track=row.observed?.audio;
 if(!track)return {status:'unavailable-no-audio-track',externalCalls:0};
 const start=track.startMs,base=row.observed?.video?.startMs;
 if(asset.kind==='video'&&(!Number.isInteger(start)||!Number.isInteger(base)||Math.abs(start-base)>30000))
  return {status:'unavailable-unverified-audio-clock',externalCalls:0};
 const offsetMs=asset.kind==='video'?start-base:0;
 const audioEnd=Math.min(row.durationMs-offsetMs, track.durationMs??row.durationMs);
 if(!int(audioEnd,1,maxMs))return {status:'unavailable-unverified-audio-clock',externalCalls:0};
 const handle=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW);
 let tmp=null;
 try{
  const first=await handle.stat();
  if(!first.isFile()||first.size!==row.observed.bytes||first.size<1||first.size>maxBytes)throw Error('Unsafe or changed approved media');
  const h=createHash('sha256');
  // Snapshot exactly the bytes used for approval before decoding from the same file.
  for await(const c of handle.createReadStream({start:0,autoClose:false}))h.update(c);
  if(h.digest('hex')!==row.sha256)throw Error('Approved media changed');
  const reopened=await open('/proc/self/fd/'+handle.fd,constants.O_RDONLY);
  let wav;
  try{wav=await processLocal('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-protocol_whitelist','fd,pipe','-f',demux,
   ...(demux==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','3','-i','fd:','-map','0:a:0','-vn','-sn','-dn',
   '-t',String(audioEnd/1000),'-ar','22050','-ac','1','-c:a','pcm_s16le','-f','wav','pipe:1'],{fd:reopened.fd,maxOut:17*1024*1024,timeout:30000});
  }finally{await reopened.close();}
  const last=await handle.stat();
  if(first.ino!==last.ino||first.size!==last.size||first.mtimeMs!==last.mtimeMs||first.ctimeMs!==last.ctimeMs)throw Error('Approved media changed during decode');
  tmp=await mkdtemp(path.join(root,'.oacaa-film-audio-'));
  const file=path.join(tmp,'track.wav');
  await writeFile(file,wav,{mode:0o600});
  const args=[engine,'--audio',file,'--max-seconds','360','--film-meter-evidence'];
  const model=process.env.CUTLOOPZ_FILM_WHISPER_MODEL;
  if(authorizedIsolatedVocal!==undefined){
   if(authorizedIsolatedVocal?.asset?.expectedSha256===asset.expectedSha256)throw Error('Isolated vocal evidence cannot be the same bytes as the source mix');
   const stem=await isolatedWav(root,authorizedIsolatedVocal,audioEnd), destination=path.join(tmp,'vocal.wav');
   await writeFile(destination,stem,{mode:0o600});
   args.push('--vocal-stem',destination);
   if(typeof model==='string'&&path.isAbsolute(model)&&await realpath(model).catch(()=>null)===model)args.push('--whisper-model',model);
  }
  try{
   const python=process.env.OBIN_MUSIC_PYTHON??process.env.CUTLOOPZ_PYTHON??'python3';
   const result=JSON.parse(await processLocal(python,args));
   const out=summarizeFilmAudio(result,{durationMs:row.durationMs,cutsMs,authorizedVocalCues,offsetMs});
   if(authorizedIsolatedVocal!==undefined){
    const timing=summarizeIsolatedVocalTiming(result,row.durationMs,offsetMs);
    if(authorizedVocalCues===undefined)out.vocals=timing;
    else out.vocals={...out.vocals,activity:timing.activity};
    if(authorizedIsolatedVocal.reviewedWordTimes!==undefined){
     const validated=assessReviewedWordTiming({manifest:authorizedIsolatedVocal.reviewedWordTimes,sourceSha256:asset.expectedSha256,
      vocalSha256:authorizedIsolatedVocal.asset.expectedSha256,durationMs:row.durationMs,timing});
     out.vocals={...out.vocals,reviewedWordTimes:validated};
    }
    if(authorizedVocalCues===undefined)out.cutTiming.vocalStarts=association(millis(cutsMs,row.durationMs),
     timing.activity.intervals.map(x=>x.startMs),row.durationMs,{minimumMarkers:3,toleranceMs:150});
   }
   return {...out,method:'existing-local-music-intelligence-vnext'};
  }catch(e){if(/^Authorized|^Invalid verified/.test(e.message))throw e;return {status:'unavailable-local-scoring',externalCalls:0};}
 }finally{await handle.close();if(tmp)await rm(tmp,{recursive:true,force:true});}
}
