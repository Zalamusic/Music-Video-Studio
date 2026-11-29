import path from 'node:path';
import {realpath,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {createDraftStore} from './customer-drafts.mjs';
import {registerCustomerAsset} from './customer-asset-upload.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
const key=x=>{if(typeof x!=='string'||!/^[\w-]{1,128}$/.test(x))throw Error('Invalid identifier');return x;};
// Trusted server adapter only. No automatic payment, retries or visual approval.
export function createFramePreparation({root,generateFrame}){
 if(typeof generateFrame!=='function')throw Error('Configured image provider required');
 const store=createDraftStore(root);
 return async(user,draftId,{narrativeId,authorizedFrameCount})=>{
 const u=key(user.id),d=await store.get(user,draftId),media=await store.loadIntake(user,draftId);
 const p=path.join(root,'customer-narratives',u,key(narrativeId)+'.json');
 if(await realpath(p)!==p)throw Error('Invalid narrative path');
 const r=JSON.parse(await readFile(p,'utf8'));
 if(r.userId!==u||r.draftId!==d.id||r.id!==narrativeId||r.performanceReviewed!==true||r.status!=='FRAME_REVIEW_REQUIRED')throw Error('Invalid narrative');
 const plan=planCustomerScenes(media,r.beats),count=plan.sceneEngines.filter(e=>e==='ltx').length;
 if(authorizedFrameCount!==count)throw Error('Explicit frame count authorization required');
 const incoming=path.join(root,'incoming');await mkdir(incoming,{recursive:true,mode:0o700});if(await realpath(incoming)!==incoming)throw Error('Invalid staging');
 const hash=b=>createHash('sha256').update(b).digest('hex');const seen=new Set(await Promise.all(media.photoPaths.map(async p=>hash(await readFile(p)))));
 const frameAssetIds=[];
 for(let i=0;i<plan.sceneEngines.length;i++){
 if(plan.sceneEngines[i]!=='ltx'){frameAssetIds.push(null);continue;}
 const bytes=await generateFrame({sceneIndex:i,prompt:r.scenes[i].prompt,referencePaths:[...media.photoPaths],continuity:r.beats[i].continuity,format:media.format});
 if(!Buffer.isBuffer(bytes)||bytes.length>20*1024*1024||!bytes.length||seen.has(hash(bytes)))throw Error('Invalid or reused generated frame');
 seen.add(hash(bytes));const file=path.join(incoming,randomUUID());
 try{await writeFile(file,bytes,{flag:'wx',mode:0o600});const a=await registerCustomerAsset({root,userId:u,kind:'image',file});frameAssetIds.push(a.id);}finally{await rm(file,{force:true});}
 }
 return {narrativeId,frameAssetIds,status:'VISUAL_REVIEW_REQUIRED',approved:false};
 };
}
