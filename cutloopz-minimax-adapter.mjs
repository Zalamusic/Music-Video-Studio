import {validateReferenceImage} from './customer-media-validation.mjs';
import {promises as fs} from 'node:fs';
import {createLtxAdapter} from './cutloopz-ltx-adapter.mjs';
export const MINIMAX_MODEL='fal-ai/minimax-h3-turbo/reference-to-video';
function trustedUrl(value){const u=new URL(value);if(u.protocol!=='https:'||!/(^|\.)fal\.media$/.test(u.hostname)||u.username||u.password||u.port)throw Error('Untrusted reference URL');return u.href;}
export function createMinimaxAdapter({fal,fetchImpl=fetch,run}={}){
 if(!fal?.queue||!fal?.storage)throw Error('fal client required');
 // Reuse existing bounded download and video verification with endpoint substitution.
 const transport=createLtxAdapter({fal:{storage:fal.storage,queue:{status:(_m,o)=>fal.queue.status(MINIMAX_MODEL,o),result:(_m,o)=>fal.queue.result(MINIMAX_MODEL,o)}},fetchImpl,run});
 async function uploadImage(file){await validateReferenceImage(file);const b=await fs.readFile(file);if(!b.length||b.length>20*1024*1024)throw Error('Invalid image size');const png=b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));const jpg=b[0]===255&&b[1]===216;const webp=b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';if(!png&&!jpg&&!webp)throw Error('Unsupported image');return trustedUrl(await fal.storage.upload(new Blob([b],{type:png?'image/png':jpg?'image/jpeg':'image/webp'})));}
 return {status:transport.status,download:transport.download,async submit({photoPath,photoPaths,sceneFramePath,ambienceImageUrls=[],previousId,approvedContinuation,allowPaidTest,durationSeconds=5,format='landscape',creativePrompt=''}){
 if(allowPaidTest!=='yes'||!process.env.FAL_KEY)throw Error('Paid generation not authorized or configured');
 if(!Number.isFinite(durationSeconds)||durationSeconds<2||durationSeconds>15||!['landscape','vertical'].includes(format)||typeof creativePrompt!=='string'||!creativePrompt.trim())throw Error('Invalid scene specification');
 const refs=[...new Set(photoPaths?.length?photoPaths:[photoPath])];if(refs.length>6||refs.some(x=>typeof x!=='string'||!x)||!Array.isArray(ambienceImageUrls)||refs.length+ambienceImageUrls.length>9)throw Error('Invalid reference count');
 const ambience=ambienceImageUrls.map(trustedUrl);if(previousId)throw Error('Video continuation disabled pending verified pricing and duration');
 const reference_image_urls=[...await Promise.all(refs.map(uploadImage)),...ambience];
 const input={prompt:creativePrompt,duration:durationSeconds,resolution:'768P',aspect_ratio:format==='vertical'?'9:16':'16:9',reference_image_urls,prompt_expansion_mode:'disabled',enable_safety_checker:true};
 if(sceneFramePath)input.image_url=await uploadImage(sceneFramePath);
 const receipt=await fal.queue.submit(MINIMAX_MODEL,{input});if(!receipt.request_id)throw Error('Missing provider receipt; reconcile before retry');return {id:receipt.request_id,status:'queued'};
 }};
}
