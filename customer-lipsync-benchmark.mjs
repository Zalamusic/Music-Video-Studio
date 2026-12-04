import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {open,readFile,rename,stat,rm} from 'node:fs/promises';
import {Transform,Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';

export const endpoint='fal-ai/sync-lipsync/v2/pro';
const queue='https://queue.fal.run/';
const centsPerMinute=500;
const fps=24;
const maxBytes=64*1024*1024;
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(id);
const exec=promisify(execFile);
const hash=async f=>{const h=createHash('sha256');for await(const c of createReadStream(f))h.update(c);return h.digest('hex');};
const digest=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const timeout={timeout:180000,maxBuffer:1024*1024};
const ff=async (...args)=>exec('ffmpeg',['-nostdin','-loglevel','error','-xerror','-y',...args],timeout);
const probe=async f=>JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',f],timeout)).stdout);
const clock=()=>new Date().toISOString();
// Write-ahead journal on a persistent volume. Never repeat POST for an unknown
// acceptance. In production the CLI also holds a per-workdir kernel flock.
async function save(file,obj){
 const tmp=file+'.'+randomUUID()+'.tmp';
 try{
  const fd=await open(tmp,'wx',0o600);
  try{await fd.writeFile(JSON.stringify(obj,null,2)+'\n');await fd.sync();}finally{await fd.close();}
  await rename(tmp,file);
  const dir=await open(path.dirname(file),'r');try{await dir.sync();}finally{await dir.close();}
 }finally{await rm(tmp,{force:true});}
}
function requireCDN(value){
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.port||!(u.hostname==='fal.media'||u.hostname.endsWith('.fal.media')))throw Error('Unexpected fal CDN URL');
 return u.href;
}
export function createFalLipsyncBenchmark({apiKey,fal,fetchImpl=fetch}={}){
 if(!apiKey||!fal?.storage?.upload)throw Error('FAL_KEY and fal storage client required');
 const headers={Authorization:'Key '+apiKey,Accept:'application/json'};
 const lineage=queue+'fal-ai/sync-lipsync/requests/';
 async function request(url,opts={}){
  const res=await fetchImpl(url,{...opts,headers:{...headers,...opts.headers},redirect:'error',signal:AbortSignal.timeout(40000)});
  if(!res.ok){
   const e=Error('fal queue HTTP '+res.status);
   const id=res.headers?.get('x-fal-request-id');if(validId(id))e.receipt=id;
   throw e;
  }
  try{return await res.json();}catch{const e=Error('fal queue response unreadable');const id=res.headers?.get('x-fal-request-id');if(validId(id))e.receipt=id;throw e;}
 }
 return {
  async verifyCurrentPrice(){
   const query=new URLSearchParams({endpoint_id:endpoint});
   const out=await request('https://api.fal.ai/v1/models/pricing?'+query);
   const row=out?.prices?.find(x=>x.endpoint_id===endpoint&&x.currency==='USD');
   const unit=String(row?.unit||'').trim().toLowerCase().replace(/[\s_-]+/g,' ');
   const perMinute=/^(?:output |video )?minutes?$/.test(unit)?Number(row?.unit_price):
    /^(?:output |video )?seconds?$/.test(unit)?Number(row?.unit_price)*60:NaN;
   // Allow small display rounding in locale SKU descriptions, not a changed
   // billing unit or materially higher published price.
   if(!Number.isFinite(perMinute)||perMinute<=0||perMinute>5.00001)throw Error('Current provider unit price could not be verified against the approved benchmark. No model submitted.');
   return perMinute;
  },
  async stage({video,audio}){
   const upload=async (file,type)=>{
    const s=await stat(file);if(!s.isFile()||s.size<1||s.size>maxBytes)throw Error('Bad upload size');
    return requireCDN(await fal.storage.upload(new Blob([await readFile(file)],{type}),{lifecycle:{expiresIn:'1h'}}));
   };
   const [video_url,audio_url]=await Promise.all([upload(video,'video/mp4'),upload(audio,'audio/wav')]);
   return {video_url,audio_url,sync_mode:'cut_off'};
  },
  async submit(input){
   const out=await request(queue+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Fal-Request-Start-Timeout':'120','X-Fal-Object-Lifecycle-Preference':'{"expiration_duration_seconds":3600}'},body:JSON.stringify(input)});
   if(!validId(out?.request_id))throw Error('Missing paid request receipt');
   return out.request_id;
  },
  async status(id){
   if(!validId(id))throw Error('Invalid request receipt');
   const route=lineage+id;
   const j=await request(route+'/status');
   if(j.status==='IN_QUEUE'||j.status==='IN_PROGRESS')return {state:'pending'};
   if(j.status!=='COMPLETED')throw Error('Unknown fal queue status');
   const out=await request(route);
   if(typeof out?.video?.url!=='string')throw Error('No fal output video');
   return {state:'ready',url:requireCDN(out.video.url)};
  },
  async download(value,file){
   const res=await fetchImpl(requireCDN(value),{redirect:'error',signal:AbortSignal.timeout(120000)});
   if(!res.ok||!res.body||Number(res.headers?.get('content-length')||0)>maxBytes)throw Error('Download unavailable');
   let read=0;
   await pipeline(Readable.fromWeb(res.body),new Transform({transform(c,_e,cb){read+=c.length;cb(read>maxBytes?Error('Download exceeds size limit'):null,c);}}),createWriteStream(file,{mode:0o600,flags:'wx'}));
   if(!read)throw Error('Empty download');
  }
 };
}
const vstream=p=>p.streams.find(s=>s.codec_type==='video');
const astream=p=>p.streams.find(s=>s.codec_type==='audio');
const frame=t=>Number.isFinite(t)&&Math.abs(t*fps-Math.round(t*fps))<1e-6?Math.round(t*fps):NaN;

export async function quoteLipsync({video,vocals,segments,workDir}){
 for(const f of [video,vocals]){const s=await stat(f);if(!s.isFile()||s.size<1||s.size>maxBytes)throw Error('Invalid input file');}
 const v=await probe(video),a=await probe(vocals);
 const stream=vstream(v),frames=Math.round(Number(stream?.duration)*fps);
 if(!stream||!astream(v)||!astream(a)||!Number.isSafeInteger(frames)||frames<fps||frames>16*fps||
    !Number.isInteger(stream.width)||!Number.isInteger(stream.height)||stream.width<64||stream.height<64||stream.width>1920||stream.height>1920||
    Number(astream(v).duration??v.format.duration)<frames/fps-.05||Math.abs(Number(astream(a).duration??a.format.duration)-frames/fps)>.05)
  throw Error('Use original 1–16 s MP4 with soundtrack and an exactly time-aligned vocal stem of the same length.');
 if(!Array.isArray(segments)||!segments.length||segments.length>3)throw Error('Select one to three target-only visible singing ranges.');
 const ranges=segments.map((s,i)=>{
  const start=frame(s.startSeconds),end=frame(s.endSeconds);
  if(s.onlyVisibleFaceIsLead!==true||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>frames||end-start<fps||i>0&&start<frame(segments[i-1].endSeconds))
   throw Error('Use ordered, disjoint frame-aligned singing ranges of at least one second, manually verified with only the lead face visible.');
  return {start,end};
 });
 const amount= ranges.reduce((sum,{start,end})=>sum+Math.ceil((end-start)/fps*centsPerMinute/60),0);
 const binding={endpoint,...(workDir?{workDirBinding:digest(workDir)}:{}),videoHash:await hash(video),vocalHash:await hash(vocals),ranges,frames,estimatedCents:amount};
 return {...binding,quoteId:digest(binding),dollars:amount/100,actualCostUSD:null,verification:'estimated-only'};
}
export async function advanceBenchmark({dir,quote,approval,transport,prepare,validateOutput=async()=>{},finalize}){
 if(!/^[a-f0-9]{64}$/.test(quote?.quoteId)||approval?.quoteId!==quote.quoteId||approval?.maximumCents!==quote.estimatedCents||approval?.approvePaidMedia!==true)
  throw Error('Explicit approval of exact clip, range and price estimate required');
 const file=path.join(dir,'lipsync-job.json');
 let state;
 try{state=JSON.parse(await readFile(file,'utf8'));}
 catch(e){if(e.code!=='ENOENT')throw e;state={quoteId:quote.quoteId,startedAt:clock(),model:endpoint,estimatedUSD:quote.dollars,actualCostUSD:null,visualQuality:'not-reviewed',takes:quote.ranges.map(()=>({state:'new'}))};await save(file,state);}
 if(state.quoteId!==quote.quoteId||state.takes.length!==quote.ranges.length)throw Error('Work directory is bound to a different benchmark');
 if(state.completedAt)return state;
 for(const [i,take] of state.takes.entries()){
  if(take.state==='ready')continue;
  if(take.state==='submitting'||take.state==='needs-reconciliation')throw Error('Unknown paid submission; reconcile provider dashboard before taking action. Never repeat this POST.');
  if(take.state==='new'){
   if(transport.verifyCurrentPrice)await transport.verifyCurrentPrice();
   const input=await transport.stage(await prepare(i,quote.ranges[i]));
   take.state='submitting';take.submittedAt=clock();await save(file,state);
   try{
    const id=await transport.submit(input);
    if(!validId(id))throw Error('Missing receipt');
    take.receipt=id;
   }catch(e){
    if(validId(e.receipt)){take.receipt=e.receipt;take.state='submitted';}
    else take.state='needs-reconciliation';
    await save(file,state);
    throw Error(take.receipt?'Paid confirmation uncertain; resume this same receipt only.':'Paid confirmation unknown; manual billing reconciliation required.');
   }
   take.state='submitted';await save(file,state);
   // At most one new paid request per call. Existing receipts always resume.
   return state;
  }
  if(take.state!=='submitted'||!validId(take.receipt))throw Error('Malformed benchmark state');
  const status=await transport.status(take.receipt);
  if(status.state==='pending')return state;
  if(status.state!=='ready')throw Error('Provider result unavailable; no automatic reprocessing');
  const dst=path.join(dir,'remote-'+i+'.mp4');
  const tmp=dst+'.'+randomUUID()+'.part';
  try{await transport.download(status.url,tmp);await validateOutput(tmp,quote.ranges[i]);await rename(tmp,dst);}finally{await rm(tmp,{force:true});}
  take.state='ready';take.readyAt=clock();await save(file,state);
 }
 await finalize();state.completedAt=clock();await save(file,state);
 return state;
}
const encode=['-c:v','libx264','-threads','2','-preset','fast','-crf','18','-pix_fmt','yuv420p','-bf','0','-video_track_timescale','24000'];
function filters(w,h){
 return 'fps=24,scale='+w+':'+h+':force_original_aspect_ratio=decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2,setsar=1';
}
export async function prepareBenchmarkMedia({dir,video,vocals,quote}){
 const v=vstream(await probe(video));const w=v.width-v.width%2,h=v.height-v.height%2;
 const prepare=async(i,{start,end})=>{
  const out=path.join(dir,'lead-'+i+'.mp4'),audio=path.join(dir,'vocals-'+i+'.wav');
  await ff('-filter_threads','1','-i',video,'-an','-map','0:v:0','-vf',filters(w,h)+',trim=start_frame='+start+':end_frame='+end+',setpts=PTS-STARTPTS',...encode,out);
  await ff('-i',vocals,'-vn','-map','0:a:0','-af','aresample=48000,atrim=start_sample='+start*2000+':end_sample='+end*2000+',asetpts=PTS-STARTPTS','-ar','48000','-ac','1','-c:a','pcm_s16le',audio);
  const a=astream(await probe(audio));
  if(Number(vstream(await probe(out))?.nb_frames)!==end-start||Number(a?.duration_ts)!==(end-start)*2000)throw Error('Prepared video or vocal slice is not frame exact.');
  return {video:out,audio};
 };
 const validateOutput=async(file,{start,end})=>{
  const v=vstream(await probe(file));
  if(!v||Math.abs(v.width/v.height-w/h)>.025||Math.abs(Number(v.duration)-(end-start)/fps)>1/fps+.001)
   throw Error('Returned clip duration, dimensions or stream invalid; inspect provider output.');
 };
 const finalize=async()=>{
  const clips=[];let previous=0;
  async function make(input,filter,n){
   const out=path.join(dir,'compare-'+clips.length+'.mp4');
   await ff('-filter_threads','1','-i',input,'-an','-map','0:v:0','-vf',filter+',setpts=PTS-STARTPTS','-frames:v',String(n),...encode,out);
   if(Number(vstream(await probe(out))?.nb_frames)!==n)throw Error('Corrected footage is missing frames; no timing stretch or automatic retry.');
   clips.push({file:path.basename(out),frames:n});
  }
  for(const [i,{start,end}] of quote.ranges.entries()){
   if(start>previous)await make(video,filters(w,h)+',trim=start_frame='+previous+':end_frame='+start,start-previous);
   await make(path.join(dir,'remote-'+i+'.mp4'),filters(w,h),end-start);
   previous=end;
  }
  if(previous<quote.frames)await make(video,filters(w,h)+',trim=start_frame='+previous+':end_frame='+quote.frames,quote.frames-previous);
  const list=path.join(dir,'compare-list.txt');
  const fd=await open(list,'w',0o600);try{await fd.writeFile(clips.map(c=>"file '"+c.file+"'\nduration "+(c.frames/24).toFixed(9)+"\n").join(''));}finally{await fd.close();}
  const temp=path.join(dir,'corrected-tmp.mp4');
  // Preserve the actual original soundtrack packets, not the isolation stem,
  // and discard any audio returned by the postprocessor.
  await ff('-f','concat','-safe','1','-i',list,'-i',video,'-map','0:v:0','-map','1:a:0','-c','copy','-movflags','+faststart',temp);
  const p=await probe(temp);
  if(Number(vstream(p)?.nb_frames)!==quote.frames||!astream(p)||Math.abs(Number(astream(p).duration)-quote.frames/fps)>.05)throw Error('Corrected comparison is not the original soundtrack length');
  await ff('-i',temp,'-f','null','-');
  await rename(temp,path.join(dir,'corrected.mp4'));
 };
 return {prepare,validateOutput,finalize};
}
