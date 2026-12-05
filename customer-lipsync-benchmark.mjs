import {createHash,randomUUID} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {open,readFile,rename,stat,rm} from 'node:fs/promises';
import {Transform,Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {museEndpoint,museRateUSD} from './customer-musetalk-benchmark.mjs';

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

export async function quoteLipsync({video,vocals,segments,workDir,provider='fal-pro',deadlineSeconds}){
 for(const f of [video,vocals]){const s=await stat(f);if(!s.isFile()||s.size<1||s.size>maxBytes)throw Error('Invalid input file');}
 const v=await probe(video),a=await probe(vocals);
 const stream=vstream(v),frames=Math.round(Number(stream?.duration)*fps);
 if(!stream||!astream(v)||!astream(a)||!Number.isSafeInteger(frames)||frames<fps||frames>16*fps||
    stream.r_frame_rate!=='24/1'||stream.avg_frame_rate!=='24/1'||Number(stream.nb_frames)!==frames||
    Math.abs(Number(stream.start_time))>.000001||
    !Number.isInteger(stream.width)||!Number.isInteger(stream.height)||stream.width<64||stream.height<64||stream.width>1920||stream.height>1920||
    Number(astream(v).duration??v.format.duration)<frames/fps-.05||Math.abs(Number(astream(a).duration??a.format.duration)-frames/fps)>.05)
  throw Error('Use original 1–16 s MP4 with soundtrack and an exactly time-aligned vocal stem of the same length.');
 if(!Array.isArray(segments)||!segments.length||segments.length>3)throw Error('Select one to three target-only visible singing ranges.');
 const rectangle=(r,w,h,minimum)=>{
  if(!r||!['x','y','width','height'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]%2===0)||
    r.width<minimum||r.height<minimum||r.x+r.width>w||r.y+r.height>h)throw Error('Crop and mouth patch must use bounded even pixel coordinates.');
  return {x:r.x,y:r.y,width:r.width,height:r.height};
 };
 const ranges=segments.map((s,i)=>{
  const start=frame(s.startSeconds),end=frame(s.endSeconds);
  if(s.onlyVisibleFaceIsLead!==true||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>frames||end-start<fps||i>0&&start<frame(segments[i-1].endSeconds))
   throw Error('Use ordered, disjoint frame-aligned singing ranges of at least one second, manually verified with only the lead face visible.');
  if(s.crop!==undefined){
   const crop=rectangle(s.crop,stream.width,stream.height,96);
   const mouthPatch=rectangle(s.mouthPatch,crop.width,crop.height,32);
   return {start,end,crop,mouthPatch};
  }
  if(s.mouthPatch!==undefined)throw Error('Mouth patch requires a reviewed single-face crop.');
  return {start,end};
 });
 if(!['fal-pro','musetalk-1.5'].includes(provider))throw Error('Unknown benchmark provider');
 if(provider==='musetalk-1.5'&&(!Number.isSafeInteger(deadlineSeconds)||deadlineSeconds<5||deadlineSeconds>180))throw Error('MuseTalk deadline must be 5–180 seconds per range');
 const amount=provider==='fal-pro'
  ?ranges.reduce((sum,{start,end})=>sum+Math.ceil((end-start)/fps*centsPerMinute/60),0)
  :ranges.length*Math.ceil(deadlineSeconds*museRateUSD*100);
 const binding={endpoint:provider==='fal-pro'?endpoint:museEndpoint,provider,
  ...(provider==='musetalk-1.5'?{deadlineSeconds,assumedUSDPerComputeSecond:museRateUSD}:{}),...(workDir?{workDirBinding:digest(workDir)}:{}),videoHash:await hash(video),vocalHash:await hash(vocals),ranges,frames,estimatedCents:amount};
 return {...binding,quoteId:digest(binding),dollars:amount/100,actualCostUSD:null,verification:'estimated-only'};
}
const submissionFile=(dir,quoteId,index)=>path.join(dir,'submission-'+quoteId+'-'+index);
async function claimSubmission(dir,quoteId,index){
 const claim=submissionFile(dir,quoteId,index)+'.guard';
 let fd;
 try{fd=await open(claim,'wx',0o600);}
 catch(e){if(e.code==='EEXIST')throw Error('This paid take was already claimed. Reconcile the journal before proceeding; do not resubmit.');throw e;}
 try{await fd.writeFile(clock()+'\n');await fd.sync();}finally{await fd.close();}
 const root=await open(dir,'r');try{await root.sync();}finally{await root.close();}
}
export async function advanceBenchmark({dir,quote,approval,transport,prepare,validateOutput=async()=>{},finalize}){
 if(!/^[a-f0-9]{64}$/.test(quote?.quoteId)||approval?.quoteId!==quote.quoteId||approval?.maximumCents!==quote.estimatedCents||approval?.approvePaidMedia!==true)
  throw Error('Explicit approval of exact clip, range and price estimate required');
 const file=path.join(dir,'lipsync-job.json');
 let state;
 try{state=JSON.parse(await readFile(file,'utf8'));}
 catch(e){if(e.code!=='ENOENT')throw e;state={quoteId:quote.quoteId,startedAt:clock(),model:quote.endpoint??endpoint,estimatedUSD:quote.dollars,actualCostUSD:null,visualQuality:'not-reviewed',takes:quote.ranges.map(({start,end})=>({state:'new',startFrame:start,endFrameExclusive:end,frameRate:fps}))};await save(file,state);}
 if(state.quoteId!==quote.quoteId||state.takes.length!==quote.ranges.length)throw Error('Work directory is bound to a different benchmark');
 if(state.completedAt)return state;
 for(const [i,take] of state.takes.entries()){
  if(take.state==='ready')continue;
  const receiptFile=submissionFile(dir,quote.quoteId,i)+'.receipt.json';
  if(['new','submitting','needs-reconciliation'].includes(take.state)){
   try{
    const recovered=JSON.parse(await readFile(receiptFile,'utf8'));
    if(!validId(recovered.id))throw Error('Saved provider receipt is invalid.');
    take.receipt=recovered.id;take.state='submitted';await save(file,state);
   }catch(e){if(e.code!=='ENOENT')throw e;}
  }
  if(take.state==='failed')throw Error('Provider stopped this take; reconcile costs before evaluating another quote.');
  if(take.state==='submitting'||take.state==='needs-reconciliation')throw Error('Unknown paid submission; reconcile provider dashboard before taking action. Never repeat this POST.');
  if(take.state==='new'){
   if(transport.verifyCurrentPrice)await transport.verifyCurrentPrice();
   const input=await transport.stage(await prepare(i,quote.ranges[i]));
   await claimSubmission(dir,quote.quoteId,i);
   take.state='submitting';take.submittedAt=clock();await save(file,state);
   try{
    const id=await transport.submit(input);
    if(!validId(id))throw Error('Missing receipt');
    take.receipt=id;
   }catch(e){
    if(validId(e.receipt)){await save(receiptFile,{id:e.receipt});take.receipt=e.receipt;take.state='submitted';}
    else take.state='needs-reconciliation';
    await save(file,state);
    throw Error(take.receipt?'Paid confirmation uncertain; resume this same receipt only.':'Paid confirmation unknown; manual billing reconciliation required.');
   }
   await save(receiptFile,{id:take.receipt});
   take.state='submitted';await save(file,state);
   // At most one new paid request per call. Existing receipts always resume.
   return state;
  }
  if(take.state!=='submitted'||!validId(take.receipt))throw Error('Malformed benchmark state');
  const status=await transport.status(take.receipt);
  if(status.state==='pending')return state;
  if(status.state==='failed'){
   take.state='failed';take.providerStatus=['failed','canceled','aborted'].includes(status.providerStatus)?status.providerStatus:'failed';
   take.computeSeconds=Number.isFinite(status.computeSeconds)?status.computeSeconds:null;await save(file,state);
   throw Error('Provider stopped this take; reconcile costs before evaluating another quote.');
  }
  if(status.state!=='ready')throw Error('Provider result unavailable; no automatic reprocessing');
  const dst=path.join(dir,'remote-'+i+'.mp4');
  const tmp=dst+'.'+randomUUID()+'.part';
  try{await transport.download(status.url,tmp);await validateOutput(tmp,quote.ranges[i]);await rename(tmp,dst);}finally{await rm(tmp,{force:true});}
  take.state='ready';take.readyAt=clock();
  if(Number.isFinite(status.computeSeconds))take.computeSeconds=status.computeSeconds;await save(file,state);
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
 const unchanged=async()=>{
  if(await hash(video)!==quote.videoHash||await hash(vocals)!==quote.vocalHash)throw Error('The approved source or stem changed. New quote required.');
 };
 const prepare=async(i,{start,end,crop})=>{
  await unchanged();
  const out=path.join(dir,'lead-'+i+'.mp4'),audio=path.join(dir,'vocals-'+i+'.wav');
  const cropFilter=crop?',crop='+[crop.width,crop.height,crop.x,crop.y].join(':'):'';
  await ff('-filter_threads','1','-i',video,'-an','-map','0:v:0','-vf',filters(w,h)+',trim=start_frame='+start+':end_frame='+end+',setpts=PTS-STARTPTS'+cropFilter,...encode,out);
  await ff('-i',vocals,'-vn','-map','0:a:0','-af','aresample=48000,atrim=start_sample='+start*2000+':end_sample='+end*2000+',asetpts=PTS-STARTPTS','-ar','48000','-ac','1','-c:a','pcm_s16le',audio);
  const a=astream(await probe(audio));
  if(Number(vstream(await probe(out))?.nb_frames)!==end-start||Number(a?.duration_ts)!==(end-start)*2000)throw Error('Prepared video or vocal slice is not frame exact.');
  await unchanged();
  return {video:out,audio};
 };
 const validateOutput=async(file,{start,end,crop})=>{
  const v=vstream(await probe(file));
  if(!v||Math.abs(v.width/v.height-(crop?crop.width/crop.height:w/h))>.025||Math.abs(Number(v.duration)-(end-start)/fps)>1/fps+.001)
   throw Error('Returned clip duration, dimensions or stream invalid; inspect provider output.');
 };
 const finalize=async()=>{
  await unchanged();
  const clips=[];let previous=0;
  async function make(input,filter,n){
   const out=path.join(dir,'compare-'+clips.length+'.mp4');
   await ff('-filter_threads','1','-i',input,'-an','-map','0:v:0','-vf',filter+',setpts=PTS-STARTPTS','-frames:v',String(n),...encode,out);
   if(Number(vstream(await probe(out))?.nb_frames)!==n)throw Error('Corrected footage is missing frames; no timing stretch or automatic retry.');
   clips.push({file:path.basename(out),frames:n});
  }
  async function composite(i,{start,end,crop,mouthPatch:p}){
   const n=end-start,x=crop.x+p.x,y=crop.y+p.y;
   const feather=`clip(min(min(X,Y),min(W-1-X,H-1-Y))/6,0,1)*clip(min(N-1,${n}-N)/2,0,1)`;
   const graph=`[0:v]${filters(w,h)},trim=start_frame=${start}:end_frame=${end},setpts=PTS-STARTPTS,split[full][src];`+
    `[src]crop=${p.width}:${p.height}:${x}:${y}[original];`+
    `[1:v]fps=24,scale=${crop.width}:${crop.height},setsar=1,trim=end_frame=${n},setpts=PTS-STARTPTS,crop=${p.width}:${p.height}:${p.x}:${p.y}[corrected];`+
    `[original][corrected]blend=all_expr='A+(B-A)*${feather}':shortest=1[patch];`+
    `[full][patch]overlay=${x}:${y}:shortest=1[v]`;
   const out=path.join(dir,'compare-'+clips.length+'.mp4');
   await ff('-filter_complex_threads','1','-i',video,'-i',path.join(dir,'remote-'+i+'.mp4'),'-filter_complex',graph,'-map','[v]','-an','-frames:v',String(n),...encode,out);
   if(Number(vstream(await probe(out))?.nb_frames)!==n)throw Error('Localized correction did not preserve exact frame count.');
   clips.push({file:path.basename(out),frames:n});
  }
  for(const [i,range] of quote.ranges.entries()){
   const {start,end,crop}=range;
   if(start>previous)await make(video,filters(w,h)+',trim=start_frame='+previous+':end_frame='+start,start-previous);
   if(crop)await composite(i,range); else await make(path.join(dir,'remote-'+i+'.mp4'),filters(w,h),end-start);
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
  const audioHash=async file=>(await ff('-i',file,'-map','0:a:0','-c:a','copy','-f','streamhash','-hash','sha256','-')).stdout;
  if(await audioHash(video)!==await audioHash(temp))throw Error('Corrected comparison changed the original audio packets.');
  await ff('-i',temp,'-f','null','-');
  await rename(temp,path.join(dir,'corrected.mp4'));
 };
 return {prepare,validateOutput,finalize};
}
