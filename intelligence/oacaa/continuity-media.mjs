// Local, mechanically measured cut evidence. Never infers identity, acting,
// wardrobe, physical geography, synchronization, or approval from pixel distance.
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {constants} from 'node:fs';
import {open,lstat,realpath} from 'node:fs/promises';
import path from 'node:path';
import {sha256} from './canonical.mjs';

const FPS=24,W=64,H=36,FRAME_BYTES=W*H*3, MAX_INPUT=120*1024*1024;
const HASH=()=>createHash('sha256');
const MODES=new Set(['continue','cut','approved-change']);
const equalStat=(a,b)=>['dev','ino','nlink','size','mtimeNs','ctimeNs'].every(k=>a[k]===b[k]);
const fail=msg=>{throw Error('Continuity media: '+msg);};
const time=frame=>Math.round(frame*1000/FPS);
const msDuration=x=>Number.isSafeInteger(x)&&x>=2000&&x<=10000&&Math.round(x*FPS/1000)>=48;
const framesFor=x=>Math.round(x*FPS/1000);
const normalized='setpts=PTS-STARTPTS,fps=24,tpad=stop_mode=clone:stop=1';

async function exactFile(file,digest,signal,fn){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.resolve(file)!==file||
  !sha256(digest)||await realpath(file).catch(()=>null)!==file)fail('exact local clip required');
 signal?.throwIfAborted();
 const h=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=await h.stat({bigint:true});
  if(!st.isFile()||st.nlink!==1n||st.size<1n||st.size>BigInt(MAX_INPUT))fail('invalid local clip');
  const hash=HASH();
  for await(const bytes of h.createReadStream({autoClose:false,start:0,signal}))hash.update(bytes);
  if(hash.digest('hex')!==digest)fail('local clip digest mismatch');
  const value=await fn(h.fd);
  if(!equalStat(st,await h.stat({bigint:true}))||!equalStat(st,await lstat(file,{bigint:true})))fail('local clip changed during measurement');
  return value;
 }finally{await h.close();}
}
// The descriptor, not a caller-supplied input URL, goes to the subprocess.
// Restrict demuxer/protocols and resource bounds; do not echo errors with paths.
async function ffmpeg(fd,args,maximum,signal){
 signal?.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const p=spawn('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file','-threads','1',
   '-max_alloc','67108864','-max_pixels','8294400','-enable_drefs','0','-use_absolute_path','0',
   '-f','mov','-i','/proc/self/fd/3','-map','0:v:0','-an','-sn','-dn','-filter_threads','1',
   ...args,'pipe:1'],{stdio:['ignore','pipe','ignore',fd],signal});
  let size=0,finished=false;const chunks=[];
  const finish=(error,value)=>{if(finished)return;finished=true;clearTimeout(timer);if(error)reject(error);else resolve(value);};
  const timer=setTimeout(()=>{p.kill('SIGKILL');finish(Error('Continuity media: bounded decode timed out'));},18000);
  p.stdout.on('data',b=>{
   size+=b.length;
   if(size>maximum){p.kill('SIGKILL');finish(Error('Continuity media: bounded decode overflow'));return;}
   chunks.push(b);
  });
  p.once('error',()=>finish(Error('Continuity media: local decode unavailable or cancelled')));
  p.once('close',code=>code===0?finish(null,Buffer.concat(chunks,size)):finish(Error('Continuity media: bounded local decode failed')));
 });
}

async function samples({file,digest,durationMs,openingOnly=false,signal}){
 if(!msDuration(durationMs))fail('unsupported retained duration');
 const n=framesFor(durationMs),count=openingOnly?10:n;
 const buf=await exactFile(file,digest,signal,fd=>ffmpeg(fd,[
  '-vf',normalized+',scale=64:36:force_original_aspect_ratio=decrease:flags=area,pad=64:36:(ow-iw)/2:(oh-ih)/2,setsar=1',
  '-frames:v',String(count),'-pix_fmt','rgb24','-c:v','rawvideo','-threads','1','-f','rawvideo'
 ],count*FRAME_BYTES,signal));
 if(buf.length!==count*FRAME_BYTES)fail('retained edge frame count unavailable');
 const get=i=>buf.subarray(i*FRAME_BYTES,(i+1)*FRAME_BYTES);
 return {opening:[0,3,6,9].map(get),ending:openingOnly?null:[n-10,n-7,n-4,n-1].map(get),n};
}
function distance(a,b){
 let sum=0;
 for(let i=0;i<FRAME_BYTES;i++)sum+=Math.abs(a[i]-b[i]);
 return sum/(FRAME_BYTES*255);
}
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const round=x=>Math.round(x*1e6)/1e6;
const steps=seq=>seq.slice(1).map((f,i)=>distance(f,seq[i]));
const motion=seq=>mean(steps(seq));
const motionDistance=(a,b)=>mean(a.map((f,i)=>distance(f,b[i])));

