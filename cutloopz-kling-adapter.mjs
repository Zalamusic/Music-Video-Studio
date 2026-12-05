import {createSingleFalSubmit} from './customer-fal-submit.mjs';
import {loadProviderImage} from './customer-provider-image.mjs';
import {createLtxAdapter} from './cutloopz-ltx-adapter.mjs';
export const KLING_MODEL='fal-ai/kling-video/v3/standard/image-to-video';
function approvedMedia(u){
 return !u.port&&!u.username&&!u.password&&u.protocol==='https:'&&(/(^|\.)fal\.media$/.test(u.hostname)||
  (u.hostname==='storage.googleapis.com'&&u.pathname.startsWith('/falserverless/')));
}
export function createKlingAdapter({fal,fetchImpl=fetch,submitOnce=createSingleFalSubmit({fetchImpl})}={}){
 if(!fal?.queue||!fal?.storage)throw Error('fal client required');
 const transport=createLtxAdapter({fal:{storage:fal.storage,queue:{status:(_m,o)=>fal.queue.status(KLING_MODEL,o),result:(_m,o)=>fal.queue.result(KLING_MODEL,o)}},fetchImpl,trustedMedia:approvedMedia});
 return {
  status:transport.status,download:transport.download,
  async submit({sceneFramePath,sceneFrameSha256,durationSeconds,format,creativePrompt,allowPaidTest}){
   if(allowPaidTest!=='yes'||!process.env.FAL_KEY)throw Error('Paid generation not authorized or configured');
   if(!sceneFramePath||durationSeconds!==5||!['landscape','vertical'].includes(format)||typeof creativePrompt!=='string'||!creativePrompt.trim()||creativePrompt.length>5000)throw Error('Invalid Kling customer clip');
   // Kling standard I2V inherits the starting image's aspect ratio. Prepare
   // the canvas without cropping an owned reference or sending paid Elements.
   const still=await loadProviderImage(sceneFramePath,{canvas:format,expectedSha256:sceneFrameSha256});
   const url=new URL(await fal.storage.upload(still));
   if(!approvedMedia(url))throw Error('Untrusted Kling reference URL');
   const receipt=await submitOnce(KLING_MODEL,{input:{start_image_url:url.href,prompt:creativePrompt,duration:String(durationSeconds),generate_audio:false,enable_safety_checker:true}});
   if(typeof receipt.request_id!=='string'||!receipt.request_id)throw Error('Missing Kling queue receipt');
   return {id:receipt.request_id,status:'queued'};
  }
 };
}
