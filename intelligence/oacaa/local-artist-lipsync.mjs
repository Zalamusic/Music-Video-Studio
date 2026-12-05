// Local review port for an exact correction obtained separately. No transport,
// generation or automatic release. Only one independently reviewed fixed mouth
// patch can ever enter the output; decoded picture outside it is compared last.
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {chmod,link,lstat,mkdtemp,open,realpath,rm} from 'node:fs/promises';
import {fingerprint,sha256,supportedKeys} from './canonical.mjs';

const fps=24,framesLimit=fps*12,maxBytes=128*1024*1024;
const int=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
const key=(o,ks)=>supportedKeys(o,ks)&&Object.keys(o).length===ks.length;
const demux=['-protocol_whitelist','fd,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0','-fd'];
const input=n=>[...demux,String(n),'-i','fd:'];
const env=()=>({PATH:process.env.PATH??'/usr/bin:/bin',LANG:'C',CUDA_VISIBLE_DEVICES:'',OMP_NUM_THREADS:'1'});
const fail=why=>{throw Error('Local artist-mouthed correction: '+why);};
const nofile=e=>{if(e.code==='ENOENT')return null;throw e;};
function run(bin,args,{fd,stdin=false}={}){
 const proc=spawn(bin,args,{env:env(),stdio:[stdin?'pipe':'ignore','pipe','pipe',...(fd===undefined?[]:[fd])]});
 let err=0;
 const halt=()=>{proc.kill('SIGKILL');};
 const timer=setTimeout(halt,60000);timer.unref();
 proc.stderr.on('data',b=>{if((err+=b.length)>65536)halt();});
 proc.stdin?.on('error',()=>{ /* rejection is reported by the encoder callback */ });
 const exit=new Promise((res,rej)=>{
  proc.once('close',code=>{clearTimeout(timer);code===0?res():rej(Error('Local artist-mouthed correction: bounded media worker failed'));});
  proc.once('error',()=>{clearTimeout(timer);rej(Error('Local artist-mouthed correction: compatible local FFmpeg tools are required'));});
 });
 exit.catch(()=>{}); // callers may be consuming the bounded video stream as it exits.
 return {proc,exit,halt};
}
async function small(bin,args,fd){
 const stage=run(bin,args,{fd}), chunks=[];let length=0;
 try{
  for await(const chunk of stage.proc.stdout){length+=chunk.length;if(length>512000)fail('tool output exceeds bound');chunks.push(chunk);}
  await stage.exit;
  return Buffer.concat(chunks).toString('utf8');
 }catch(e){stage.halt();throw e;}
}
async function verify(h,reference){
 const st=await h.stat();
 if(!st.isFile()||st.nlink!==1||!st.size||st.size>maxBytes)fail('exact bounded private media required');
 const digest=createHash('sha256');for await(const data of h.createReadStream({start:0,autoClose:false}))digest.update(data);
 const after=await h.stat();
 if(digest.digest('hex')!==reference||after.ctimeMs!==st.ctimeMs||after.size!==st.size)fail('media changed after review');
 return after;
}
async function callback(h,f){
 const fd=await open('/proc/self/fd/'+h.fd,constants.O_RDONLY);
 try{return await f(fd.fd);}finally{await fd.close();}
}
const specValid=x=>key(x,['path','sha256'])&&sha256(x.sha256)&&typeof x.path==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,100}\.mp4$/.test(path.basename(x.path));
async function local(root,spec){
 if(!specValid(spec)||path.dirname(spec.path)!==root||await realpath(spec.path)!==spec.path)fail('existing direct private MP4 checksummed path required');
 const h=await open(spec.path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{await verify(h,spec.sha256);return h;}catch(e){await h.close();throw e;}
}
async function probe(h){
 return callback(h,async fd=>{
  const args=['-v','error',...demux,'3','-show_entries','stream=codec_type,codec_name,width,height,duration,start_time,r_frame_rate,avg_frame_rate,nb_frames,channels,sample_rate,side_data:format=duration','-of','json','fd:'];
  const data=JSON.parse(await small('ffprobe',args,fd));
  const streams=data.streams??[], video=streams.filter(s=>s.codec_type==='video'),audio=streams.filter(s=>s.codec_type==='audio');
  const v=video[0],a=audio[0],frames=Number(v?.nb_frames);
  if(video.length!==1||audio.length>1||streams.length!==video.length+audio.length||
   !['h264','hevc','av1','mpeg4','vp9'].includes(v.codec_name)||v.side_data_list?.length||
   v.avg_frame_rate!=='24/1'||v.r_frame_rate!=='24/1'||Number(v.start_time)!==0||
   !int(frames,12,framesLimit)||Math.abs(Number(v.duration)*fps-frames)>.02||
   !int(v.width,32,1280)||!int(v.height,32,1280)||v.width*v.height>1280*720)fail('need unrotated CFR 24fps video with exact known window, maximum 12 seconds');
  if(a&&(!['aac','alac','mp3'].includes(a.codec_name)||!Number.isFinite(Number(a.duration))||
   !int(Number(a.channels),1,2)||Math.abs(Number(a.start_time))>.06||Math.abs(Number(a.duration)-frames/fps)>.06))fail('unsupported or misaligned soundtrack');
  return {w:v.width,h:v.height,frames,audio:a??null};
 });
}
async function validateFrameClock(source,desc){
 const frames=await callback(source,async fd=>JSON.parse(await small('ffprobe',['-v','error','-threads','1',...demux,'3','-select_streams','v:0',
  '-show_frames','-show_entries','frame=best_effort_timestamp_time,width,height','-of','json','fd:'],fd)).frames);
 if(!Array.isArray(frames)||frames.length!==desc.frames||frames.some((f,i)=>f.width!==desc.w||f.height!==desc.h||
  typeof f.best_effort_timestamp_time!=='string'||!Number.isFinite(Number(f.best_effort_timestamp_time))||Math.abs(Number(f.best_effort_timestamp_time)-i/fps)>.001))
  fail('decoded frame schedule is not the reviewed 24fps grid');
}
async function audioDigest(source){
 const result=await callback(source,fd=>small('ffprobe',['-v','error',...demux,'3','-select_streams','a:0','-show_entries',
  'packet=pts_time,dts_time,duration_time,size,data_hash:packet_side_data=side_data_type,skip_samples,discard_padding',
  '-show_packets','-show_data_hash','sha256','-of','json','fd:'],fd));
 const packets=JSON.parse(result).packets;
 if(!Array.isArray(packets)||!packets.length||packets.some(p=>!/^SHA256:[a-f0-9]{64}$/i.test(p.data_hash??'')||[p.pts_time,p.dts_time,p.duration_time].some(x=>typeof x!=='string'||!Number.isFinite(Number(x)))))
  fail('readable packet hashes and times are required');
 return fingerprint(packets.map(p=>({pts:p.pts_time,dts:p.dts_time,duration:p.duration_time,size:p.size,data:p.data_hash,
  flags:p.flags,sideData:p.side_data_list??[]})));
}
async function* decoded(handle,desc){
 const size=desc.w*desc.h*3,fd=await open('/proc/self/fd/'+handle.fd,constants.O_RDONLY);
 const stage=run('ffmpeg',['-hide_banner','-nostdin','-v','error','-xerror','-threads','1','-filter_threads','1',
  '-noautorotate',...input(3),'-map','0:v:0','-an','-pix_fmt','rgb24','-fps_mode','passthrough','-f','rawvideo','pipe:1'],{fd:fd.fd});
 let next=Buffer.allocUnsafe(size),offset=0,count=0,ended=false;
 try{
  for await(const chunk of stage.proc.stdout){
   let p=0;
   while(p<chunk.length){const take=Math.min(size-offset,chunk.length-p);
    chunk.copy(next,offset,p,p+take);offset+=take;p+=take;
    if(offset===size){
     if(++count>desc.frames)fail('video has unapproved extra frames');
     yield next;next=Buffer.allocUnsafe(size);offset=0;
    }
   }
  }
  await stage.exit;ended=true;
  if(offset||count!==desc.frames)fail('video frame count changed while decoding');
 }finally{if(!ended)stage.halt();await fd.close();}
}
const rect=(r,w,h)=>key(r,['x','y','w','h'])&&int(r.x,0,w-8)&&int(r.y,0,h-8)&&int(r.w,8,w-r.x)&&int(r.h,8,h-r.y);
function checkWindow(window,src,patch){
 const {startFrame,endFrame,artistCrop,mouthRect}=window??{};
 if(!key(window,['startFrame','endFrame','artistCrop','mouthRect','reviewedLeadOnly','noOccludingFaces','verifiedAlignedPerformance','reviewDigest'])||
  !int(startFrame,0,src.frames-12)||!int(endFrame,startFrame+12,src.frames)||
  !rect(artistCrop,src.w,src.h)||!rect(mouthRect,artistCrop.w,artistCrop.h)||
  mouthRect.w*mouthRect.h>src.w*src.h*.10||artistCrop.w!==patch.w||artistCrop.h!==patch.h||patch.frames!==endFrame-startFrame||
  window.reviewedLeadOnly!==true||window.noOccludingFaces!==true||window.verifiedAlignedPerformance!==true||!sha256(window.reviewDigest))
   fail('requires exact frame-matched crop, narrowly bounded mouth-only patch, and artist-scope review');
}
function blend(base,patch,src,window,index){
 const c=window.artistCrop,p=window.mouthRect,w=src.w;
 const frameAlpha=Math.min(1,(index-window.startFrame)/2,(window.endFrame-1-index)/2);
 for(let y=0;y<p.h;y++)for(let x=0;x<p.w;x++){
  const alpha=Math.min(1,x/3,y/3,(p.w-1-x)/3,(p.h-1-y)/3)*frameAlpha;
  if(!alpha)continue;
  const a=((c.y+p.y+y)*w+c.x+p.x+x)*3,b=((p.y+y)*c.w+p.x+x)*3;
  for(let channel=0;channel<3;channel++)base[a+channel]=Math.round(base[a+channel]*(1-alpha)+patch[b+channel]*alpha);
 }
}
function compareOutside(a,b,s,window,frame){
 const c=window.artistCrop,p=window.mouthRect;
 const active=frame>=window.startFrame&&frame<window.endFrame;
 if(!active){if(!a.equals(b))fail('outside the approved window changed');return false;}
 let changed=false;
 for(let y=0;y<s.h;y++){
  const row=y*s.w*3,right=row+s.w*3;
  if(y<c.y+p.y||y>=c.y+p.y+p.h){
   if(!a.subarray(row,right).equals(b.subarray(row,right)))fail('outside the approved mouth changed');
  }else{
   const l=row+(c.x+p.x)*3,r=l+p.w*3;
   if(!a.subarray(row,l).equals(b.subarray(row,l))||!a.subarray(r,right).equals(b.subarray(r,right)))
    fail('outside the approved mouth changed');
   if(!a.subarray(l,r).equals(b.subarray(l,r)))changed=true;
  }
 }
 return changed;
}

export async function runLocalArtistLipSync({root,source,candidate,window,output,authorize,approvalHandle}={}){
 if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)!==root||await realpath(root)!==root||
  ((await lstat(root)).mode&0o077)!==0||typeof authorize!=='function'||
  path.dirname(output??'.')!==root||!specValid({path:output,sha256:'0'.repeat(64)})||
  await lstat(output).catch(nofile)||source?.sha256===candidate?.sha256)fail('private workspace, new output and scoped review required');
 const original=await local(root,source);let correction,tempFolder,encoded;
 try{
  correction=await local(root,candidate);
  const base=await probe(original),patch=await probe(correction);
  if(!base.audio)fail('existing soundtrack must be preserved');
  checkWindow(window,base,patch);
  await validateFrameClock(original,base);await validateFrameClock(correction,patch);
  const approvalDigest=fingerprint({purpose:'local-artist-mouth-only-review',sourceSha256:source.sha256,candidateSha256:candidate.sha256,window});
  if(await authorize(approvalHandle,approvalDigest)!==true)fail('exact independent correction review required');
  tempFolder=await mkdtemp(path.join(root,'.approved-mouth-'));
  const target=path.join(tempFolder,'output.mp4');
  const correctionFrames=decoded(correction,patch);
  try{
   await callback(original,async fd=>{
    const encoder=run('ffmpeg',['-hide_banner','-nostdin','-v','error','-xerror','-threads','1','-f','rawvideo','-pixel_format','rgb24',
     '-video_size',base.w+'x'+base.h,'-framerate','24','-i','pipe:0',...input(3),'-map','0:v:0','-map','1:a:0',
     '-c:v','libx264rgb','-crf','0','-preset','ultrafast','-threads','1','-c:a','copy','-fs',String(maxBytes),
     '-map_metadata','-1','-map_chapters','-1',target],{stdin:true,fd});
    try{
     let i=0;
     for await(const frame of decoded(original,base)){
      if(i>=window.startFrame&&i<window.endFrame){
       const v=await correctionFrames.next();if(v.done)fail('missing frame in claimed correction');
       blend(frame,v.value,base,window,i);
      }
      await new Promise((resolve,reject)=>encoder.proc.stdin.write(frame,e=>e?reject(e):resolve()));
      i++;
     }
     if(!(await correctionFrames.next()).done)fail('unexpected late correction frame');
     encoder.proc.stdin.end();
     await encoder.exit;
    }catch(e){encoder.halt();throw e;}
   });
  }finally{await correctionFrames.return();}
  await chmod(target,0o600);
  encoded=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW);
  if((await encoded.stat()).size>maxBytes)fail('generated review exceeds local storage bound');
  const outputInfo=await probe(encoded);
  await validateFrameClock(encoded,outputInfo);
  if(outputInfo.w!==base.w||outputInfo.h!==base.h||outputInfo.frames!==base.frames||!outputInfo.audio||
   await audioDigest(original)!==await audioDigest(encoded))fail('frame schedule or soundtrack packet payload/timing changed');
  const edited=decoded(encoded,base);let i=0,changed=0;
  try{
   for await(const picture of decoded(original,base)){
    const v=await edited.next();if(v.done)fail('corrected output ended early');
    if(compareOutside(picture,v.value,base,window,i++))changed++;
   }
   if(!(await edited.next()).done||!changed)fail('no effective mouth correction or wrong frame count');
  }finally{await edited.return();}
  await verify(original,source.sha256);await verify(correction,candidate.sha256);
  const h=createHash('sha256');for await(const b of encoded.createReadStream({start:0,autoClose:false}))h.update(b);
  const outputSha256=h.digest('hex');
  await link(target,output); // no overwrite even if the destination appeared during the run.
  return {status:'verified-local-artist-only-composite',approvalDigest,outputSha256,frames:base.frames,changedMouthFrames:changed,
   backgroundAndNonmouthPixelsUnchanged:true,originalSoundtrackPacketsAndTimingUnchanged:true,
   qualityStatus:'visual-and-singing-review-required',qualificationOnly:true,readyForCinemaDelivery:false,externalCalls:0};
 }finally{
  await Promise.all([original.close(),correction?.close(),encoded?.close()]);
  if(tempFolder)await rm(tempFolder,{recursive:true,force:true});
 }
}
