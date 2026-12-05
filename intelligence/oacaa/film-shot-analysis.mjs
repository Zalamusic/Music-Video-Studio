import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,realpath,stat} from 'node:fs/promises';
import path from 'node:path';

const VIDEO=new Map([['.mp4','mov'],['.mov','mov'],['.webm','matroska']]);
const CODECS=new Set(['h264','hevc','av1','vp8','vp9','mpeg4','prores']);
const ID=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/, HASH=/^[a-f0-9]{64}$/;
const LIMIT_BYTES=256*1024*1024,LIMIT_MS=360000,STEP_MS=83,LIMIT_FRAMES=4350;
const W=32,H=24,N=W*H,BYTES=N*3,TW=4,TH=3;
const round=x=>Number(x.toFixed(5));
const int=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const validPath=x=>typeof x==='string'&&path.isAbsolute(x)&&path.resolve(x)===x&&!x.includes('\0');
const fail=msg=>{throw Error('Film School shot analysis: '+msg);};
const histMedian=a=>a.length?[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]:null;
const average=a=>a.reduce((s,v)=>s+v,0)/a.length;

function parameters(demux){
 return ['-protocol_whitelist','fd,pipe','-probesize','2097152','-analyzeduration','2000000','-f',demux,
  ...(demux==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),'-fd','3'];
}
async function run(bin,args,asset,{output=65536,error=65536,timeout=12000}={}){
 // Open a fresh read position from the validated inode; child can use only this
 // descriptor and its own stdio, not user paths, playlists or network protocols.
 const handle=await open('/proc/self/fd/'+asset.fd,constants.O_RDONLY);
 try{
  return await new Promise((resolve,reject)=>{
   const child=spawn(bin,args,{stdio:['ignore','pipe','pipe',handle.fd],windowsHide:true,
    env:{PATH:process.env.PATH??'/usr/bin:/bin',LANG:'C',LC_ALL:'C',AV_LOG_FORCE_NOCOLOR:'1',CUDA_VISIBLE_DEVICES:''}});
   const out=[],err=[];let n=0,k=0,aborted=false;
   const stop=()=>{if(!aborted){aborted=true;child.kill('SIGKILL');}};
   const timer=setTimeout(stop,timeout);timer.unref();
   child.stdout.on('data',b=>{n+=b.length;if(n>output)stop();else out.push(b);});
   child.stderr.on('data',b=>{k+=b.length;if(k>error)stop();else err.push(b);});
   child.once('error',()=>{clearTimeout(timer);reject(Error('Film School shot analysis: local FFmpeg tooling unavailable'));});
   child.once('close',code=>{
    clearTimeout(timer);
    if(code!==0||aborted)reject(Error('Film School shot analysis: video probe/decode failed or exceeded its bounds'));
    else resolve({out:Buffer.concat(out),err:Buffer.concat(err)});
   });
  });
 }finally{await handle.close();}
}
function verifiedSame(a,b){
 return a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs&&a.nlink===b.nlink;
}
async function fingerprint(file,size){
 const hash=createHash('sha256'),buf=Buffer.alloc(128*1024);
 for(let pos=0;pos<size;){
  const {bytesRead}=await file.read(buf,0,Math.min(buf.length,size-pos),pos);
  if(!bytesRead)fail('changed media while hashing');
  hash.update(buf.subarray(0,bytesRead));pos+=bytesRead;
 }
 return hash.digest('hex');
}
async function probe(fd,demux){
 const r=await run('ffprobe',['-v','error','-max_alloc','268435456',...parameters(demux),'-show_entries',
  'format=duration,start_time:stream=index,codec_type,codec_name,width,height,duration:stream_disposition=attached_pic','-of','json','fd:'],fd);
 let meta;
 try{meta=JSON.parse(r.out.toString('utf8'));}catch{fail('invalid local video metadata');}
 const video=meta.streams?.filter(x=>x.codec_type==='video'&&x.disposition?.attached_pic!==1);
 if(!Array.isArray(meta.streams)||meta.streams.length>12||video?.length!==1||
   !int(video[0].index,0,31)||!CODECS.has(video[0].codec_name)||!int(video[0].width,32,8192)||!int(video[0].height,24,8192)||video[0].width*video[0].height>20e6)
   fail('one supported, bounded video track is required');
 const streamMs=Math.round(Number(video[0].duration)*1000),containerMs=Math.round(Number(meta.format?.duration)*1000);
 const durationMs=int(streamMs,250,LIMIT_MS)?streamMs:containerMs;
 if(!int(durationMs,250,LIMIT_MS)||Number.isFinite(streamMs)&&streamMs>LIMIT_MS||
   Math.abs(Number(meta.format?.start_time)||0)>30)fail('source needs a 0.25 to 360 second bounded video excerpt');
 return {video:video[0],durationMs,durationEvidence:durationMs===streamMs?'stream-reported':'container-reported'};
}
function descriptor(rgb){
 const y=new Float32Array(N),hist=new Float32Array(64),tl=new Float32Array(TW*TH),te=new Float32Array(TW*TH),nc=new Uint16Array(TW*TH);
 let bright=0,edges=0;
 for(let i=0;i<N;i++){
  const r=rgb[i*3],g=rgb[i*3+1],b=rgb[i*3+2],x=i%W,row=Math.floor(i/W),tile=Math.floor(row/(H/TH))*TW+Math.floor(x/(W/TW));
  const l=(.2126*r+.7152*g+.0722*b)/255;
  y[i]=l;bright+=l;hist[((r>>6)<<4)|((g>>6)<<2)|(b>>6)]++;
  tl[tile]+=l;nc[tile]++;
  if(x&&row){const d=(Math.abs(l-y[i-1])+Math.abs(l-y[i-W]))/2;edges+=d;te[tile]+=d;}
 }
 return {y,hist,mean:bright/N,edges:edges/N,tileLuma:Array.from(tl,(x,i)=>x/nc[i]),tileEdge:Array.from(te,(x,i)=>x/nc[i])};
}
function delta(a,b){
 let brightness=0,histogram=0,tiles=0;
 for(let i=0;i<N;i++)brightness+=Math.abs(a.y[i]-b.y[i]);
 for(let i=0;i<a.hist.length;i++)histogram+=Math.abs(a.hist[i]-b.hist[i]);
 for(let i=0;i<a.tileLuma.length;i++)tiles+=Math.abs(a.tileLuma[i]-b.tileLuma[i]);
 const lumaMAD=brightness/N,colorHistogramTV=histogram/(2*N),tileLumaMAD=tiles/(TW*TH);
 return {score:.49*lumaMAD+.31*colorHistogramTV+.20*tileLumaMAD,lumaMAD,colorHistogramTV,tileLumaMAD};
}
function translation(a,b){
 if(Math.min(a.edges,b.edges)<.021)return null;
 const offsets=[];const r=3;
 for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){
  let sum=0,sq=0,n=0;
  for(let y=r;y<H-r;y++)for(let x=r;x<W-r;x++){
   const change=b.y[(y+dy)*W+x+dx]-a.y[y*W+x];sum+=change;sq+=change*change;n++;
  }
  offsets.push({dx,dy,err:Math.sqrt(Math.max(0,sq/n-(sum/n)**2))});
 }
 const still=offsets.find(x=>!x.dx&&!x.dy);
 offsets.sort((a,b)=>a.err-b.err||Math.hypot(a.dx,a.dy)-Math.hypot(b.dx,b.dy));
 const [best,next]=offsets,unique=(next.err-best.err)/Math.max(.003,next.err);
 if(best.err>.11||unique<.14||Math.abs(best.dx)===r||Math.abs(best.dy)===r)return null;
 const dist=Math.hypot(best.dx,best.dy);
 if(dist?((still.err-best.err)/Math.max(.003,still.err)<.24):best.err>.025)return null;
 return dist;
}
async function decode(fd,demux,{video,durationMs}){
 const result=await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','info','-xerror','-max_alloc','268435456',
  '-copyts','-start_at_zero','-threads','1','-filter_threads','1',...parameters(demux),'-i','fd:',
  '-map','0:'+video.index,'-an','-sn','-dn','-vf',"select='isnan(prev_selected_t)+gte(t-prev_selected_t,0.0829)',scale="+W+':'+H+',format=rgb24,showinfo',
  '-fps_mode','passthrough','-frames:v',String(LIMIT_FRAMES+1),'-threads','1','-f','rawvideo','pipe:1'],fd,
  {output:(LIMIT_FRAMES+1)*BYTES,error:6*1024*1024,timeout:45000});
 const fields=[...result.err.toString('utf8').matchAll(/\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?=\s)/ig)];
 const samples=result.out.length/BYTES;
 if(!int(samples,2,LIMIT_FRAMES)||samples!==fields.length)fail('decoded frame timestamps did not match bounded sample bytes');
 const frames=[];
 for(let i=0;i<samples;i++){
  const atMs=Math.round(Number(fields[i][1])*1000);
  if(!int(atMs,0,durationMs+120)||i&&atMs<=frames.at(-1).atMs)fail('nonmonotonic or out-of-range decoded video timestamps');
  frames.push({atMs,...descriptor(result.out.subarray(i*BYTES,(i+1)*BYTES))});
 }
 return frames;
}
function splitShots(frames,durationMs){
 const steps=frames.slice(1).map((b,i)=>({...delta(frames[i],b),i,gap:b.atMs-frames[i].atMs}));
 const normal=histMedian(steps.map(a=>a.score))??0;
 const boundaries=[],contained=[];
 for(const s of steps){
  const local=histMedian(steps.slice(Math.max(0,s.i-5),s.i+6).filter(d=>d.i!==s.i).map(d=>d.score))??normal;
  const floor=Math.max(.16,normal*2.3+.04,local*2.1+.045);
  if(s.score<floor||s.gap>240)continue;
  const a=frames[s.i],b=frames[s.i+1],pre=steps[s.i-1],next=steps[s.i+1];
  const atMs=Math.round((a.atMs+b.atMs)/2),nearby=pre&&next&&Math.max(pre.score,next.score)>s.score*.61;
  // An isolated one-frame flash is not automatically turned into two shots.
  const flash=pre&&delta(frames[s.i-1],b).score<.08&&pre.score>s.score*.65||
   next&&delta(a,frames[s.i+2]).score<.08&&next.score>s.score*.65;
  const isolate=atMs>200&&durationMs-atMs>200&&(!contained.length||atMs-contained.at(-1)>240);
  const enoughAppearance=(s.lumaMAD>=.13&&s.colorHistogramTV>=.23)||(s.lumaMAD>=.28&&s.tileLumaMAD>=.14);
  const used=Boolean(isolate&&enoughAppearance&&!flash&&!nearby&&s.score>=Math.max(.20,floor));
  const confidence=used?'supported':'weak';
  if(used)contained.push(atMs);
  boundaries.push({atMs,fromMs:a.atMs,toMs:b.atMs,kind:'hard-cut-candidate',confidence,used,
   evidence:{normalizedChangeScore:round(s.score),lumaMAD:round(s.lumaMAD),colorHistogramTV:round(s.colorHistogramTV),tileLumaMAD:round(s.tileLumaMAD),flashLike:Boolean(flash)}});
 }
 const edges=[0,...contained,durationMs],shots=[];
 for(let i=0;i<edges.length-1;i++){
  const startMs=edges[i],endMs=edges[i+1];
  const fs=frames.filter(x=>x.atMs>=startMs&&(i===edges.length-2?x.atMs<=endMs:x.atMs<endMs));
  const meanIdx=(field,n)=>Array.from({length:n},(_,j)=>round(average(fs.map(x=>x[field][j]))));
  const gridEdgeMeans=fs.length?meanIdx('tileEdge',TW*TH):null;
  const core=gridEdgeMeans?average(gridEdgeMeans.slice(5,7)):null,peripheral=gridEdgeMeans?average(gridEdgeMeans.filter((_,j)=>j!==5&&j!==6)):null;
  const pairs=[];
  for(let j=1;j<fs.length;j++)if(fs[j].atMs-fs[j-1].atMs<=150)pairs.push(translation(fs[j-1],fs[j]));
  const supported=pairs.filter(x=>x!==null);
  const evaluated=supported.length>=2&&supported.length>=pairs.length*.5;
  shots.push({startMs,endMs,durationMs:endMs-startMs,samples:fs.length,
   composition:fs.length?{kind:'whole-frame-luminance-and-edges',tileRows:TH,tileColumns:TW,
    meanLuma:round(average(fs.map(x=>x.mean))),meanEdgeEnergy:round(average(fs.map(x=>x.edges))),
    peripheralToCentralEdgeRatio:core>=.01?round(peripheral/core):null,gridLumaMeans:meanIdx('tileLuma',TW*TH),gridEdgeMeans}:null,
   cameraFrameMotion:{kind:'whole-frame-translation-fit-not-camera-motion',confidence:evaluated?'supported':'unsupported',
    testedPairs:pairs.length,supportedPairs:supported.length,medianFrameTranslationGridPx:evaluated?round(histMedian(supported)):null}});
 }
 return {boundaries,shots};
}

