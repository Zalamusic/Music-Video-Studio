import path from 'node:path';
import {mkdir,realpath,readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createMediaIntake} from './customer-media-intake.mjs';
const key=x=>{if(typeof x!=='string'||!/^[\w-]{1,128}$/.test(x))throw Error('Invalid identifier');return x;};
export function createDraftStore(root){
 const intake=createMediaIntake({root,resolveOwnedAsset:async(u,id)=>{const p=path.join(root,'approved-manifests','assets',key(u),key(id)+'.json');if(await realpath(p)!==p)throw Error('Invalid asset');return JSON.parse(await readFile(p,'utf8'));}});
 async function directory(user){const d=path.join(root,'customer-drafts',key(user.id));await mkdir(d,{recursive:true,mode:0o700});if(await realpath(d)!==d)throw Error('Invalid directory');return d;}
 return {async loadIntake(user,id){return intake(user,await this.get(user,id));},async create(user,body){const media=await intake(user,body);const id=randomUUID();const draft={id,userId:user.id,songId:body.songId,photoIds:body.photoIds,artistName:media.artistName,creativeDirection:media.creativeDirection,durationSeconds:media.durationSeconds,format:media.format,audioRightsConfirmed:true,status:'NARRATIVE_REVIEW_REQUIRED',createdAt:new Date().toISOString()};await writeFile(path.join(await directory(user),id+'.json'),JSON.stringify(draft),{flag:'wx',mode:0o600});return draft;},async get(user,id){const p=path.join(await directory(user),key(id)+'.json');if(await realpath(p)!==p)throw Error('Invalid draft');const d=JSON.parse(await readFile(p,'utf8'));if(d.userId!==user.id)throw Error('Draft unavailable');return d;}};
}
export function mountCustomerDrafts({app,authRouter,root}){const store=createDraftStore(root);app.post('/api/customer/pilot/drafts',async(req,res)=>{try{const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);res.status(201).json(await store.create(u,req.body));}catch{res.status(400).json({error:'Draft rejected'});}});app.get('/api/customer/pilot/drafts/:id',async(req,res)=>{try{const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);res.json(await store.get(u,req.params.id));}catch{res.sendStatus(404);}});}
