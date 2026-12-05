import {transcribeStem} from './intelligence/stage6-transcribe.mjs';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,mkdir,mkdtemp,open,realpath,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {analyzeVocalStem} from './customer-vocal-intelligence.mjs';
const exec=promisify(execFile);
const sampleRate=44100,maxInput=180*1024*1024;
export const localDemucsCheckpoint=Object.freeze({name:'955717e8-8726e21a.th',signature:'955717e8',
 sha256:'8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4'});
const demux=new Map(Object.entries({'.mp3':'mp3','.wav':'wav','.m4a':'mov','.mp4':'mov','.mov':'mov','.flac':'flac','.ogg':'ogg','.webm':'matroska','.aac':'aac'}));
const toolEnv=(env,work)=>({PATH:env.PATH??'/usr/bin:/bin',HOME:work,LANG:'C',TORCH_HOME:work,
 XDG_CACHE_HOME:work,CUDA_VISIBLE_DEVICES:'',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',
 OMP_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2',MKL_NUM_THREADS:'2',PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1'});
const matchesSampleCount=(v,n)=>Number.isSafeInteger(v)&&v===n;
function unchanged(a,b){return a.ino===b.ino&&a.size===b.size&&a.ctimeMs===b.ctimeMs&&a.mtimeMs===b.mtimeMs;}
async function hashHandle(h){
 const hsh=createHash('sha256');
 for await(const c of h.createReadStream({start:0,autoClose:false}))hsh.update(c);
 return hsh.digest('hex');
}
export async function performanceMediaFingerprint(file){
 if(typeof file!=='string'||!path.isAbsolute(file)||await realpath(file)!==file)throw Error('Canonical local media required for vocal verification');
 const h=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const before=await h.stat();
  if(!before.isFile()||before.size<44||before.size>maxInput)throw Error('Invalid bounded local performance media');
  const digest=await hashHandle(h);
  if(!unchanged(before,await h.stat()))throw Error('Performance media changed during read');
  return digest;
 }finally{await h.close();}
}
async function peekDemuxer(h){
 const header=Buffer.alloc(16),{bytesRead}=await h.read(header,0,16,0);
 if(bytesRead!==16)return null;
 const tag=(a,b)=>header.toString('ascii',a,b);
 if(['RIFF','RF64','BW64'].includes(tag(0,4))&&tag(8,12)==='WAVE')return 'wav';
 if(tag(0,4)==='fLaC')return 'flac';
 if(tag(0,4)==='OggS')return 'ogg';
 if(tag(4,8)==='ftyp')return 'mov';
 if(header.readUInt32BE(0)===0x1a45dfa3)return 'matroska';
 if(tag(0,3)==='ID3')return 'mp3';
 if(header[0]===0xff&&(header[1]&0xf6)===0xf0)return 'aac';
 if(header[0]===0xff&&(header[1]&0xe0)===0xe0&&((header[1]>>1)&3)!==0)return 'mp3';
 return null;
}
async function convertFromHandle(h,format,output,count,env){
 const fd=await open('/proc/self/fd/'+h.fd,constants.O_RDONLY);
 try{
  await new Promise((resolve,reject)=>{
   const p=spawn('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-protocol_whitelist','fd,pipe','-f',format,
    ...(format==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','3','-i','fd:','-map','0:a:0','-vn','-sn','-dn',
    '-af','aresample=44100,atrim=end_sample='+count+',asetpts=N/SR/TB','-c:a','pcm_f32le','-ar','44100','-ac','2','-map_metadata','-1','-map_chapters','-1',output],
    {env,stdio:['ignore','ignore','pipe',fd.fd]});
   p.stderr.resume();
   const timer=setTimeout(()=>{p.kill('SIGKILL');reject(Error('Local soundtrack decode timed out'));},60000);
   p.once('error',()=>{clearTimeout(timer);reject(Error('Compatible local FFmpeg required'));});
   p.once('close',c=>{clearTimeout(timer);c===0?resolve():reject(Error('Local soundtrack decode rejected'));});
  });
 }finally{await fd.close();}
}
export async function verifyVocalSampleGrid(file,{durationSeconds,run=exec,env=process.env}={}){
 const count=Math.round(durationSeconds*sampleRate);
 if(!Number.isFinite(durationSeconds)||durationSeconds<1||durationSeconds>360||!path.isAbsolute(file??''))throw Error('Invalid vocal sample bound');
 const {stdout}=await run('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f','wav',
  '-show_entries','stream=codec_type,codec_name,duration_ts,time_base,sample_rate,channels,start_time','-of','json',file],
  {timeout:15000,maxBuffer:64000,env});
 const streams=JSON.parse(stdout).streams;
 if(!Array.isArray(streams)||streams.length!==1||streams[0].codec_type!=='audio'||
  !['pcm_f32le','pcm_s16le','pcm_s24le'].includes(streams[0].codec_name)||
  Number(streams[0].sample_rate)!==sampleRate||streams[0].channels!==2||streams[0].time_base!=='1/44100'||
  !matchesSampleCount(Number(streams[0].duration_ts),count)||
  (streams[0].start_time!==undefined&&Number(streams[0].start_time)!==0))
  throw Error('Vocal sample-grid duration mismatch; no silent padding or retiming allowed');
 return {sampleRate,channels:2,sampleCount:count,startSample:0};
}
async function probeWaveForCorrelation(file,durationSeconds,run,env){
 // Downsample only for bounded signal comparison. The actual sent stem remains on its untouched 44.1 kHz grid.
 const {stdout}=await run('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-f','wav','-i',file,
  '-map','0:a:0','-f','f32le','-ac','2','-ar','4000','pipe:1'],
  {encoding:'buffer',timeout:45000,maxBuffer:Math.ceil((durationSeconds+.1)*4000*8),env});
 if(!Buffer.isBuffer(stdout)||stdout.length!==8*Math.round(durationSeconds*4000))throw Error('Vocal comparison decode changed duration');
 return new Float32Array(stdout.buffer,stdout.byteOffset,stdout.byteLength/4);
}
export function verifyVocalReconstruction(mix,vocal,backing){
 if(!(mix instanceof Float32Array)||!(vocal instanceof Float32Array)||!(backing instanceof Float32Array)||
  mix.length!==vocal.length||mix.length!==backing.length||mix.length<8000||mix.length%2!==0)
  throw Error('Exact decoded vocal reconstruction samples are required');
 const limit=64,step=8;
 let sumX=0;
 for(let i=2*limit;i<mix.length-2*limit;i+=2*step){
  for(let c=0;c<2;c++){const x=mix[i+c];if(!Number.isFinite(x)||!Number.isFinite(vocal[i+c])||!Number.isFinite(backing[i+c]))throw Error('Invalid finite audio');sumX+=x*x;}
 }
 if(sumX<1e-7)throw Error('No usable soundtrack signal for vocal alignment');
 const compare=(lag)=>{
  let dot=0,sumY=0,residual=0;
  for(let i=2*limit;i<mix.length-2*limit;i+=2*step)for(let c=0;c<2;c++){
   const x=mix[i+c],y=vocal[i+c+2*lag]+backing[i+c+2*lag];
   if(!Number.isFinite(y))throw Error('Invalid finite vocal sample');
   dot+=x*y;sumY+=y*y;residual+=(x-y)*(x-y);
  }
  return {lag,correlation:sumY>0?dot/Math.sqrt(sumX*sumY):0,residual:Math.sqrt(residual/sumX)};
 };
 const zero=compare(0);
 let best=zero;
 for(let lag=-limit;lag<=limit;lag+=2){const score=compare(lag);if(score.correlation>best.correlation+.001)best=score;}
 if(zero.correlation<.92||zero.residual>.42||(Math.abs(best.lag)>4&&best.correlation>zero.correlation+.025))
  throw Error('Vocal reconstruction did not preserve the original timing; no stem accepted');
 const q=x=>Number(x.toFixed(4));
 return {status:'zero-offset-verified',method:'exact-sample-grid-and-stereo-reconstruction',
   reconstructionCorrelation:q(zero.correlation),relativeReconstructionError:q(zero.residual),
   scanResolutionMs:.5,maxScannedOffsetMs:16,bestOffsetEstimateMs:best.lag/4,
   verifiesLeadSingerOrPhonemeAlignment:false};
}
async function modelArtifact(env){
 const configured=env.CUTLOOPZ_HTDEMUCS_CHECKPOINT??(env.TORCH_HOME?path.join(env.TORCH_HOME,'hub','checkpoints',localDemucsCheckpoint.name):null);
 if(!path.isAbsolute(configured??'')||path.basename(configured)!==localDemucsCheckpoint.name||
  await realpath(configured).catch(()=>null)!==configured)
  throw Error('Provision the official pinned htdemucs checkpoint locally; model download is not allowed during separation');
 const z=await stat(configured);
 if(!z.isFile()||z.size!==84141911||await performanceMediaFingerprint(configured)!==localDemucsCheckpoint.sha256)
  throw Error('Unverified htdemucs checkpoint');
 return configured;
}
// Opt-in local Demucs only. Never uploads, falls back to the full mix, guesses vocals,
// fetches model files while processing privately, or inserts missing audio samples.
export async function withSeparatedVocals({root,songPath,durationSeconds,expectedSourceFingerprint,run=exec,env=process.env},consume){
 const hintedFormat=demux.get(path.extname(songPath??'').toLowerCase());
 if(!path.isAbsolute(root??'')||await realpath(root)!==root||!path.isAbsolute(songPath??'')||
   await realpath(songPath)!==songPath||!Number.isFinite(durationSeconds)||durationSeconds<1||durationSeconds>360||
   typeof consume!=='function')throw Error('Invalid canonical local stem preparation');
 const model=await modelArtifact(env);
 const configuredPython=env.CUTLOOPZ_PYTHON??env.OBIN_MUSIC_PYTHON??'python3';
 if(configuredPython!=='python3'&&!path.isAbsolute(configuredPython))throw Error('Use an operator-configured absolute local Demucs Python path');
 const work=await mkdtemp(path.join(root,'vocal-')),boundedEnv=toolEnv(env,work);
 try{
  const count=Math.round(durationSeconds*sampleRate);
  const input=path.join(work,'song.wav'),repo=path.join(work,'pinned-model'),modelCopy=path.join(repo,localDemucsCheckpoint.name);
  await mkdir(repo,{mode:0o700});
  await copyFile(model,modelCopy,constants.COPYFILE_EXCL);
  if(await performanceMediaFingerprint(modelCopy)!==localDemucsCheckpoint.sha256)throw Error('Unverified local model snapshot');
  const h=await open(songPath,constants.O_RDONLY|constants.O_NOFOLLOW);
  let sourceFingerprint;
  try{
   const before=await h.stat();
   if(!before.isFile()||before.size<44||before.size>maxInput)throw Error('Invalid bounded original soundtrack');
   sourceFingerprint=await hashHandle(h);
   if(expectedSourceFingerprint!==undefined&&sourceFingerprint!==expectedSourceFingerprint)throw Error('Approved original soundtrack changed');
   const inputFormat=await peekDemuxer(h)??hintedFormat;
   if(!inputFormat)throw Error('Unsupported original soundtrack container');
   await convertFromHandle(h,inputFormat,input,count,boundedEnv);
   if(!unchanged(before,await h.stat()))throw Error('Original soundtrack changed while decoding');
  }finally{await h.close();}
  const grid=await verifyVocalSampleGrid(input,{durationSeconds,run,env:boundedEnv});
  // A direct signature plus --repo prevents remote model resolution. Torch 2.6
  // otherwise rejects the upstream archived checkpoint's legacy serialization;
  // permit that only in this subprocess using the full-hash-pinned local file.
  await run(configuredPython,['-m','demucs','--repo',repo,'-n',localDemucsCheckpoint.signature,'--shifts','0',
   '--two-stems','vocals','--float32','--clip-mode','clamp','-d','cpu','-o',work,input],
   {timeout:900000,killSignal:'SIGKILL',maxBuffer:1048576,env:{...boundedEnv,TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD:'1'}});
  const dir=path.join(work,localDemucsCheckpoint.signature,'song');
  const stem=path.join(dir,'vocals.wav'),backing=path.join(dir,'no_vocals.wav');
  await verifyVocalSampleGrid(stem,{durationSeconds,run,env:boundedEnv});
  await verifyVocalSampleGrid(backing,{durationSeconds,run,env:boundedEnv});
  const measured=await Promise.all([input,stem,backing].map(f=>probeWaveForCorrelation(f,durationSeconds,run,boundedEnv)));
  const alignment={...verifyVocalReconstruction(...measured),...grid};
  const analysis=await analyzeVocalStem(stem,{durationSeconds});
  return await consume(stem,{...analysis,alignment,sourceFingerprint,stemFingerprint:await performanceMediaFingerprint(stem),
   model:'htdemucs-955717e8-cpu',privateAudioTransferred:false});
 }finally{await rm(work,{recursive:true,force:true});}
}
export async function separateAndAnalyze(options){
 return withSeparatedVocals(options,async(stem,analysis)=>({...analysis,transcription:await transcribeStem(stem)}));
}
