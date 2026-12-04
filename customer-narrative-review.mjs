import {createDraftStore} from './customer-drafts.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {compileScenePrompt} from './intelligence/prompt-intelligence.mjs';
import {mkdir,realpath,writeFile,readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
// Explicit reviewed storyboard only; never grants render or payment approval.
export function createNarrativeReview(root){
 const store=createDraftStore(root);
 return async(user,id,body)=>{
  const draft=await store.get(user,id);const intake=await store.loadIntake(user,id);
  if(body?.reviewConfirmed!==true)throw Error('Explicit review required');
  const plan=planCustomerScenes(intake,body.beats);
  const scenes=plan.scenePrompts.map((s,i)=>({startSeconds:s.startSeconds,engine:plan.sceneEngines[i],...plan.sceneIntelligence[i],prompt:plan.sceneIntelligence[i].blocking?[s.prompt,'Artist direction: '+String(draft.creativeDirection||'').slice(0,900)].join('\n'):compileScenePrompt({creativeDirection:draft.creativeDirection,scenePrompts:plan.scenePrompts,startSeconds:s.startSeconds}).prompt}));
  const dir=path.join(root,'customer-narratives',user.id);await mkdir(dir,{recursive:true,mode:0o700});if(await realpath(dir)!==dir)throw Error('Invalid directory');
  const review={id:randomUUID(),draftId:id,userId:user.id,status:'FRAME_REVIEW_REQUIRED',approved:false,performanceReviewed:true,beats:body.beats.map(b=>({startSeconds:b.startSeconds,singing:b.singing,action:b.action,continuity:b.continuity,engine:b.engine,cinematography:b.cinematography,edit:b.edit,blocking:b.blocking})),scenes};
  await writeFile(path.join(dir,review.id+'.json'),JSON.stringify(review),{flag:'wx',mode:0o600});return review;
 };
}
export function mountNarrativeReview({app,authRouter,root}){const review=createNarrativeReview(root);app.post('/api/customer/pilot/drafts/:id/narrative',async(req,res)=>{try{const user=await authRouter.authenticatedUser(req);if(!user?.id)return res.sendStatus(401);res.status(201).json(await review(user,req.params.id,req.body));}catch{res.status(400).json({error:'Narrative review rejected'});}});}