/** The "confirmed-reset" finding is a deliberately narrow, near-repeated
 * opening-frame motion sequence on a declared continuous edge. A camera cut,
 * changing view/exposure or tracking ambiguity never establishes a defect.
 */
export async function compareContinuityMedia({
 previousFile,currentFile,previousDurationMs,currentDurationMs,mode, previousDigest,currentDigest,signal,
}={}){
 if(!MODES.has(mode))fail('unsupported intended edge');
 const [p,c]=await Promise.all([
  samples({file:previousFile,digest:previousDigest,durationMs:previousDurationMs,signal}),
  samples({file:currentFile,digest:currentDigest,durationMs:currentDurationMs,openingOnly:true,signal}),
 ]);
 const firstToFirst=distance(p.opening[0],c.opening[0]),firstToLast=distance(p.ending.at(-1),c.opening[0]);
 const change=distance(p.opening[0],p.ending.at(-1)),seqOpening=motionDistance(p.opening,c.opening),seqEnding=motionDistance(p.ending,c.opening);
 const startingMotion=motion(p.opening),candidateMotion=motion(c.opening);
 // Need both dynamic clips, near-identical open windows, and a separate closing
 // image. A static wide shot or wardrobe similarity alone can never trigger it.
 const replay=seqOpening<=.006&&firstToFirst<=.008&&change>=.036&&firstToLast>=.036&&
  startingMotion>=.008&&candidateMotion>=.008&&seqEnding-seqOpening>=.018;
 // Matching one exported opening frame is not enough: it must not be followed
 // immediately by a large jump into another pose/location. This remains
 // heuristic, not proof that a camera or an actor moved naturally.
 const joined=firstToLast<=.016&&change>=.024&&firstToFirst-firstToLast>=.012&&
  Math.max(...steps(c.opening))<=Math.max(.04,3*Math.max(...steps(p.ending)));
 const status=mode!=='continue'?'not-required':replay?'confirmed-reset':joined?'no-local-concern':'ambiguous';
 return {kind:'oacaa-local-cut-continuity-v1',status,mode,previousDigest,currentDigest,
  samples:{previousOpenMs:0,previousEndMs:time(p.n-1),currentOpenMs:0,normalizedFps:FPS,windowFrames:4},
  metrics:{openingVsPreviousOpening:round(firstToFirst),openingVsPreviousEnding:round(firstToLast),previousOpeningVsEnding:round(change),
   openingSequenceVsPreviousOpening:round(seqOpening),openingSequenceVsPreviousEnding:round(seqEnding),
   previousOpeningMotion:round(startingMotion),currentOpeningMotion:round(candidateMotion)},
  semanticQualified:false,normalizedPixelMeasureOnly:true,
  doesNotEstablish:['identity','wardrobe','natural-motion','physical-space','screen-direction','emotion','background-purpose','lip-sync','editorial-quality']};
}

/** Local-only selected frame. No disk or network write; authority and
 * compatibility checks for subsequent shot conditioning remain above this API.
 */
export async function extractContinuityEndingFrame({file,durationMs,expectedDigest,signal}={}){
 if(!msDuration(durationMs))fail('unsupported ending-frame duration');
 const frame=framesFor(durationMs)-1;
 const png=await exactFile(file,expectedDigest,signal,fd=>ffmpeg(fd,[
  '-vf',normalized+',select=eq(n\\,'+frame+"),scale=w='min(1024,iw)':h='min(1024,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
  '-fps_mode','passthrough','-frames:v','1','-c:v','png','-threads','1','-f','image2pipe',
 ],4*1024*1024,signal));
 if(png.length<32||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))fail('no ending picture');
 return {kind:'oacaa-local-ending-picture-v1',png,retainedFrame:frame,normalizedTimeMs:time(frame),
  sourceDigest:expectedDigest,frameDigest:HASH().update(png).digest('hex'),width:png.readUInt32BE(16),height:png.readUInt32BE(20)};
}
