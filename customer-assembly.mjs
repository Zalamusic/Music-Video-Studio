import {requireVariableRenderSnapshot,variableClipEdit} from './customer-variable-production.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {editFilters,planFrameEdits} from './intelligence/obin-editing.mjs';
import {compareSoundtrack,readPictureSignals} from './intelligence/obin-assembly-verification.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {promises as fs} from 'node:fs';
import path from 'node:path';
const run=promisify(execFile);
const ff=async args=>run('ffmpeg',['-nostdin','-v','error','-xerror','-y',...args],{timeout:900000,maxBuffer:1048576});
const probe=async p=>JSON.parse((await run('ffprobe',['-v','error','-show_streams','-show_format','-of','json',p],{timeout:30000})).stdout);
const duration=s=>Number(s?.duration);
function finiteNear(a,b,delta){return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=delta;}
function fpsValue(value){const [a,b]=String(value).split('/').map(Number);return a/b;}
// Local mechanical signals, not a creative failure verdict or a request to rerender.
export function ocmeSignals(signals,clips){
 const result=[];
 for(const c of clips.slice(0,72)){
  const start=c.startSeconds,end=start+c.durationSeconds,issues=[];
  if((signals?.freeze??[]).some(x=>Number.isFinite(x.start)&&x.start<end&&Math.min(end,x.end??end)-Math.max(start,x.start)>=.8))issues.push('near-static span');
  if((signals?.dark??[]).some(x=>Number.isFinite(x.start)&&x.start<end&&Math.min(end,x.end)-Math.max(start,x.start)>=.5))issues.push('near-black span');
  if(issues.length)result.push({number:c.number,issues});
 }
 return result;
}
export function createAssembly({root,adapter,reviewQuality,synchronize}){return async job=>{
 if(!path.isAbsolute(root)||!/^[-a-f0-9]{36}$/.test(job.id)||job.status!=='ready'||!job.clips?.length)throw Error('Invalid assembly job');
 if(job.oacaaVariable){
  const v=requireVariableRenderSnapshot(job.oacaaVariable);
  if(v.durationSeconds!==job.durationSeconds||v.format!==job.format||v.shots.length!==job.clips.length||v.shots.some((s,i)=>{
   const c=job.clips[i];
   return c.variableRenderKey!==s.renderKey||c.startSeconds!==s.startMs/1000||c.durationSeconds!==s.sourceMs/1000||
    c.intelligence?.singing!==s.singing||fingerprint(c.intelligence?.edit??null)!==fingerprint(variableClipEdit(s));
  }))throw Error('Approved variable picture edit changed before assembly');
 }
 let t=0;for(const [i,c] of job.clips.entries()){if(c.number!==i+1||c.status!=='ready'||!c.pilotId||Math.abs(c.startSeconds-t)>1e-6||!Number.isFinite(c.durationSeconds)||c.durationSeconds<=0||!Number.isInteger(c.durationSeconds*24))throw Error('Invalid scene timeline');t+=c.durationSeconds;}
 if(Math.abs(t-job.durationSeconds)>1e-6)throw Error('Incomplete timeline');
 const dir=path.join(root,job.id);await fs.mkdir(dir,{recursive:true,mode:0o700});const work=await fs.mkdtemp(path.join(dir,'work-'));const output=path.join(dir,'final.mp4');
 try{const song=await probe(job.songPath);if(!song.streams.some(s=>s.codec_type==='audio')||Number(song.format.duration)<t-.02)throw Error('Insufficient soundtrack');
 const frameEdits=planFrameEdits(job.clips);
 // Exact 9:16 or 16:9 display geometry; dimensions remain close to the
 // existing ~768p policy and are even for yuv420p/H.264.
 const [w,h]=job.format==='vertical'?[774,1376]:[1376,774];
 const names=[],quality=[],reports=[];
 const tasks=job.clips.map((c,i)=>({
  c,i,...frameEdits[i],raw:path.join(work,'raw-'+c.number+'.mp4'),name:'clip-'+c.number+'.mp4'
 }));
 const persistQuality=()=>fs.writeFile(path.join(dir,'quality-review.json'),JSON.stringify(quality,null,2),{mode:0o600});
 const rejectScene=(c,result,postSync=false)=>{
  const e=Error(postSync?'Post-sync visual review required':'OBIN visual review required');
  // An editorial/postprocess issue must not automatically regenerate the
  // source shot, which can waste a paid request and hide the actual failure.
  if(!postSync)e.code='OBIN_SCENE_REJECTED';
  e.scene=c.number;e.pilotId=c.pilotId;e.issues=result.issues;throw e;
 };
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
   if(!v||!Number.isFinite(duration(v))||duration(v)<c.durationSeconds-.042)throw Error('Short or invalid scene');
  });
  for(const {c,i,raw} of batch){
   if(reviewQuality){
    const result=await reviewQuality({file:raw,clip:c,identityReference:job.directionMethod?job.photoPath:null,previousFile:c.intelligence?.blocking?.carryAction?previousFile:null,previousClip:job.clips[i-1]});
    quality.push({scene:c.number,stage:'source-visual-samples',...result});
    await persistQuality();
    if(result.verdict!=='pass')rejectScene(c,result);
   }
   const stale=previousFile;previousFile=raw;
   if(stale&&i===start)await fs.rm(stale,{force:true});
  }
  await chunks(batch,parallel,async ({c,i,raw,name,frames,sourceSeconds,startFrame,beatCutFrames,edit})=>{
   const synched=synchronize?await synchronize({job,clip:c,input:raw,song:job.songPath,work}):raw;
   // A synchronizer may return a path or a manifest with a path; accepting
   // either preserves the original injection contract.
   const source=typeof synched==='string'?synched:synched?.path;
   if(!source)throw Error('Lip sync output path missing');
   let postSyncReview=null;
   if(source!==raw){
    const p=await probe(source);const v=p.streams.find(s=>s.codec_type==='video');
    if(!v||!finiteNear(duration(v),c.durationSeconds,.05))throw Error('Lip sync duration mismatch');
    if(reviewQuality){
     postSyncReview=await reviewQuality({file:source,clip:c,identityReference:job.directionMethod?job.photoPath:null});
     if(postSyncReview.verdict!=='pass'){
      // Keep the visual sample result available even if the edit cannot ship.
      await fs.writeFile(path.join(dir,'post-sync-review-'+c.number+'.json'),JSON.stringify(postSyncReview,null,2),{mode:0o600});
      rejectScene(c,postSyncReview,true);
     }
    }
   }
   const seconds=frames/24,speed=seconds/sourceSeconds;
   const edits=editFilters(edit,seconds,frames).map(f=>','+f).join('');
   // A guarded slow-motion insert uses a shorter source window and remaps its
   // timestamps; original track audio never enters the picture edit.
   const trim=edit.kind==='slow-motion'?'trim=duration='+sourceSeconds+',':'';
   const vf=trim+'setpts='+speed+'*(PTS-STARTPTS),fps=24,tpad=stop_mode=clone:stop=1,scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1'+edits;
   await ff(['-filter_threads','1','-i',source,'-map','0:v:0','-an','-vf',vf,'-frames:v',String(frames),'-c:v','libx264','-threads','2','-preset','fast','-crf','18','-pix_fmt','yuv420p',path.join(work,name)]);
   const normalized=await probe(path.join(work,name));
   if(Number(normalized.streams[0].nb_frames)!==frames)throw Error('Scene frame count mismatch');
   reports[i]={scene:c.number,sourceStartSeconds:c.startSeconds,sourceSeconds,firstFrame:startFrame,frames,beatCutFrames,edit,
    visibleVocals:c.intelligence?.singing===true?'planned':c.intelligence?.singing===false?'not-planned':'unspecified',
    lipSyncProcessing:source===raw?'no-postprocess':'postprocess-applied',lipSyncAccuracy:'not-measured',postSyncReview};
   if(raw!==previousFile)await fs.rm(raw,{force:true});
  });
  names.push(...batch.map(x=>x.name));
 }
 const list=path.join(work,'concat.txt');
 await fs.writeFile(list,names.map((n,i)=>`file '${n}'\nduration ${(reports[i].frames/24).toFixed(8)}`).join('\n'));
 const temp=path.join(work,'final.mp4');
 await ff(['-f','concat','-safe','1','-i',list,'-i',job.songPath,'-map','0:v:0','-map','1:a:0','-t',String(t),'-c:v','copy','-c:a','aac','-b:a','320k','-movflags','+faststart',temp]);
 const p=await probe(temp),v=p.streams.find(s=>s.codec_type==='video'),a=p.streams.find(s=>s.codec_type==='audio');
 if(!v||!a||v.width!==w||v.height!==h||!finiteNear(fpsValue(v.avg_frame_rate),24,.01)||Number(v.nb_frames)!==t*24
   ||!finiteNear(duration(a),t,.08)||!finiteNear(duration(v),t,.05)||!finiteNear(Number(a.start_time),Number(v.start_time),.025))throw Error('Final media verification failed');
 // Decode both final streams and flag long near-black/static spans without
 // treating them as proof of poor direction or declaring natural motion.
 const {stderr}=await run('ffmpeg',['-nostdin','-v','info','-nostats','-xerror','-i',temp,'-map','0:v:0','-map','0:a:0',
  '-vf','scale=240:-2,blackdetect=d=0.5:pix_th=0.06,freezedetect=n=-55dB:d=0.8','-f','null','-'],
  {timeout:900000,maxBuffer:1048576});
 const pictureSignals=readPictureSignals(stderr);
 const soundtrack=await compareSoundtrack({original:job.songPath,final:temp,seconds:t,extract:async (file,start,length,rate)=>(await run('ffmpeg',[
  '-nostdin','-v','error','-ss',String(start),'-i',file,'-map','0:a:0','-t',String(length),'-ac','1','-ar',String(rate),'-f','s16le','pipe:1'
 ],{encoding:'buffer',maxBuffer:65536,timeout:30000})).stdout});
 const report={version:1,technical:{status:'verified',fullDecode:true,seconds:t,frames:Number(v.nb_frames),fps:24,width:w,height:h,
   videoCodec:v.codec_name,audioCodec:a.codec_name,soundtrack,pictureSignals},
  creative:{visualSamples:reviewQuality?'reviewed':'not-reviewed',sampleScope:reviewQuality?'sampled-still-frames-only':null,
   naturalMotion:'not-measured',lipSyncAccuracy:'not-measured',finalEditorialQuality:'not-assessed',
   notes:'A technically valid file is not confirmation of natural motion, singing accuracy, or cinematic quality.'},
  scenes:reports,visualReviews:quality};
 const reportPath=path.join(dir,'production-quality.json'),tempReport=path.join(work,'production-quality.json');
 await fs.writeFile(tempReport,JSON.stringify(report,null,2),{mode:0o600});
 await fs.rename(temp,output);
 await fs.rename(tempReport,reportPath);
 return {path:output,verified:true,technicalOnly:!reviewQuality,qualityReviewed:!!reviewQuality,qualityScope:report.creative,reportPath,...(job.ocmeProduction?{ocmeSignals:ocmeSignals(pictureSignals,job.clips)}:{})};
 }finally{await fs.rm(work,{recursive:true,force:true});}
};}
export async function customerDelivery({orders,user,id,root,now=Date.now()}){const o=orders.get(id);if(!user?.id||o?.userId!==user.id||!o.deliveryPath||o.reviewRequired)throw Error('Video unavailable');const expected=path.join(root,o.jobId,'final.mp4');if(o.deliveryPath!==expected||!/^[-a-f0-9]{36}$/.test(o.jobId))throw Error('Video unavailable');const real=await fs.realpath(expected);if(real!==expected)throw Error('Video unavailable');const s=await fs.stat(real);if(!s.isFile()||s.size<1||now-s.mtimeMs>=7*86400000)throw Error('Video expired');return {path:real,size:s.size,expiresAt:new Date(s.mtimeMs+7*86400000).toISOString()};}
