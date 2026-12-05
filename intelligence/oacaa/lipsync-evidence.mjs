// CPU-only comparison evidence for exact reviewed small windows. No upload,
// model inference, automatic scoring approval or deploy controls.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants} from 'node:fs';
import {lstat,realpath,open} from 'node:fs/promises';
import path from 'node:path';
import {fingerprint,sha256,supportedKeys} from './canonical.mjs';

const fps=24, maxBytes=32*1024*1024;
const fmt={'.mp4':'mov','.wav':'wav'};
const exact=(x,k)=>supportedKeys(x,k)&&k.every(p=>Object.hasOwn(x,p));
const bounded=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const fail=why=>{throw Error('Lip-sync evidence: '+why);};
const round=x=>Number.isFinite(x)?Number(x.toFixed(6)):null;
const same=(a,b)=>['dev','ino','size','nlink','ctimeNs','mtimeNs'].every(k=>a[k]===b[k]);
async function attested(root,spec){
 if(!exact(spec,['file','sha256'])||!sha256(spec.sha256)||typeof spec.file!=='string'||
  !spec.file.startsWith(root+path.sep)||path.resolve(spec.file)!==spec.file||!fmt[path.extname(spec.file)]||
  await realpath(spec.file)!==spec.file)fail('exact canonical private member and checksum are required');
 const fd=await open(spec.file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const first=await fd.stat({bigint:true});
  if(!first.isFile()||first.nlink!==1n||first.size<16n||first.size>BigInt(maxBytes)||(first.mode&0o077n)!==0n)fail('invalid private member');
  const h=createHash('sha256');
  for await(const data of fd.createReadStream({autoClose:false,start:0}))h.update(data);
  if(h.digest('hex')!==spec.sha256||!same(first,await fd.stat({bigint:true})))fail('member did not match its approved checksum');
  return {fd,first,file:spec.file,type:fmt[path.extname(spec.file)]};
 }catch(e){await fd.close();throw e;}
}
async function invoke(asset,bin,args,inputModifier=[],maxOut=1024*1024){
 // Reopen as a distinct description: probe and decode must each start at zero.
 const current=await open('/proc/self/fd/'+asset.fd.fd,constants.O_RDONLY);
 try{
  return await new Promise((resolve,reject)=>{
   const protocol=['-protocol_whitelist','fd,pipe','-f',asset.type,...(asset.type==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','3','-i','fd:'];
   const command=[...(bin==='ffmpeg'?['-nostdin','-v','error','-xerror','-threads','1']:['-v','error']),...inputModifier,...protocol,...args];
   const proc=spawn(bin,command,{stdio:['ignore','pipe','pipe',current.fd],env:{PATH:process.env.PATH??'/usr/bin:/bin',LANG:'C',CUDA_VISIBLE_DEVICES:''}});
   const chunks=[];let size=0,err=0,failed=false;
   const end=()=>{failed=true;proc.kill('SIGKILL');};
   const timer=setTimeout(end,60000);
   proc.stdout.on('data',x=>{size+=x.length;if(size>maxOut)end();else chunks.push(x);});
   proc.stderr.on('data',x=>{err+=x.length;if(err>65536)end();});
   proc.once('error',()=>{clearTimeout(timer);reject(Error('Lip-sync evidence: compatible local FFmpeg tools required'));});
   proc.once('close',code=>{clearTimeout(timer);if(failed||code!==0)reject(Error('Lip-sync evidence: bounded local media check failed'));else resolve(Buffer.concat(chunks));});
  });
 }finally{await current.close();}
}
const parse=(a,args)=>invoke(a,'ffprobe',[...args,'-of','json']).then(x=>JSON.parse(x.toString('utf8')));
const streams=a=>parse(a,['-show_entries','stream=codec_type,codec_name,width,height,duration,start_time,r_frame_rate,avg_frame_rate,sample_rate,channels,side_data']).then(x=>x.streams);
async function frames(a,n){
 const items=(await parse(a,['-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,width,height'])).frames;
 const ss=await streams(a),v=ss.find(x=>x.codec_type==='video');
 if(ss.filter(x=>x.codec_type==='video').length!==1||!bounded(v?.width,32,1920)||!bounded(v.height,32,1920)||v.side_data_list?.length||
  v.avg_frame_rate!=='24/1'||v.r_frame_rate!=='24/1'||Number(v.start_time)!==0||
  !Array.isArray(items)||items.length!==n||
  items.some((x,i)=>x.width!==v.width||x.height!==v.height||typeof x.best_effort_timestamp_time!=='string'||
   !Number.isFinite(Number(x.best_effort_timestamp_time))||Math.abs(Number(x.best_effort_timestamp_time)-i/fps)>.00051))
  fail('decoded frame timestamps or dimensions do not match the exact 24fps grid');
 return {width:v.width,height:v.height,count:n,fps,startMs:0,lastFrameStartMs:round((n-1)*1000/fps),durationMs:round(n*1000/fps),
  exact24fpsClock:true,audioTracks:ss.filter(x=>x.codec_type==='audio').length};
}
async function gray(a,w,h,n,{scale=false}={}){
 const max=w*h*n;
 if(max>26*1024*1024)fail('raw frame analysis exceeds the offline limit');
 const raw=await invoke(a,'ffmpeg',['-map','0:v:0','-an','-sn','-dn','-filter_threads','1','-vf',
  (scale?'scale='+w+':'+h+':flags=area,':'')+'format=gray','-fps_mode','passthrough','-frames:v',String(n+1),
  '-threads','1','-f','rawvideo','pipe:1'],['-noautorotate'],max);
 if(raw.length!==max)fail('decoded pixel count does not match frame proof');
 return raw;
}
const rect=(r,w,h)=>exact(r,['x','y','width','height'])&&bounded(r.x,0,w-4)&&bounded(r.y,0,h-4)&&
 bounded(r.width,4,w-r.x)&&bounded(r.height,4,h-r.y);
function covering(a,b){
 return a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
}
function inside(x,y,r){return x>=r.x&&y>=r.y&&x<r.x+r.width&&y<r.y+r.height;}
const percentile=(arr,p)=>arr.length?round([...arr].sort((a,b)=>a-b)[Math.floor((arr.length-1)*p)]):null;
function corr(a,b,l,t,w,roi){
 let x=0,y=0,xx=0,yy=0,xy=0,n=0;
 for(let row=roi.y;row<roi.y+roi.height;row++)for(let col=roi.x;col<roi.x+roi.width;col++){
  const i=row*w+col,u=a[l+i],v=b[t+i];
  x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;n++;
 }
 const variances=(xx-x*x/n)*(yy-y*y/n);
 return variances>1?(xy-x*y/n)/Math.sqrt(variances):null;
}
function changes(a,b,w,h,n,mask,select=()=>true){
 const insideMean=[],outsideMean=[],outsideLarge=[];
 for(let i=0;i<n;i++){
  if(!select(i))continue;
  const at=i*w*h;let sumIn=0,nIn=0,sumOut=0,nOut=0,large=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const j=at+y*w+x,d=Math.abs(a[j]-b[j]);
   if(inside(x,y,mask)){sumIn+=d;nIn++;}
   else{sumOut+=d;nOut++;if(d>=16)large++;}
  }
  if(nIn&&nOut){insideMean.push(sumIn/nIn);outsideMean.push(sumOut/nOut);outsideLarge.push(large/nOut);}
 }
 return {frames:insideMean.length,insideLumaMaeP50:percentile(insideMean,.5),outsideLumaMaeP50:percentile(outsideMean,.5),
  outsideLumaMaeP95:percentile(outsideMean,.95),outsideFractionPixelsDeltaAtLeast16P95:percentile(outsideLarge,.95)};
}
async function vocalClock(asset,n){
 const ss=await streams(asset),v=ss[0];
 if(ss.length!==1||v.codec_type!=='audio'||v.codec_name!=='pcm_s16le'||v.channels!==1||!bounded(Number(v.sample_rate),8000,48000))
  fail('isolated input must be native mono PCM WAV');
 const hz=Number(v.sample_rate),expected=Math.round(hz*n/fps);
 const bytes=await invoke(asset,'ffmpeg',['-map','0:a:0','-c:a','pcm_s16le','-f','s16le','pipe:1'],[],(expected+160)*2);
 if(bytes.length%2||Math.abs(bytes.length/2-expected)>1)fail('isolated vocal sample length does not agree with the picture clock');
 return {sampleRate:hz,decodedSamples:bytes.length/2,expectedSamplesAtFrameClock:expected,timebaseAlignedLength:true,
  speakerIsolationVerified:false,audiblePerformanceAlignmentVerified:false};
}
async function packetClock(a){
 const p=(await parse(a,['-select_streams','a:0','-show_packets','-show_data_hash','sha256',
  '-show_entries','packet=pts,dts,duration,pts_time,dts_time,duration_time,size,data_hash:packet_side_data=side_data_type,skip_samples,discard_padding'])).packets;
 if(!Array.isArray(p)||p.length<1||p.length>2000||p.some(x=>!/^SHA256:[0-9a-f]{64}$/i.test(x.data_hash??'')||
  !Number.isSafeInteger(x.pts)||!Number.isSafeInteger(x.dts)||!Number.isSafeInteger(x.duration)||
  ['pts_time','dts_time','duration_time'].some(k=>typeof x[k]!=='string'||!Number.isFinite(Number(x[k])))))fail('source soundtrack packet proof is incomplete');
 return {digest:fingerprint(p),packets:p.length};
}

export async function compareLipSyncEvidence({root,original,candidate,vocal,window,regions,full}={}){
 const d=typeof root==='string'&&path.isAbsolute(root)&&path.resolve(root)===root&&await realpath(root)===root?await lstat(root):null;
 if(!d?.isDirectory()||(d.mode&0o077)!==0||!exact(window,['startFrame','frames'])||!bounded(window.startFrame,0,359)||
  !bounded(window.frames,24,96)||window.startFrame+window.frames>360||!exact(regions,['mouth','upperFace']))
  fail('private root, bounded frame window and reviewed regions are required');
 if(full!==undefined&&(!exact(full,['original','candidate','frames','mouth'])||!bounded(full.frames,window.startFrame+window.frames,360)))
  fail('bounded full-frame comparison request required');
 const held=[];
 const read=async x=>{const a=await attested(root,x);held.push(a);return a;};
 try{
  const a=await read(original),b=await read(candidate),audio=await read(vocal);
  if(a.type!=='mov'||b.type!=='mov'||audio.type!=='wav')fail('MP4 windows and mono WAV expected');
  const n=window.frames;
  const [clockA,clockB,track]=await Promise.all([frames(a,n),frames(b,n),vocalClock(audio,n)]);
  const {width:w,height:h}=clockA;
  if(clockB.width!==w||clockB.height!==h||!rect(regions.mouth,w,h)||!rect(regions.upperFace,w,h)||covering(regions.mouth,regions.upperFace))
   fail('window geometry or independent regions were changed');
  const [source,dest]=await Promise.all([gray(a,w,h,n),gray(b,w,h,n)]);
  const offsets=Array.from({length:7},(_,i)=>i-3).map(offset=>{
   const grades=[];
   for(let i=3;i<n-3;i++){
    const coefficient=corr(source,dest,i*w*h,(i+offset)*w*h,w,regions.upperFace);
    if(coefficient!==null)grades.push(coefficient);
   }
   return {offsetFrames:offset,medianCorrelation:percentile(grades,.5),comparisons:grades.length};
  });
  const ranked=offsets.filter(x=>x.medianCorrelation!==null).sort((x,y)=>y.medianCorrelation-x.medianCorrelation);
  const margin=ranked.length>1?round(ranked[0].medianCorrelation-ranked[1].medianCorrelation):null;
  const crop={original:clockA,candidate:clockB,upperFaceLumaTimeComparison:offsets,
   peakOffsetFrames:margin>0?ranked[0].offsetFrames:null,peakMargin:margin,
   changes:changes(source,dest,w,h,n,regions.mouth)};
  let fullComposite=null;
  if(full){
   const fa=await read(full.original),fb=await read(full.candidate);
   const [src,finish,packA,packB]=await Promise.all([frames(fa,full.frames),frames(fb,full.frames),packetClock(fa),packetClock(fb)]);
   if(src.width!==finish.width||src.height!==finish.height||!rect(full.mouth,src.width,src.height)||
    src.audioTracks!==1||finish.audioTracks!==1)fail('full-frame geometry or original soundtrack inventory changed');
   const sw=192,sh=336;
   const x=Math.max(0,Math.floor(full.mouth.x*sw/src.width)-2),y=Math.max(0,Math.floor(full.mouth.y*sh/src.height)-2);
   const mask={x,y,width:Math.min(sw,Math.ceil((full.mouth.x+full.mouth.width)*sw/src.width)+2)-x,
    height:Math.min(sh,Math.ceil((full.mouth.y+full.mouth.height)*sh/src.height)+2)-y};
   const [rawA,rawB]=await Promise.all([gray(fa,sw,sh,full.frames,{scale:true}),gray(fb,sw,sh,full.frames,{scale:true})]);
   const inWindow=i=>i>=window.startFrame&&i<window.startFrame+n;
   fullComposite={source:src,candidate:finish,downsampledLumaGrid:[sw,sh],conservativeMouthMask:mask,
    audioPacketAndClockProof:{equal:packA.digest===packB.digest,originalPackets:packA.packets,candidatePackets:packB.packets},
    insideTimeWindow:changes(rawA,rawB,sw,sh,full.frames,mask,inWindow),
    outsideTimeWindow:changes(rawA,rawB,sw,sh,full.frames,mask,i=>!inWindow(i)),
    unchangedOutsideMaskProven:false};
  }
  for(const x of held)if(!same(x.first,await x.fd.stat({bigint:true}))||!same(x.first,await lstat(x.file,{bigint:true})))fail('media changed during review');
  return {kind:'obin-cpu-lipsync-comparison-evidence',window:{...window,endFrameExclusive:window.startFrame+n},vocal:track,crop,fullComposite,
   qualifications:{phonemeAccuracy:false,vocalSpeakerPurity:false,identityPreservation:false,expressionPreservation:false,backgroundUnchanged:false,
    naturalMouthMotion:false,providerQualified:false,promotionApproved:false},
   limitations:['PTS and decoded sample length verify the clock, not syllable-to-mouth timing.',
    'Correlations describe already selected luminance regions, not human identity, expression or lip articulation.',
    'Re-encoding and scaling can change pixels outside the target mask; downsampled differences cannot prove pixel invariance.',
    'Independent playback with the original soundtrack and reviewed single-lead mask remains necessary.']};
 }finally{await Promise.all(held.map(x=>x.fd.close()));}
}
