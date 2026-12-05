import {stat,readFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {Transform,Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export const museModel='tmappdev/lipsync_1.5';
export const museVersion='6eee1dc74fc6418d4f8cfbacb300fd1c936d28361019cd31a80cf57aadc9e08d';
export const museEndpoint='replicate:'+museModel+':'+museVersion;
export const museRateUSD=.0112;
const base='https://api.replicate.com/v1';
const maxBytes=64*1024*1024;
const idIsValid=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(id);
function matchURL(value,hostname,pathRegex){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.port||!hostname(url.hostname)||!pathRegex.test(url.pathname))throw Error('Unexpected Replicate URL');
 return url.href;
}
const fileURL=u=>matchURL(u,h=>h==='api.replicate.com',/^\/v1\/files\/[a-zA-Z0-9_-]{1,160}$/);
const outputURL=u=>matchURL(u,h=>h==='replicate.delivery'||h.endsWith('.replicate.delivery'),/^\//);

export function createMuseTalkLipsyncBenchmark({token,deadlineSeconds,termsReviewed=false,maxRateUSD,fetchImpl=fetch}={}){
 if(typeof token!=='string'||!token.trim()||!Number.isSafeInteger(deadlineSeconds)||deadlineSeconds<5||deadlineSeconds>180||maxRateUSD!==museRateUSD||termsReviewed!==true)
  throw Error('MuseTalk requires explicit private research terms, verified 8× A100 rate, and a 5–180s deadline.');
 const headers={Authorization:'Bearer '+token,Accept:'application/json'};
 async function request(url,opts={}){
  const res=await fetchImpl(url,{...opts,headers:{...headers,...opts.headers},redirect:'error',signal:AbortSignal.timeout(opts.body instanceof FormData?120000:35000)});
  if(!res.ok)throw Error('Replicate HTTP '+res.status+'; do not rerun an uncertain prediction.');
  return res.json();
 }
 return {
  async verifyCurrentPrice(){
   // Replicate has no documented account price verification endpoint for this
   // community SKU. The operator must independently verify the current rate
   // and license. Verify same model/revision and schema by authenticated GET.
   const v=await request(base+'/models/'+museModel+'/versions/'+museVersion);
   const fields=v?.openapi_schema?.components?.schemas?.Input?.properties;
   if(v?.id!==museVersion||!fields?.video_input||!fields?.audio_input||
     (fields?.version?.default!=='v15'&&!fields?.version?.enum?.includes('v15')))
    throw Error('Pinned MuseTalk v1.5 schema could not be confirmed. Nothing uploaded.');
   return {model:museModel,version:museVersion,rateUSDPerComputeSecond:maxRateUSD,accountRateVerified:false};
  },
  async stage({video,audio}){
   const upload=async(file,name,type)=>{
    const info=await stat(file);if(!info.isFile()||info.size<1||info.size>maxBytes)throw Error('Invalid file size');
    const body=new FormData();body.set('content',new Blob([await readFile(file)],{type}),name);
    const result=await request(base+'/files',{method:'POST',body});
    return fileURL(result?.urls?.get);
   };
   const [video_input,audio_input]=await Promise.all([upload(video,'lead.mp4','video/mp4'),upload(audio,'vocals.wav','audio/wav')]);
   return {video_input,audio_input,version:'v15',fps:24,use_saved_coord:false,parsing_mode:'jaw',bbox_shift:0};
  },
  async submit(input){
   fileURL(input.video_input);fileURL(input.audio_input);
   const result=await request(base+'/predictions',{method:'POST',headers:{'Content-Type':'application/json','Cancel-After':deadlineSeconds+'s'},body:JSON.stringify({version:museVersion,input})});
   if(!idIsValid(result?.id))throw Error('Replicate prediction receipt missing');
   return result.id;
  },
  async status(id){
   if(!idIsValid(id))throw Error('Invalid prediction receipt');
   const p=await request(base+'/predictions/'+id);
   if(p?.id!==id||p?.version!==museVersion)throw Error('Prediction does not match the pinned version and receipt');
   if(['starting','processing','queued'].includes(p.status))return {state:'pending'};
   if(['failed','canceled','aborted'].includes(p.status))return {state:'failed',providerStatus:p.status,computeSeconds:Number.isFinite(p.metrics?.predict_time)?p.metrics.predict_time:null};
   if(p.status!=='succeeded'||typeof p.output!=='string')throw Error('Replicate output unavailable or malformed');
   return {state:'ready',url:outputURL(p.output),computeSeconds:Number.isFinite(p.metrics?.predict_time)?p.metrics.predict_time:null};
  },
  async download(url,file){
   // Public delivery URL, never forward an API token onto the media host.
   const res=await fetchImpl(outputURL(url),{redirect:'error',signal:AbortSignal.timeout(120000)});
   if(!res.ok||!res.body||Number(res.headers?.get('content-length')||0)>maxBytes)throw Error('Replicate download unavailable');
   let size=0;
   await pipeline(Readable.fromWeb(res.body),new Transform({transform(c,_e,cb){size+=c.length;cb(size>maxBytes?Error('Replicate media limit exceeded'):null,c);}}),createWriteStream(file,{flags:'wx',mode:0o600}));
   if(!size)throw Error('Empty Replicate result');
  }
 };
}
