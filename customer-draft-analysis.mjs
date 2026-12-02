import {collectGuidance} from './intelligence/stage6-guidance.mjs';
import {createDraftStore} from './customer-drafts.mjs';
import {analyzeMusic} from './intelligence/music-intelligence.mjs';
import {compileScenePrompt} from './intelligence/prompt-intelligence.mjs';
import {separateAndAnalyze} from './customer-vocal-separation.mjs';
export function createDraftAnalysis(root,{separate=process.env.CUTLOOPZ_LOCAL_DEMUCS_ENABLED==='true'?separateAndAnalyze:null}={}){
 const store=createDraftStore(root);
 return async (user,id)=>{
  const draft=await store.get(user,id);
  const intake=await store.loadIntake(user,id);
  const music=await analyzeMusic(intake.songPath,{maxAnalysisSeconds:draft.durationSeconds,minSceneSeconds:3,maxSceneSeconds:10});
  if(Math.abs(music.durationSeconds-draft.durationSeconds)>0.2||!music.scenes?.length)throw Error('Incomplete analysis');
  const vocal=separate?await separate({root,songPath:intake.songPath,durationSeconds:draft.durationSeconds}):null;
  const guidance=await collectGuidance(intake.songPath,draft,vocal?.transcription);
  return {guidance,vocal,vocalStatus:vocal?'REVIEW_REQUIRED':'SEPARATION_DISABLED',draftId:id,status:'NARRATIVE_REVIEW_REQUIRED',creativeDirection:draft.creativeDirection,music,performanceReviewed:false,beats:Array.from({length:draft.durationSeconds/5},(_,i)=>({startSeconds:i*5,endSeconds:(i+1)*5,singing:null,action:null,continuity:null,promptGuidance:compileScenePrompt({creativeDirection:draft.creativeDirection,startSeconds:i*5}).prompt,vocalActivity:vocal?vocal.intervals.some(v=>v.startSeconds<(i+1)*5&&v.endSeconds>i*5):null}))};
 };
}
export function mountDraftAnalysis({app,authRouter,root}){
 const analyze=createDraftAnalysis(root);const active=new Set();
 app.post('/api/customer/pilot/drafts/:id/analysis',async(req,res)=>{
  let user;try{user=await authRouter.authenticatedUser(req);}catch{return res.sendStatus(401);}
  if(!user?.id)return res.sendStatus(401);
  if(active.has(user.id)||active.size>=2)return res.sendStatus(429);
  active.add(user.id);try{res.json(await analyze(user,req.params.id));}catch{res.status(400).json({error:'Draft analysis unavailable'});}finally{active.delete(user.id);}
 });
}
