import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {lstat,realpath,mkdtemp,rm,writeFile,link,rename} from 'node:fs/promises';
import path from 'node:path';

const exec=promisify(execFile);
const run=(exe,args,timeout=120000)=>exec(exe,args,{timeout,maxBuffer:1024*1024,windowsHide:true});
const local=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,120}\.(?:mp4|wav|m4a|mp3|flac)$/i;
const shotId=/^[a-z0-9][a-z0-9-]{0,79}$/;
const demux=file=>({'.mp4':'mov','.m4a':'mov','.wav':'wav','.mp3':'mp3','.flac':'flac'})[path.extname(file).toLowerCase()];
// Picture-only effects on the fixed edit clock. Dissolve needs real outgoing source headroom.
const probe=async (file,select)=>JSON.parse((await run('ffprobe',['-v','error','-protocol_whitelist','file','-f',demux(file),'-select_streams',select,'-show_entries','stream=duration,codec_name,nb_frames,width,height:format=duration','-of','json',file],15000)).stdout);
export async function assembleLocalCut({root,plan,clips,soundtrack,output,format='vertical'}={}){
 if(typeof root!=='string'||!path.isAbsolute(root)||await realpath(root)!==root)throw Error('Canonical private local workspace required');
 const rootStat=await lstat(root);
 if(!rootStat.isDirectory()||(rootStat.mode&0o077)!==0)throw Error('Canonical private local workspace required');
 if(!['vertical','landscape'].includes(format)||!local.test(output??'')||!output.endsWith('.mp4'))throw Error('Invalid local output');
 const scenes=plan?.scenes;
 if(!Array.isArray(scenes)||!scenes.length||scenes.length>72||!clips||Array.isArray(clips)||Object.keys(clips).length!==scenes.length)throw Error('Invalid local scene manifest');
 const names=new Set();let at=0;
 for(const s of scenes){
  if(!s||typeof s.id!=='string'||!shotId.test(s.id)||names.has(s.id)||!Object.hasOwn(clips,s.id)||s.startMs!==at||!Number.isSafeInteger(s.endMs)||s.endMs<=at||s.endMs>576000||s.endMs*24%1000!==0)throw Error('Timeline must be contiguous and aligned to 24 fps');
  const trim=s.trimInMs??0;
  if(!Number.isSafeInteger(trim)||trim<0||trim>576000||trim*24%1000!==0)throw Error('Source trim must be bounded and aligned to 24 fps');
  if(typeof clips[s.id]!=='string'||!clips[s.id].toLowerCase().endsWith('.mp4'))throw Error('Local scene video must be MP4');
  const effect=s.edit?.transition,ms=s.edit?.durationMs,rate=s.speed??1,anchor=s.edit?.anchor??'after';
  if(!['before','after'].includes(anchor))throw Error('Invalid edit anchor');
  if(effect==='dissolve'&&anchor==='before'&&(rate!==1||trim<ms))throw Error('Before-cut dissolve requires exact unretimed incoming trim headroom');
  if(![.5,.75,1].includes(rate)||(rate!==1&&s.singing===true))throw Error('Unsupported source speed or visible-vocal slow motion');
  if(!['cut','fade','dissolve'].includes(effect)||!Number.isSafeInteger(ms)||(effect==='cut'?ms!==0:(!names.size||ms<250||ms>1000||ms*24%1000!==0||ms*2>s.endMs-at||ms*2>at-scenes[names.size-1].startMs)))throw Error('Invalid approved edit transition');
  names.add(s.id);at=s.endMs;
 }
 async function input(name){
  if(typeof name!=='string'||!local.test(name)||name===output)throw Error('Local media filename required');
  const p=path.join(root,name),stat=await lstat(p);
  if(!stat.isFile()||!stat.size||stat.size>1024**3||await realpath(p)!==p)throw Error('Unsafe or oversized local media');
  return p;
 }
 const outputPath=path.join(root,output);
 try{await lstat(outputPath);throw Error('Output already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
 const track=await input(soundtrack),paths=await Promise.all(scenes.map(s=>input(clips[s.id])));
 const song=await probe(track,'a:0'),duration=at/1000,ad=Number(song.streams?.[0]?.duration??song.format?.duration);
 if(!song.streams?.length||!Number.isFinite(ad)||ad<duration-.001)throw Error('Soundtrack is shorter than the approved edit or has no audio');
 const workspace=await mkdtemp(path.join(root,'.oacaa-cut-'));
 const [width,height]=format==='vertical'?[720,1280]:[1280,720];
 const ff=args=>run('ffmpeg',['-nostdin','-v','error','-xerror',...args]);
 try{
  const normalized=i=>path.join(workspace,'shot-'+i+'.mp4');
  const tail=i=>path.join(workspace,'tail-'+i+'.mp4');
  const enc=['-threads','2','-c:v','libx264','-bf','0','-video_track_timescale','24000','-preset','fast'];
  const count=async (file,n,i)=>{
   if(Number((await probe(file,'v:0')).streams?.[0]?.nb_frames)!==n)throw Error('Decoded video frame count insufficient for '+scenes[i].id);
  };
  for(let i=0;i<scenes.length;i++){
   const current=scenes[i],next=scenes[i+1];
   const frames=(current.endMs-current.startMs)*24/1000,head=(current.trimInMs??0)*24/1000,rate=current.speed??1;
   const outgoing=next?.edit.transition==='dissolve'&&next.edit.anchor!=='before'?next.edit.durationMs*24/1000:0;
   const ins=current.edit.transition==='fade'&&current.edit.anchor!=='before'?Math.ceil(current.edit.durationMs*24/2000):0;
   const outs=next?.edit.transition==='fade'?Math.floor(next.edit.durationMs*24/(next.edit.anchor==='before'?1000:2000)):0;
   const meta=await probe(paths[i],'v:0'),v=meta.streams?.[0],vd=Number(v?.duration??meta.format?.duration);
   if(!v?.width||!v?.height||v.width>8192||v.height>8192||!Number.isFinite(vd)||vd+1e-4<(head+Math.ceil((frames+outgoing)*rate))/24)throw Error('Missing, oversized, or too-short video for '+current.id);
   const base='fps=24,trim=start_frame='+head+',setpts=N/(24*TB*'+rate+'),fps=24,scale='+width+':'+height+':force_original_aspect_ratio=increase:force_divisible_by=2,crop='+width+':'+height+',setsar=1,format=yuv420p';
   const src=['-protocol_whitelist','file','-threads','2','-f',demux(paths[i]),'-i',paths[i],'-map','0:v:0','-an','-sn','-dn','-filter_threads','1'];
   await ff([...src,'-vf',base+(ins?',fade=t=in:n='+ins:'')+(outs?',fade=t=out:s='+Math.max(0,frames-outs-1)+':n='+outs:''),'-frames:v',String(frames),...enc,normalized(i)]);
   await count(normalized(i),frames,i);
   if(outgoing){
    await ff([...src,'-vf',base+',trim=start_frame='+frames+',setpts=N/(24*TB)','-frames:v',String(outgoing),...enc,tail(i)]);
    await count(tail(i),outgoing,i);
   }
   if(current.edit.transition==='dissolve'&&current.edit.anchor!=='before'){
    const mix=path.join(workspace,'mix-'+i+'.mp4'),d=current.edit.durationMs*24/1000;
    await ff(['-protocol_whitelist','file','-threads','2','-i',normalized(i),'-protocol_whitelist','file','-threads','2','-i',tail(i-1),'-filter_complex_threads','1','-filter_complex',"[0:v][1:v]blend=all_expr='A*min((N-1)/"+(d-1)+",1)+B*(1-min((N-1)/"+(d-1)+",1))':repeatlast=0[v]",'-map','[v]','-frames:v',String(frames),...enc,mix]);
    await count(mix,frames,i);
    await rename(mix,normalized(i));
   }
   if(next?.edit.transition==='dissolve'&&next.edit.anchor==='before'){
    const pre=path.join(workspace,'pre-'+i+'.mp4'),mix=path.join(workspace,'premix-'+i+'.mp4');
    const d=next.edit.durationMs*24/1000, lead=frames-d, start=(next.trimInMs-next.edit.durationMs)*24/1000;
    const incomingVideo=(await probe(paths[i+1],'v:0')).streams?.[0];
    if(!incomingVideo?.width||!incomingVideo?.height||incomingVideo.width>8192||incomingVideo.height>8192)throw Error('Missing or oversized incoming dissolve video');
    const preroll='fps=24,trim=start_frame='+start+',setpts=N/(24*TB),scale='+width+':'+height+':force_original_aspect_ratio=increase:force_divisible_by=2,crop='+width+':'+height+',setsar=1,format=yuv420p';
    await ff(['-protocol_whitelist','file','-threads','2','-f',demux(paths[i+1]),'-i',paths[i+1],'-map','0:v:0','-an','-filter_threads','1','-vf',preroll,'-frames:v',String(d),...enc,pre]);
    await count(pre,d,i+1);
    const alpha='max(0,min((N-1-'+lead+')/'+(d-1)+',1))';
    await ff(['-protocol_whitelist','file','-threads','2','-i',normalized(i),'-protocol_whitelist','file','-threads','2','-i',pre,'-filter_complex_threads','1','-filter_complex',"[1:v]tpad=start="+lead+":start_mode=clone[in];[0:v][in]blend=all_expr='A*(1-"+alpha+")+B*"+alpha+"':repeatlast=0[v]",'-map','[v]','-frames:v',String(frames),...enc,mix]);
    await count(mix,frames,i);
    await rename(mix,normalized(i));
   }
  }
  const manifest=path.join(workspace,'concat.txt'),final=path.join(workspace,'final.mp4');
  await writeFile(manifest,scenes.map((s,i)=>"file 'shot-"+i+".mp4'\nduration "+((s.endMs-s.startMs)/1000).toFixed(6)+"\n").join(''),{mode:0o600});
  await ff(['-protocol_whitelist','file','-f','concat','-safe','1','-i',manifest,'-protocol_whitelist','file','-f',demux(track),'-i',track,'-map','0:v:0','-map','1:a:0','-t',String(duration),'-map_metadata','-1','-c:v','copy','-c:a','aac','-ar','48000','-b:a','192k','-movflags','+faststart',final]);
  const video=(await probe(final,'v:0')).streams?.[0],audio=(await probe(final,'a:0')).streams?.[0];
  if(Number(video?.nb_frames)!==at*24/1000||audio?.codec_name!=='aac'||Math.abs(Number(audio?.duration)-duration)>.05||!audio?.duration)throw Error('Final local MP4 failed timeline validation');
  await link(final,outputPath); // atomic no-replace; never overwrite a reviewed cut.
  return {output,format,width,height,durationMs:at,fps:24,frames:at*24/1000,published:false};
 }finally{await rm(workspace,{recursive:true,force:true});}
}