/** Dense private CPU evidence only. Call after verifying separate reference rights.
 * No URLs, generated thumbnails, raw frames, or directorial/biometric assertions.
 */
export async function analyzeFilmShots({root,asset}={}){
 const {id,path:local,expectedSha256}=asset??{};
 if(!validPath(root)||root===path.parse(root).root||!validPath(local)||!local.startsWith(root+path.sep)||typeof id!=='string'||!ID.test(id)||
   typeof expectedSha256!=='string'||!HASH.test(expectedSha256))fail('canonical private path and exact approved SHA-256 required');
 const demux=VIDEO.get(path.extname(local).toLowerCase());
 if(!demux)fail('unsupported private video extension');
 let fd;
 try{
  const privateRoot=await stat(root);
  if(await realpath(root)!==root||!privateRoot.isDirectory()||(privateRoot.mode&0o077)!==0||await realpath(local)!==local)fail('canonical mode-0700 private root and regular source required');
  fd=await open(local,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const initial=await fd.stat({bigint:true});
  if(!initial.isFile()||initial.nlink!==1n||initial.size<16n||initial.size>BigInt(LIMIT_BYTES))fail('unbounded, linked, or nonregular asset');
  const sha256=await fingerprint(fd,Number(initial.size));
  if(sha256!==expectedSha256)fail('reference does not match its approved fingerprint');
  const meta=await probe(fd,demux),frames=await decode(fd,demux,meta);
  if(await realpath(local)!==local||!verifiedSame(initial,await fd.stat({bigint:true}))||!verifiedSame(initial,await stat(local,{bigint:true})))fail('reference changed during review');
  return {version:1,kind:'oacaa-local-film-shot-analysis',assetId:id,sha256,durationMs:meta.durationMs,durationEvidence:meta.durationEvidence,
   sampleCount:frames.length,sampleStepMs:STEP_MS,decodedCoverage:{firstMs:frames[0].atMs,lastMs:frames.at(-1).atMs},
   ...splitShots(frames,meta.durationMs),limitations:['Boundaries use adjacent decoded PTS brackets, not exact cut frames.',
    'Short cuts below the sampling interval, fades/dissolves or similarly framed cuts may be missed; flashes and large movements can resemble cuts.',
    'Composition and translation are pixel proxies, not angle, lens, zoom, camera direction, subject, wardrobe or identity estimates.'],externalCalls:0};
 }catch(e){if(typeof e?.message==='string'&&e.message.startsWith('Film School shot analysis:'))throw e;fail('refused an unavailable or unsafe private reference');}
 finally{if(fd)await fd.close();}
}
