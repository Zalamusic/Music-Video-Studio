import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {promises as fs} from 'node:fs';
import {createSingleFalSubmit} from './customer-fal-submit.mjs';
import {loadProviderImage} from './customer-provider-image.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
const exec=promisify(execFile);
// Decode onto a single sample grid before cutting: no keyframe/packet seek,
// provider timing interpolation or silent short-window padding.
export async function prepareLtxAudioWindow({songPath,destination,startSeconds,durationSeconds,run=exec}){
 const rate=24000;
 const startSample=Math.round(startSeconds*rate), samples=Math.round(durationSeconds*rate);
 if(!path.isAbsolute(songPath)||!path.isAbsolute(destination)||!Number.isSafeInteger(startSample)||startSample<0||startSample>360*rate||!Number.isSafeInteger(samples)||samples<2*rate||samples>10*rate)
  throw Error('Invalid exact LTX audio interval');
 const filter='aresample='+rate+',atrim=start_sample='+startSample+':end_sample='+(startSample+samples)+',asetpts=PTS-STARTPTS';
 await run('ffmpeg',['-nostdin','-v','error','-i',songPath,'-map','0:a:0','-vn','-af',filter,'-ac','1','-ar',String(rate),'-c:a','pcm_s16le',destination],{timeout:30000});
 const {stdout}=await run('ffprobe',['-v','error','-select_streams','a:0','-show_entries','stream=sample_rate,duration_ts','-of','json',destination],{timeout:10000});
 const a=JSON.parse(stdout).streams?.[0];
 if(Number(a?.sample_rate)!==rate||Number(a?.duration_ts)!==samples)throw Error('LTX audio interval did not decode to the expected sample count');
 return destination;
}
export const LTX_MODEL='fal-ai/ltx-2.3/audio-to-video';
export const LTX_FIVE_SECOND_FLOOR_USD=0.51;
export function createLtxAdapter({fal,fetchImpl=fetch,run=exec,submitOnce=createSingleFalSubmit({fetchImpl}),trustedMedia=(u)=>u.protocol==='https:'&&/(^|\.)fal\.media$/.test(u.hostname)&&!u.port&&!u.username&&!u.password}={}){
 if(!fal?.queue||!fal?.storage)throw Error('fal client required');
 return {
 async health(){return {modelLoaded:!!process.env.FAL_KEY,modelId:LTX_MODEL}},
 async submit({songPath,photoPath,vocalWindow,startSeconds,durationSeconds=5,format='landscape',creativePrompt='',allowPaidTest}){
  if(allowPaidTest!=='yes'||!process.env.FAL_KEY)throw Error('Paid generation not authorized or configured');
  if(!Number.isFinite(startSeconds)||startSeconds<0||!Number.isFinite(durationSeconds)||durationSeconds<2||durationSeconds>10)throw Error('Invalid clip window');
  if(!['landscape','vertical'].includes(format)||creativePrompt.length>5000)throw Error('Invalid orientation or prompt exceeds 5000 characters');
  if(vocalWindow){
   const {startMs,endMs,stemSha256,scoreSha256}=vocalWindow;
   if(!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs!==startSeconds*1000||
      endMs-startMs!==durationSeconds*1000||!/^[a-f0-9]{64}$/.test(stemSha256)||!/^[a-f0-9]{64}$/.test(scoreSha256)||stemSha256===scoreSha256)
    throw Error('Approved isolated vocal window and clip clock disagree');
   const h=createHash('sha256');
   for await(const chunk of createReadStream(songPath))h.update(chunk);
   if(h.digest('hex')!==stemSha256)throw Error('Approved isolated vocal changed before the provider slice');
  }
  const dir=await fs.mkdtemp(path.join(tmpdir(),'cl-ltx-'));
  try{
   const audio=path.join(dir,'clip.wav');
   await prepareLtxAudioWindow({songPath,destination:audio,startSeconds,durationSeconds,run});
   const image=await loadProviderImage(photoPath,{run});
   const audio_url=await fal.storage.upload(new Blob([await fs.readFile(audio)],{type:'audio/wav'}));
   const image_url=await fal.storage.upload(image);
   const receipt=await submitOnce(LTX_MODEL,{input:{audio_url,image_url,prompt:creativePrompt||'Natural musical performance with consistent identity.',aspect_ratio:format==='vertical'?'9:16':'16:9',enable_safety_checker:true}});
   if(!receipt.request_id)throw Error('Missing provider receipt');return {id:receipt.request_id,status:'queued'};
  }finally{await fs.rm(dir,{recursive:true,force:true});}
 },
 async status(id){const s=await fal.queue.status(LTX_MODEL,{requestId:id});return {status:s.status==='COMPLETED'?'ready':s.status==='IN_QUEUE'?'queued':s.status==='IN_PROGRESS'?'processing':'failed'}},
 async download(id,dest){const r=await fal.queue.result(LTX_MODEL,{requestId:id});const url=new URL(r.data.video.url);if(!trustedMedia(url))throw Error('Unexpected video host');const response=await fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(120000)});if(!response.ok||!response.body)throw Error('Video download failed');let size=0;const temp=dest+'.partial';try{await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,_,cb){size+=chunk.length;cb(size>120*1024*1024?Error('Video too large'):null,chunk)}}), (await import('node:fs')).createWriteStream(temp,{flags:'wx'}));await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_type','-of','csv=p=0',temp],{timeout:15000}).then(x=>{if(!x.stdout.includes('video'))throw Error('No video stream')});await fs.rename(temp,dest);}catch(e){await fs.rm(temp,{force:true});throw e}return dest;}
 };
}
