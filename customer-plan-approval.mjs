import {applyReviewedPrompts} from './customer-reviewed-prompts.mjs';
import path from 'node:path';
import {mkdir,realpath,readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createDraftStore} from './customer-drafts.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {validateScenePreparation} from './customer-scene-preparation.mjs';
const key=x=>{if(typeof x!=='string'||!/^[\w-]{1,128}$/.test(x))throw Error('Invalid identifier');return x;};
export function createPlanApproval(root){
 const store=createDraftStore(root);
 async function read(...parts){const p=path.join(root,...parts)+'.json';if(await realpath(p)!==p)throw Error('Invalid manifest');return JSON.parse(await readFile(p,'utf8'));}
 return async(user,draftId,body)=>{
  const u=key(user.id),d=await store.get(user,draftId),media=await store.loadIntake(user,draftId);
  if(body?.visualReviewConfirmed!==true)throw Error('Visual review required');
  const r=await read('customer-narratives',u,key(body.narrativeId));
  if(r.userId!==u||r.draftId!==d.id||r.performanceReviewed!==true||r.status!=='FRAME_REVIEW_REQUIRED')throw Error('Invalid narrative');
  const plan=planCustomerScenes(media,r.beats),ids=body.frameAssetIds;
  if(!Array.isArray(ids)||ids.length!==plan.sceneEngines.length)throw Error('Complete frame list required');
  const frames=await Promise.all(ids.map(async(id,i)=>{if(id===null){if(plan.sceneEngines[i]==='ltx'||plan.sceneIntelligence[i]?.blocking?.changeLook)throw Error('Required scene reference missing');return null;}if(plan.sceneEngines[i]==='minimax'&&!(plan.sceneIntelligence[i]?.blocking&&(i===0||plan.sceneIntelligence[i].blocking.changeLook)))throw Error('Unexpected frame');const a=await read('approved-manifests','assets',u,key(id));if(a.userId!==u||a.kind!=='image'||path.dirname(a.path)!==path.join(root,'customer-assets',u)||await realpath(a.path)!==a.path)throw Error('Invalid frame asset');return a.path;}));
  const checked=await validateScenePreparation({...applyReviewedPrompts(plan,r.scenes),sceneFrames:frames},{root});
  const id=randomUUID(),dir=path.join(root,'approved-manifests','plans',u);await mkdir(dir,{recursive:true,mode:0o700});if(await realpath(dir)!==dir)throw Error('Invalid plan directory');
  const manifest={...d,id,draftId:d.id,narrativeId:r.id,approved:true,beats:r.beats,reviewedScenes:r.scenes,sceneFrames:checked.sceneFrames,status:'APPROVED_FOR_CHECKOUT'};
  await writeFile(path.join(dir,id+'.json'),JSON.stringify(manifest),{flag:'wx',mode:0o600});return {planId:id,status:manifest.status};
 };
}
export function mountPlanApproval({app,authRouter,root}){const approve=createPlanApproval(root);app.post('/api/customer/pilot/drafts/:id/approve-plan',async(req,res)=>{try{const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);res.status(201).json(await approve(u,req.params.id,req.body));}catch{res.status(400).json({error:'Plan approval rejected'});}});}
