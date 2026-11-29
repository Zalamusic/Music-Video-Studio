import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {promises as fs} from 'node:fs';
import path from 'node:path';
const run=promisify(execFile);
const ff=async args=>run('ffmpeg',['-nostdin','-v','error','-xerror','-y',...args],{timeout:900000,maxBuffer:1048576});
const probe=async p=>JSON.parse((await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],{timeout:30000})).stdout);
const duration=s=>Number(s?.duration);
export function createAssembly({root,adapter}){return async job=>{
 if(!path.isAbsolute(root)||!/^[-a-f0-9]{36}$/.test(job.id)||job.status!=='ready'||!job.clips?.length)throw Error('Invalid assembly job');
 let t=0;for(const [i,c] of job.clips.entries()){if(c.number!==i+1||c.status!=='ready'||!c.pilotId||Math.abs(c.startSeconds-t)>1e-6||!Number.isFinite(c.durationSeconds)||c.durationSeconds<=0||!Number.isInteger(c.durationSeconds*24))throw Error('Invalid scene timeline');t+=c.durationSeconds;}
 if(Math.abs(t-job.durationSeconds)>1e-6)throw Error('Incomplete timeline');
 const dir=path.join(root,job.id);await fs.mkdir(dir,{recursive:true,mode:0o700});const work=await fs.mkdtemp(path.join(dir,'work-'));const output=path.join(dir,'final.mp4');
 try{const song=await probe(job.songPath);if(!song.streams.some(s=>s.codec_type==='audio')||Number(song.format.duration)<t-.02)throw Error('Insufficient soundtrack');
 const [w,h]=job.format==='vertical'?[768,1360]:[1360,768];const names=[];
 for(const c of job.clips){const raw=path.join(work,`raw-${c.number}.mp4`);await adapter.download(c.pilotId,raw);const p=await probe(raw);const v=p.streams.find(s=>s.codec_type==='video');if(!v||duration(v)<c.durationSeconds-.042)throw Error('Short or invalid scene');const name=`clip-${c.number}.mp4`;await ff(['-i',raw,'-map','0:v:0','-an','-vf',`fps=24,scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`,'-frames:v',String(c.durationSeconds*24),'-c:v','libx264','-threads','2','-preset','fast','-crf','18','-pix_fmt','yuv420p',path.join(work,name)]);const normalized=await probe(path.join(work,name));if(Number(normalized.streams[0].nb_frames)!==c.durationSeconds*24)throw Error('Scene frame count mismatch');names.push(name);}
 const list=path.join(work,'concat.txt');await fs.writeFile(list,names.map(n=>`file '${n}'`).join('\n'));const temp=path.join(work,'final.mp4');await ff(['-f','concat','-safe','1','-i',list,'-i',job.songPath,'-map','0:v:0','-map','1:a:0','-t',String(t),'-c:v','copy','-c:a','aac','-b:a','320k','-movflags','+faststart',temp]);const p=await probe(temp);const v=p.streams.find(s=>s.codec_type==='video'),a=p.streams.find(s=>s.codec_type==='audio');if(!v||!a||Number(v.nb_frames)!==t*24||Math.abs(duration(a)-t)>.08||Math.abs(duration(v)-t)>.05)throw Error('Final media verification failed');await ff(['-i',temp,'-f','null','-']);await fs.rename(temp,output);return {path:output,verified:true,technicalOnly:true};
 }finally{await fs.rm(work,{recursive:true,force:true});}
};}
export async function customerDelivery({orders,user,id,root,now=Date.now()}){const o=orders.get(id);if(!user?.id||o?.userId!==user.id||!o.deliveryPath||o.reviewRequired)throw Error('Video unavailable');const expected=path.join(root,o.jobId,'final.mp4');if(o.deliveryPath!==expected||!/^[-a-f0-9]{36}$/.test(o.jobId))throw Error('Video unavailable');const real=await fs.realpath(expected);if(real!==expected)throw Error('Video unavailable');const s=await fs.stat(real);if(!s.isFile()||now-s.mtimeMs>=7*86400000)throw Error('Video expired');return {path:real,size:s.size};}
