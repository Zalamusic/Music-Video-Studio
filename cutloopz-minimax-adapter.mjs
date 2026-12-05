import {validateReferenceImage} from './customer-media-validation.mjs';
import {createSingleFalSubmit} from './customer-fal-submit.mjs';
import {loadProviderImage} from './customer-provider-image.mjs';
import {createLtxAdapter} from './cutloopz-ltx-adapter.mjs';
export const MINIMAX_MODEL='minimax/h3-max/reference-to-video';
export const LEGACY_MINIMAX_MODEL='fal-ai/minimax-h3-turbo/reference-to-video';
// 768p base + conservative headroom for at most two still references and one starting frame.
// Re-confirm the published meter and configured upper bound before enabling production.
export const MINIMAX_FIVE_SECOND_FLOOR_USD=0.46;
export function minimaxAspectAllowed({width,height}){
 return width/height>=0.4&&width/height<=2.5;
}
function trustedUrl(value){const u=new URL(value);if(u.protocol!=='https:'||!/(^|\.)fal\.media$/.test(u.hostname)||u.username||u.password||u.port)throw Error('Untrusted reference URL');return u.href;}
export function createMinimaxAdapter({fal,fetchImpl=fetch,run,submitOnce=createSingleFalSubmit({fetchImpl})}={}){
 if(!fal?.queue||!fal?.storage)throw Error('fal client required');
 // New receipts identify the model; older untagged receipt IDs still poll their original endpoint.
 const transports=new Map([MINIMAX_MODEL,LEGACY_MINIMAX_MODEL].map(model=>[model,createLtxAdapter({
  fal:{storage:fal.storage,queue:{status:(_m,o)=>fal.queue.status(model,o),result:(_m,o)=>fal.queue.result(model,o)}},fetchImpl,run
 })]));
 const decode=id=>typeof id==='string'&&id.startsWith('max:')?[transports.get(MINIMAX_MODEL),id.slice(4)]:[transports.get(LEGACY_MINIMAX_MODEL),id];
 async function uploadImage(file){
  const probe=await validateReferenceImage(file);
  if(!minimaxAspectAllowed(probe))throw Error('MiniMax reference aspect ratio out of range');
  return trustedUrl(await fal.storage.upload(await loadProviderImage(file,{run,probe})));
 }
 return {
  status(id){const [transport,receipt]=decode(id);return transport.status(receipt);},
  download(id,dest){const [transport,receipt]=decode(id);return transport.download(receipt,dest);},
  async submit({photoPath,photoPaths,sceneFramePath,lookFramePath,ambienceImageUrls=[],previousId,allowPaidTest,durationSeconds=5,format='landscape',creativePrompt=''}){
   if(allowPaidTest!=='yes'||!process.env.FAL_KEY)throw Error('Paid generation not authorized or configured');
   if(!Number.isFinite(durationSeconds)||durationSeconds<2||durationSeconds>15||!['landscape','vertical'].includes(format)||typeof creativePrompt!=='string'||!creativePrompt.trim())throw Error('Invalid scene specification');
   const refs=[...new Set(photoPaths?.length?photoPaths:[photoPath])];
   if(!refs.length||refs.length>6||refs.some(x=>typeof x!=='string'||!x)||!Array.isArray(ambienceImageUrls)||refs.length+ambienceImageUrls.length>9)throw Error('Invalid reference count');
   // The priced customer contract uses only bounded owned images, not online ambience plates.
   ambienceImageUrls.forEach(trustedUrl);
   if(previousId)throw Error('Video continuation disabled pending verified pricing and duration');
   // Limit the effective reference count for the priced customer-order contract.
   // Environment and atmosphere still reach the model through OBIN's prompt.
   const selection=[...new Set(lookFramePath?[refs[0],lookFramePath]:refs.slice(0,2))];
   const reference_image_urls=await Promise.all(selection.map(uploadImage));
   
   const prompt=lookFramePath&&selection.length>1?'Image 1 is the lead identity; Image 2 is the owned wardrobe reference, not a pose or camera constraint. ':lookFramePath?'Image 1 is the lead identity and the chosen wardrobe reference. ':'Image 1 anchors the lead identity. ';
   const input={prompt:prompt+creativePrompt,duration:durationSeconds,resolution:'768P',aspect_ratio:format==='vertical'?'9:16':'16:9',reference_image_urls,prompt_expansion_mode:'disabled',enable_safety_checker:true};
   if(sceneFramePath)input.image_url=selection.includes(sceneFramePath)?reference_image_urls[selection.indexOf(sceneFramePath)]:await uploadImage(sceneFramePath);
   const receipt=await submitOnce(MINIMAX_MODEL,{input});
   if(typeof receipt.request_id!=='string'||!receipt.request_id)throw Error('Missing provider receipt; reconcile before retry');
   return {id:'max:'+receipt.request_id,status:'queued'};
  }
 };
}
