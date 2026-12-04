import {editFilters,validateEdit} from './intelligence/obin-editing.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {promises as fs} from 'node:fs';
import path from 'node:path';
const run=promisify(execFile);
const ff=async args=>run('ffmpeg',['-nostdin','-v','error','-xerror','-y',...args],{timeout:900000,maxBuffer:1048576});
const probe=async p=>JSON.parse((await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],{timeout:30000})).stdout);
const duration=s=>Number(s?.duration);
export function createAssembly({root,adapter,reviewQuality,synchronize}){return async job=>{
 if(!path.isAbsolute(root)||!/^[-a-f0-9]{36}$/.test(job.id)||job.status!=='ready'||!job.clips?.length)throw Error('Invalid assembly job');
 let t=0;for(const [i,c] of job.clips.entries()){if(c.number!==i+1||c.status!=='ready'||!c.pilotId||Math.abs(c.startSeconds-t)>1e-6||!Number.isFinite(c.durationSeconds)||c.durationSeconds<=0||!Number.isInteger(c.durationSeconds*24))throw Error('Invalid scene timeline');t+=c.durationSeconds;}
 if(Math.abs(t-job.durationSeconds)>1e-6)throw Error('Incomplete timeline');
 const dir=path.join(root,job.id);await fs.mkdir(dir,{recursive:true,mode:0o700});const work=await fs.mkdtemp(path.join(dir,'work-'));const output=path.join(dir,'final.mp4');
 try{const song=await probe(job.songPath);if(!song.streams.some(s=>s.codec_type==='audio')||Number(song.format.duration)<t-.02)throw Error('Insufficient soundtrack');
 const offsets=job.clips.map((c,i)=>{
 const f=validateEdit(c.intelligence?.edit).beatCutFrames??0;
 if(f&&(i===0||c.intelligence?.singing!==false||job.clips[i-1].intelligence?.singing!==false))throw Error('Unsafe edit next to singing');
 return f;
 });offsets.push(0);
 const [w,h]=job.format==='vertical'?[768,1360]:[1360,768];const names=[];const quality=[];
 const tasks=job.clips.map((c,i)=>({
  c,i,frames:c.durationSeconds*24+offsets[i+1]-offsets[i],raw:path.join(work,'raw-'+c.number+'.mp4'),name:'clip-'+c.number+'.mp4'
 }));
 const chunks=async (items,limit,fn)=>{
  for(let i=0;i<items.length;i+=limit){
   const done=await Promise.allSettled(items.slice(i,i+limit).map(fn));
   const failure=done.find(r=>r.status==='rejected');if(failure)throw failure.reason;
  }
 };
 // Bound temp-disk usage for longer songs and keep cross-shot review in order.
 const configured=Number(process.env.CUTLOOPZ_EDIT_WORKERS??2);
 const parallel=Number.isInteger(configured)?Math.max(1,Math.min(4,configured)):2;
 const capacity=Math.max(2,parallel*2);
 let previousFile=null;
 for(let start=0;start<tasks.length;start+=capacity){
  const batch=tasks.slice(start,start+capacity);
  await chunks(batch,parallel,async ({c,raw})=>{
   await adapter.download(c.pilotId,raw);
   const p=await probe(raw),v=p.streams.find(s=>s.codec_type==='video');
   if(!v||duration(v)<c.durationSeconds-.042)throw Error('Short or invalid scene');
  });
  for(const {c,i,raw} of batch){
   if(reviewQuality){
    const result=await reviewQuality({file:raw,clip:c,identityReference:job.directionMethod?job.photoPath:null,previousFile:c.intelligence?.blocking?.carryAction?previousFile:null,previousClip:job.clips[i-1]});
    quality.push({scene:c.number,...result});
    await fs.writeFile(path.join(dir,'quality-review.json'),JSON.stringify(quality,null,2),{mode:0o600});
    if(result.verdict!=='pass'){const e=Error('OBIN visual review required');e.code='OBIN_SCENE_REJECTED';e.scene=c.number;e.pilotId=c.pilotId;e.issues=result.issues;throw e;}
   }
   const stale=previousFile;previousFile=raw;
   if(stale&&i===start)await fs.rm(stale,{force:true});
  }
  await chunks(batch,parallel,async ({c,raw,name,frames})=>{
   const source=synchronize?await synchronize({clip:c,input:raw,song:job.songPath,work}):raw;
   if(source!==raw){const p=await probe(source);const v=p.streams.find(s=>s.codec_type==='video');if(!v||Math.abs(duration(v)-c.durationSeconds)>.05)throw Error('Lip sync duration mismatch');if(reviewQuality){const r=await reviewQuality({file:source,clip:c,identityReference:job.directionMethod?job.photoPath:null});if(r.verdict!=='pass')throw Error('Post-sync visual review required');}}
   const seconds=frames/24,speed=frames/(c.durationSeconds*24);
   const edits=editFilters(c.intelligence?.edit,seconds).map(f=>','+f).join('');
   const vf='setpts='+speed+'*(PTS-STARTPTS),fps=24,scale='+w+':'+h+':force_original_aspect_ratio=decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1'+edits;
   await ff(['-filter_threads','1','-i',source,'-map','0:v:0','-an','-vf',vf,'-frames:v',String(frames),'-c:v','libx264','-threads','2','-preset','fast','-crf','18','-pix_fmt','yuv420p',path.join(work,name)]);
   const normalized=await probe(path.join(work,name));
   if(Number(normalized.streams[0].nb_frames)!==frames)throw Error('Scene frame count mismatch');
   if(raw!==previousFile)await fs.rm(raw,{force:true});
  });
  names.push(...batch.map(x=>x.name));
 }
 const list=path.join(work,'concat.txt');await fs.writeFile(list,names.map(n=>`file '${n}'`).join('\n'));const temp=path.join(work,'final.mp4');await ff(['-f','concat','-safe','1','-i',list,'-i',job.songPath,'-map','0:v:0','-map','1:a:0','-t',String(t),'-c:v','copy','-c:a','aac','-b:a','320k','-movflags','+faststart',temp]);const p=await probe(temp);const v=p.streams.find(s=>s.codec_type==='video'),a=p.streams.find(s=>s.codec_type==='audio');if(!v||!a||Number(v.nb_frames)!==t*24||Math.abs(duration(a)-t)>.08||Math.abs(duration(v)-t)>.05)throw Error('Final media verification failed');await ff(['-i',temp,'-f','null','-']);await fs.rename(temp,output);return {path:output,verified:true,technicalOnly:!reviewQuality,qualityReviewed:!!reviewQuality};
 }finally{await fs.rm(work,{recursive:true,force:true});}
};}
export async function customerDelivery({orders,user,id,root,now=Date.now()}){const o=orders.get(id);if(!user?.id||o?.userId!==user.id||!o.deliveryPath||o.reviewRequired)throw Error('Video unavailable');const expected=path.join(root,o.jobId,'final.mp4');if(o.deliveryPath!==expected||!/^[-a-f0-9]{36}$/.test(o.jobId))throw Error('Video unavailable');const real=await fs.realpath(expected);if(real!==expected)throw Error('Video unavailable');const s=await fs.stat(real);if(!s.isFile()||s.size<1||now-s.mtimeMs>=7*86400000)throw Error('Video expired');return {path:real,size:s.size,expiresAt:new Date(s.mtimeMs+7*86400000).toISOString()};}
