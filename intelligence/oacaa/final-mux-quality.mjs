// Local technical acceptance only. Compares both decoded audio channels
// continuously and every picture timestamp; not a semantic or lip-sync judge.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
const rate=8000, perFrame=4, window=2*rate;
function measure(a,b,start,stop,c){
 let xx=0,yy=0,xy=0;
 for(let t=start;t<stop;t++){
  const offset=t*perFrame+c*2,x=a.readInt16LE(offset),y=b.readInt16LE(offset+0);
  xx+=x*x;yy+=y*y;xy+=x*y;
 }
 const count=stop-start;
 return {rms:Math.sqrt(xx/count),out:Math.sqrt(yy/count),similarity:xx>0&&yy>0?xy/(Math.sqrt(xx)*Math.sqrt(yy)):0};
}
export function verifyWholeDecodedMix(original,delivered,seconds){
 if(!Number.isFinite(seconds)||seconds<=0||seconds>360||!Buffer.isBuffer(original)||!Buffer.isBuffer(delivered))
  throw Error('Invalid final soundtrack evidence');
 const expected=Math.round(seconds*rate),avail=Math.min(original.length,delivered.length)/perFrame;
 if(!Number.isInteger(avail)||avail<expected-128||original.length>expected*perFrame+512||delivered.length>expected*perFrame+512)
  throw Error('Final soundtrack length does not match the approved score');
 let total=0,quiet=0,weakest=1;
 for(let start=0;start<avail;start+=window)for(let c=0;c<2;c++){
  const m=measure(original,delivered,start,Math.min(avail,start+window),c);
  if(m.rms<20){
   if(m.out>35)throw Error('Final motion audio contaminates the quiet original soundtrack');
   quiet++;continue;
  }
  if(m.similarity<.86||m.out/m.rms<.83||m.out/m.rms>1.17)throw Error('Final soundtrack has a changed channel, mix or clock');
  total++;weakest=Math.min(weakest,m.similarity);
 }
 if(total===0)throw Error('Silent soundtrack cannot qualify mix preservation');
 return {status:'decoded-stereo-clock-and-mix-verified',audibleWindows:total,quietWindows:quiet,lowestCosine:Number(weakest.toFixed(4)),coveredSamplesPerChannel:avail,
  quantized:true,lossless:false};
}
export async function verifyFinalMux({original,final,seconds,timeline}={}){
 if(typeof original!=='string'||typeof final!=='string'||!Number.isInteger(seconds)||seconds<10||seconds>360||
   !Array.isArray(timeline)||!timeline.length||timeline.length>72)throw Error('Exact final picture and soundtrack proof required');
 let at=0;
 for(const c of timeline){
  if(c.startSeconds!==at||!Number.isInteger(c.durationSeconds*24)||c.durationSeconds<=0)throw Error('Final shot clock changed');
  at+=c.durationSeconds;
 }
 if(at!==seconds)throw Error('Final shot timeline does not cover the original score');
 const decode=file=>run('ffmpeg',['-nostdin','-v','error','-xerror','-threads','1','-protocol_whitelist','file,pipe','-i',file,'-map','0:a:0',
  '-t',String(seconds),'-ac','2','-ar',String(rate),'-c:a','pcm_s16le','-f','s16le','pipe:1'],{encoding:'buffer',timeout:90000,maxBuffer:12*1024*1024}).then(x=>x.stdout);
 const meta=run('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time',
  '-of','json',final],{timeout:90000,maxBuffer:3*1024*1024}).then(x=>JSON.parse(x.stdout));
 const [source,mix,picture]=await Promise.all([decode(original),decode(final),meta]);
 const frames=picture.frames;
 if(!Array.isArray(frames)||frames.length!==seconds*24||frames.some((f,i)=>{
  const n=Number(f.best_effort_timestamp_time);
  return !Number.isFinite(n)||Math.abs(n-i/24)>.002;
 }))throw Error('Final picture timestamps drifted from the approved frame schedule');
 return {status:'verified-final-mux-clock-and-stereo-mix',frameCount:frames.length,fps:24,seconds,shotCount:timeline.length,
  soundtrack:verifyWholeDecodedMix(source,mix,seconds),semanticQualityVerified:false,lipSyncVerified:false};
}
