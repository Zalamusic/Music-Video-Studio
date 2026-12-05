import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,realpath,stat} from 'node:fs/promises';
import path from 'node:path';

const MAX_ASSETS=32, MAX_TIMES=8, MAX_MS=360200, MAX_BYTES=180*1024*1024;
const ID=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/, HASH=/^[a-f0-9]{64}$/;
const codecs={
 video:new Map([['.mp4','mov'],['.mov','mov'],['.webm','matroska']]),
 audio:new Map([['.mp3','mp3'],['.m4a','mov'],['.wav','wav'],['.flac','flac'],['.ogg','ogg']]),
 reference:new Map([['.png','png_pipe'],['.jpg','jpeg_pipe'],['.jpeg','jpeg_pipe'],['.webp','webp_pipe']]),
};
const allowedVideo=new Set(['h264','hevc','av1','vp8','vp9','mpeg4','prores']);
const allowedAudio=new Set(['aac','opus','vorbis','mp3','flac','alac','pcm_s16le','pcm_s24le','pcm_s32le','pcm_f32le','pcm_u8']);
const allowedImages=new Set(['mjpeg','png','webp']);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const int=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const fail=why=>{throw Error('OACAA media evidence: '+why);};
const sec=ms=>(ms/1000).toFixed(3);
const round=x=>Number(x.toFixed(5));
const allowedFields=new Set(['id','kind','path','timestampMs','expectedDurationMs','expectedSha256']);
const abs=x=>typeof x==='string'&&path.isAbsolute(x)&&path.resolve(x)===x&&!x.includes('\0')&&!/^[a-z]+:/i.test(x);
const contains=(root,p)=>abs(p)&&p.startsWith(root+path.sep);
const number=x=>typeof x==='number'?x:typeof x==='string'&&x.trim()?Number(x):NaN;
function asDuration(s){
 const d=number(s)*1000;
 return Number.isFinite(d)&&d>=1&&d<=MAX_MS?Math.round(d):null;
}
function streamStart(s){const n=number(s?.start_time)*1000;return Number.isFinite(n)&&Math.abs(n)<=MAX_MS?Math.round(n):null;}
function rate(x){
 if(typeof x!=='string'||!/^\d{1,8}\/\d{1,8}$/.test(x))return null;
 const [n,d]=x.split('/').map(Number),f=n/d;
 return Number.isFinite(f)&&f>0&&f<=240?round(f):null;
}
function config(demuxer){
 // No file/HTTP protocol is available to the media parser; only the one inherited
 // OS file descriptor and its own stdio. MOV external track refs also disabled.
 return ['-protocol_whitelist','fd,pipe','-probesize','2097152','-analyzeduration','2000000',
  '-f',demuxer,...(demuxer==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','3'];
}
async function invoke(bin,argv,base,{timeout=12000,maxOut=65536,maxErr=65536}={}){
 // Independent read position on an already verified regular file; no user-supplied
 // filename or shell expansion is passed to FFmpeg/FFprobe.
 const fd=await open('/proc/self/fd/'+base.fd,constants.O_RDONLY);
 try {
  return await new Promise((resolve,reject)=>{
   const env={PATH:process.env.PATH??'/usr/bin:/bin',LANG:'C',LC_ALL:'C',AV_LOG_FORCE_NOCOLOR:'1',CUDA_VISIBLE_DEVICES:''};
   const child=spawn(bin,argv,{env,windowsHide:true,stdio:['ignore','pipe','pipe',fd.fd]});
   const out=[],err=[];let nOut=0,nErr=0,killed=false;
   function stop(){if(!killed){killed=true;child.kill('SIGKILL');}}
   const timer=setTimeout(stop,timeout);timer.unref();
   child.stdout.on('data',b=>{nOut+=b.length;if(nOut>maxOut)stop();else out.push(b);});
   child.stderr.on('data',b=>{nErr+=b.length;if(nErr>maxErr)stop();else err.push(b);});
   child.once('error',()=>{clearTimeout(timer);reject(Error('OACAA media evidence: local FFmpeg tooling unavailable'));});
   child.once('close',code=>{
    clearTimeout(timer);
    if(code!==0||killed)reject(Error('OACAA media evidence: media probe/decode rejected or exceeded its bounds'));
    else resolve({out:Buffer.concat(out),err:Buffer.concat(err)});
   });
  });
 }finally{await fd.close();}
}
function command(t,demux,verbosity,copyTimestamps=true){
 return ['-nostdin','-hide_banner','-loglevel',verbosity,'-xerror','-max_alloc','268435456',
  ...(copyTimestamps?['-copyts','-start_at_zero']:[]),'-threads','1','-filter_threads','1',...(t?['-ss',sec(t)]:[]),...config(demux),'-i','fd:'];
}
async function probe(fd,demux,kind){
 const entry='format=duration,start_time:stream=index,codec_type,codec_name,width,height,duration,start_time,avg_frame_rate,channels,sample_rate:stream_disposition=attached_pic';
 const r=await invoke('ffprobe',['-v','error','-max_alloc','268435456',...config(demux),'-show_entries',entry,'-of','json','fd:'],fd);
 let v;
 try{v=JSON.parse(r.out.toString('utf8'));}catch{fail('malformed local media metadata');}
 if(!Array.isArray(v.streams)||!v.streams.length||v.streams.length>12)fail('unsupported media streams');
 const videos=v.streams.filter(s=>s.codec_type==='video'&&s.disposition?.attached_pic!==1),
   audio=v.streams.filter(s=>s.codec_type==='audio'),vs=videos[0],as=audio[0],
   validIndex=s=>int(s?.index,0,31);
 if(videos.length>1||audio.length>1||v.streams.some(s=>!validIndex(s)))fail('select an unambiguous media track before review');
 if(kind==='reference'&&(videos.length!==1||audio.length||!allowedImages.has(vs.codec_name))||
    kind==='video'&&(videos.length!==1||!allowedVideo.has(vs.codec_name))||
    kind==='audio'&&(audio.length!==1||videos.length))fail('media type does not match approved asset role');
 if(vs&&(!int(vs.width,24,8192)||!int(vs.height,24,8192)||vs.width*vs.height>20e6))fail('unsupported decoded picture dimensions');
 if(as&&(!allowedAudio.has(as.codec_name)||!int(as.channels,1,8)||!int(number(as.sample_rate),8000,192000)))fail('unsupported audio track');
 const containerStart=streamStart(v.format),streamTiming=asDuration((kind==='audio'?as:vs)?.duration),
  containerTiming=asDuration(v.format?.duration);
 const durationMs=kind==='reference'?null:streamTiming??containerTiming;
 if(kind!=='reference'&&(durationMs===null||containerStart!==null&&Math.abs(containerStart)>30000))fail('media duration or timestamp origin unsupported');
 return {video:vs?{index:vs.index,width:vs.width,height:vs.height,codec:vs.codec_name,fps:kind==='video'?rate(vs.avg_frame_rate):null,startMs:streamStart(vs),durationMs:asDuration(vs.duration)}:null,
  audio:as?{index:as.index,channels:as.channels,sampleRateHz:number(as.sample_rate),codec:as.codec_name,startMs:streamStart(as),durationMs:asDuration(as.duration)}:null,
  durationMs,durationEvidence:kind==='reference'?'not-applicable-still':streamTiming!==null?'stream-reported':'container-reported',containerStart};
}
// These are compact whole-frame statistics from a reduced 48x48 CPU grid.
// They are not protected-trait/face descriptors, semantic labels, or optical flow.
const GRID=48, TILES=4, TILE_SIZE=GRID/TILES, RANGE=5;
function spatialStats(rgb){
 const gray=new Float32Array(GRID*GRID),ts=Array.from({length:TILES*TILES},()=>({n:0,luma:0,edges:0,edgeN:0}));
 let dx=0,dy=0,edgeCount=0,edgeSum=0;
 for(let i=0;i<gray.length;i++){
  gray[i]=(.2126*rgb[i*3]+.7152*rgb[i*3+1]+.0722*rgb[i*3+2])/255;
  const x=i%GRID,y=Math.floor(i/GRID),t=ts[Math.floor(y/TILE_SIZE)*TILES+Math.floor(x/TILE_SIZE)];
  t.luma+=gray[i];t.n++;
  if(x&&y){
   const h=Math.abs(gray[i]-gray[i-1]),v=Math.abs(gray[i]-gray[i-GRID]),m=(h+v)/2;
   dx+=h;dy+=v;edgeSum+=m;edgeCount++;
   t.edges+=m;t.edgeN++;
  }
 }
 return {gray,metrics:{method:'whole-frame-downsampled-gradients-v1',gridPx:GRID,tileRows:TILES,tileColumns:TILES,
  edgeEnergy:round(edgeSum/edgeCount),horizontalGradientMean:round(dx/edgeCount),verticalGradientMean:round(dy/edgeCount),
  tiles:ts.map(t=>({lumaMean:round(t.luma/t.n),edgeEnergy:round(t.edges/t.edgeN)}))}};
}
function alignment(before,after,a,b){
 const gap=b.observedMs-a.observedMs;
 const weak=why=>({kind:'bounded-global-translation-proxy',confidence:'unsupported',reason:why,shiftXGridPx:null,shiftYGridPx:null});
 if(!int(gap,1,500))return weak(gap<=0?'same-decoded-frame':'samples-too-far-apart');
 if(Math.min(a.spatial.edgeEnergy,b.spatial.edgeEnergy)<.018)return weak('insufficient-texture');
 const centered=offset=>{
  let sum=0,sm=0,n=0;
  for(let y=RANGE;y<GRID-RANGE;y++)
   for(let x=RANGE;x<GRID-RANGE;x++){const d=after[(y+offset.dy)*GRID+x+offset.dx]-before[y*GRID+x];sum+=d;sm+=d*d;n++;}
  return Math.sqrt(Math.max(0,sm/n-(sum/n)**2));
 };
 const results=[];
 for(let dy=-RANGE;dy<=RANGE;dy++)for(let dx=-RANGE;dx<=RANGE;dx++)results.push({dx,dy,cost:centered({dx,dy})});
 const noMove=results.find(c=>!c.dx&&!c.dy);
 results.sort((x,y)=>x.cost-y.cost||Math.hypot(x.dx,x.dy)-Math.hypot(y.dx,y.dy));
 const best=results[0],alt=results[1],gain=(noMove.cost-best.cost)/Math.max(.002,noMove.cost),
   unique=(alt.cost-best.cost)/Math.max(.002,alt.cost);
 const result=(confidence,reason)=>({kind:'bounded-global-translation-proxy',confidence,reason,
  shiftXGridPx:confidence==='supported'?best.dx:null,shiftYGridPx:confidence==='supported'?best.dy:null,
  centeredResidual:round(best.cost),reductionVsStatic:round(gain),bestVsAlternate:round(unique)});
 if(Math.abs(best.dx)===RANGE||Math.abs(best.dy)===RANGE)return result('weak','fit-at-search-edge');
 if(best.cost>.13)return result('weak','scene-change-or-nonrigid-content');
 if(!best.dx&&!best.dy&&noMove.cost<.025&&unique>.18)return result('supported','sampled-static-fit');
 if(gain>=.28&&unique>=.16&&best.cost<.13)return result('supported','sampled-translation-fit');
 return result('weak','ambiguous-alignment');
}
function temporalPair(previous,current){
 const {descriptor:a,gray:before}=previous,{descriptor:b,gray:after}=current;
 const sums=new Float64Array(TILES*TILES),counts=new Uint16Array(TILES*TILES);
 let diff=0;
 for(let i=0;i<before.length;i++){
  const x=i%GRID,y=Math.floor(i/GRID),t=Math.floor(y/TILE_SIZE)*TILES+Math.floor(x/TILE_SIZE);
  const d=Math.abs(before[i]-after[i]);diff+=d;sums[t]+=d;counts[t]++;
 }
 return {fromMs:a.observedMs,toMs:b.observedMs,gapMs:b.observedMs-a.observedMs,meanLumaDelta:round(b.lumaMean-a.lumaMean),
  lumaMeanAbsDifference:round(diff/before.length),edgeEnergyDelta:round(b.spatial.edgeEnergy-a.spatial.edgeEnergy),
  tileLumaAbsDifference:Array.from(sums,(x,i)=>round(x/counts[i])),motionProxy:alignment(before,after,a,b)};
}
async function frame(fd,demux,metadata,requestedMs,prior,kind) {
 const r=await invoke('ffmpeg',[...command(requestedMs,demux,'info'),'-map','0:'+metadata.video.index,'-an','-sn','-dn',
  '-vf','scale='+GRID+':'+GRID+',format=rgb24,showinfo','-frames:v','1','-threads','1','-f','rawvideo','pipe:1'],fd,{maxOut:GRID*GRID*3});
 if(r.out.length!==GRID*GRID*3)fail('requested frame did not decode');
 const pts=/\bpts_time:\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?=\s)/i.exec(r.err.toString('utf8'));
 const observedMs=pts?Math.round(number(pts[1])*1000):null;
 // An actual timestamp is retained, never silently replaced with the seek request.
 if(kind==='video'&&(observedMs===null||observedMs<0||observedMs>metadata.durationMs+180||
   observedMs<requestedMs-100||observedMs-requestedMs>Math.max(250,metadata.video.fps?Math.ceil(2000/metadata.video.fps):400)))
   fail('decoded frame timestamp exceeded selection tolerance');
 const n=r.out.length/3,sums=[0,0,0];let y=0,y2=0,mad=0;
 for(let i=0;i<r.out.length;i+=3){
  for(let c=0;c<3;c++){sums[c]+=r.out[i+c];if(prior)mad+=Math.abs(r.out[i+c]-prior[i+c]);}
  const l=(.2126*r.out[i]+.7152*r.out[i+1]+.0722*r.out[i+2])/255;y+=l;y2+=l*l;
 }
 const {gray,metrics}=spatialStats(r.out);
 return {pixels:r.out,gray,descriptor:{requestedMs,observedMs:kind==='video'?observedMs:null,lumaMean:round(y/n),spatial:metrics,
  lumaStd:round(Math.sqrt(Math.max(0,y2/n-(y/n)**2))),meanRgb:sums.map(x=>round(x/n)),rgbMadFromPrior:prior?round(mad/(r.out.length*255)):null}};
}
async function audioWindow(fd,demux,metadata,requestedMs,availableEndMs){
 const t=Math.min(250,availableEndMs-requestedMs),sampleRateHz=8000;
 const r=await invoke('ffmpeg',[...command(requestedMs,demux,'error',false),'-map','0:'+metadata.audio.index,
  '-vn','-sn','-dn','-t',sec(t),'-ac','1','-ar',String(sampleRateHz),'-f','s16le','pipe:1'],fd,{maxOut:6144});
 if(r.out.length%2||r.out.length<2)fail('requested audio window did not decode');
 const decodedSamples=r.out.length/2;
 if(decodedSamples>t*8+16||decodedSamples<Math.min(64,t*4))fail('decoded audio window exceeded timing tolerance');
 let sum=0,peak=0;
 for(let i=0;i<r.out.length;i+=2){const x=r.out.readInt16LE(i)/32768;sum+=x*x;peak=Math.max(peak,Math.abs(x));}
 return {requestedMs,windowMsRequested:t,decodedSamples,sampleRateHz,rms:round(Math.sqrt(sum/decodedSamples)),peak:round(peak)};
}
async function sha256(file,size) {
 const hash=createHash('sha256'),buf=Buffer.alloc(128*1024);
 let pos=0;
 while(pos<size){
  const {bytesRead}=await file.read(buf,0,Math.min(buf.length,size-pos),pos);
  if(!bytesRead)fail('media changed while reading');
  hash.update(buf.subarray(0,bytesRead));pos+=bytesRead;
 }
 return hash.digest('hex');
}
async function openPrivate(root,p){
 if(!contains(root,p)||await realpath(p)!==p)fail('asset is not a canonical private file');
 const fd=await open(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=await fd.stat({bigint:true});
  if(!st.isFile()||st.nlink!==1n||st.size<8n||st.size>BigInt(MAX_BYTES))fail('unbounded, linked, or nonregular local asset');
  return {fd,st};
 }catch(e){await fd.close();throw e;}
}
function ident(a,b){
 return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.nlink===b.nlink;
}

async function measure(root,a){
 const demux=codecs[a.kind].get(path.extname(a.path).toLowerCase());
 if(!demux)fail('unsupported private media extension for that asset role');
 const {fd,st}=await openPrivate(root,a.path);
 try{
  const metadata=await probe(fd,demux,a.kind),{durationMs,durationEvidence}=metadata;
  if(a.expectedDurationMs!==undefined&&(durationMs===null||Math.abs(durationMs-a.expectedDurationMs)>150))fail('measured duration does not meet approval tolerance');
  const defaults=[0,...[.25,.5,.8].map(k=>Math.floor(durationMs*k))];
  // Near-neighbor samples can support a motion proxy; wide gaps never do.
  if(a.kind==='video'&&durationMs>=600)defaults.push(defaults[1]+167,defaults[2]+167);
  const times=a.timestampMs??(a.kind==='reference'?[0]:[...new Set(defaults)].filter(t=>t<durationMs).sort((a,b)=>a-b));
  if(times.some(t=>a.kind==='reference'?t!==0:t>=durationMs))fail('sample seek is outside the local media duration');
  const audioStart=metadata.audio?Math.max(0,(metadata.audio.startMs??0)-(metadata.containerStart??0)):0;
  const audioEnd=metadata.audio?.durationMs==null?durationMs:Math.min(durationMs,audioStart+metadata.audio.durationMs);
  const frames=[],audioWindows=[],pairs=[];let prior=null;
  for(const t of times){
   if(metadata.video){
    const row=await frame(fd,demux,metadata,t,prior?.pixels,a.kind);
    if(prior&&a.kind==='video')pairs.push(temporalPair(prior,row));
    prior=row;frames.push(row.descriptor);
   }
   if(metadata.audio&&durationMs&&t>=audioStart&&t<audioEnd)audioWindows.push(await audioWindow(fd,demux,metadata,t,audioEnd));
  }
  if(a.kind==='audio'&&!audioWindows.length)fail('no sample audio window was decoded');
  const checksum=await sha256(fd,Number(st.size));
  if(a.expectedSha256!==undefined&&a.expectedSha256!==checksum)fail('asset does not match its approved fingerprint');
  if(!ident(st,await fd.stat({bigint:true}))||await realpath(a.path)!==a.path||!ident(st,await stat(a.path,{bigint:true})))fail('asset changed during inspection');
  const track=x=>{if(x===null)return null;const {index,...attrs}=x;return attrs;};
  return {id:a.id,kind:a.kind,sha256:checksum,durationMs,durationEvidence,observed:{bytes:Number(st.size),video:track(metadata.video),audio:track(metadata.audio),
   frames,audioWindows,temporal:a.kind==='video'?{method:'sparse-sampled-luma-motion-proxy-v1',gridPx:GRID,
    evidenceType:'whole-frame-statistics-and-fit-heuristic',sampleCount:frames.length,pairs}:null}};
 }finally{await fd.close();}
}
function infer(a){
 const out=[];
 const {audio,video}=a.observed;
 if(a.kind==='video'&&video?.durationMs!=null&&audio?.durationMs!=null&&Math.abs(video.durationMs-audio.durationMs)>180)
  out.push({id:a.id,atMs:null,category:'reported-track-span-difference',evidenceType:'threshold-proxy',confidence:'heuristic'});
 for(const f of a.observed.frames){
  if(f.lumaMean<=.035)out.push({id:a.id,atMs:f.observedMs,category:'near-black-sample',evidenceType:'threshold-proxy',confidence:'heuristic'});
  if(f.rgbMadFromPrior>=.27)out.push({id:a.id,atMs:f.observedMs,category:'large-sampled-picture-change',evidenceType:'threshold-proxy',confidence:'heuristic'});
 }
 for(const w of a.observed.audioWindows)if(w.rms<=.002)out.push({id:a.id,atMs:w.requestedMs,category:'low-level-sampled-audio',evidenceType:'threshold-proxy',confidence:'heuristic'});
 return out;
}
/** Local-only CPU media observations. Does not identify faces, prove matching wardrobe,
 * infer action or lip-sync quality, or report a completed render from an external service.
 */
export async function collectMediaEvidence(input){
 if(!object(input)||Object.keys(input).some(k=>!['root','assets'].includes(k)))fail('unsupported evidence request');
 const {root,assets}=input;
 if(!abs(root)||root===path.parse(root).root)fail('canonical private root required');
 try{const d=await stat(root);if(await realpath(root)!==root||!d.isDirectory()||(d.mode&0o077)!==0)fail('canonical mode-0700 private root required');}
 catch(e){if(/^OACAA media evidence:/.test(e.message))throw e;fail('canonical mode-0700 private root required');}
 if(!Array.isArray(assets)||!assets.length||assets.length>MAX_ASSETS)fail('expected a bounded list of private assets');
 const seen=new Set(),files=new Set();
 for(const a of assets){
  if(!object(a)||Object.keys(a).some(k=>!allowedFields.has(k))||typeof a.id!=='string'||!ID.test(a.id)||seen.has(a.id)||
    !Object.hasOwn(codecs,a.kind)||!contains(root,a.path)||files.has(a.path)||
    a.expectedDurationMs!==undefined&&(!int(a.expectedDurationMs,1,MAX_MS)||a.kind==='reference')||
    a.expectedSha256!==undefined&&(typeof a.expectedSha256!=='string'||!HASH.test(a.expectedSha256))||
    a.timestampMs!==undefined&&(!Array.isArray(a.timestampMs)||!a.timestampMs.length||a.timestampMs.length>MAX_TIMES||
      Array.from(a.timestampMs).some((v,i)=>!int(v,0,MAX_MS)||i&&v<=a.timestampMs[i-1])))
   fail('invalid private asset identity, path, timings or fingerprint');
  seen.add(a.id);files.add(a.path);
 }
 const rows=[];
 for(const a of assets){try{rows.push(await measure(root,a));}
  catch(e){if(typeof e?.message==='string'&&e.message.startsWith('OACAA media evidence:'))throw e;fail('refused an unavailable or unsafe local asset');}
 }
 return {version:1,kind:'oacaa-local-media-evidence',assets:rows,inferences:rows.flatMap(infer),externalCalls:0};
}

/** Re-encode one previously measured frame for a separate, operator-approved use.
 * Does not itself authorize disclosure or upload. Bound to an exact private asset hash.
 */
export async function getApprovedMediaFrame({root,asset,evidence}={}){
 const id=asset?.id,kind=asset?.kind,source=asset?.path,digest=asset?.expectedSha256;
 const row=evidence?.kind==='oacaa-local-media-evidence'&&evidence.version===1&&Array.isArray(evidence.assets)?
  evidence.assets.find(x=>x?.id===id):evidence;
 const t=Array.isArray(asset?.timestampMs)&&asset.timestampMs.length===1?asset.timestampMs[0]:asset?.timestampMs??0;
 if(!abs(root)||root===path.parse(root).root||typeof id!=='string'||!ID.test(id)||!['video','reference'].includes(kind)||
   !contains(root,source)||typeof digest!=='string'||!HASH.test(digest)||row?.id!==id||row.kind!==kind||row.sha256!==digest||
   !int(t,0,MAX_MS)||(kind==='reference'&&t!==0))fail('thumbnail requires an exact approved local frame binding');
 const prior=Array.isArray(row.observed?.frames)?row.observed.frames.find(f=>f?.requestedMs===t):null;
 if(!prior||(kind==='video'&&!int(prior.observedMs,0,MAX_MS)))fail('thumbnail timestamp was not verified in approved media evidence');
 const demux=codecs[kind].get(path.extname(source).toLowerCase());
 if(!demux)fail('unsupported private media extension for thumbnail');
 let file;
 try{
  const d=await stat(root);
  if(await realpath(root)!==root||!d.isDirectory()||(d.mode&0o077)!==0)fail('canonical mode-0700 private root required');
  file=await openPrivate(root,source);
  const {fd,st}=file;
  if(await sha256(fd,Number(st.size))!==digest)fail('thumbnail source does not match its approved fingerprint');
  const metadata=await probe(fd,demux,kind);
  const r=await invoke('ffmpeg',[...command(t,demux,kind==='video'?'info':'error'),'-map','0:'+metadata.video.index,'-an','-sn','-dn',
   '-vf','scale=640:640:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,showinfo',
   '-frames:v','1','-threads','1','-c:v','mjpeg','-q:v','6','-f','image2pipe','pipe:1'],fd,{maxOut:512*1024});
  if(r.out.length<12||r.out.length>512*1024||r.out[0]!==255||r.out[1]!==216||
    r.out[r.out.length-2]!==255||r.out[r.out.length-1]!==217)fail('could not confirm bounded thumbnail JPEG');
  if(kind==='video'){
   const match=/\bpts_time:\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?=\s)/i.exec(r.err.toString('utf8'));
   if(!match||Math.abs(Math.round(number(match[1])*1000)-prior.observedMs)>2)fail('decoded thumbnail timestamp changed from approved evidence');
  }
  if(!ident(st,await fd.stat({bigint:true}))||await realpath(source)!==source||!ident(st,await stat(source,{bigint:true})))fail('thumbnail source changed during inspection');
  return {id,bytes:new Uint8Array(r.out),mimeType:'image/jpeg',approved:true};
 }catch(e){if(typeof e?.message==='string'&&e.message.startsWith('OACAA media evidence:'))throw e;fail('refused unavailable or unsafe thumbnail source');}
 finally{if(file)await file.fd.close();}
}
