import {directStoryboard} from './intelligence/obin-director.mjs';
import {shotGuidance} from './intelligence/stage6-guidance.mjs';
import {createStoryIntelligencePlan} from './cutloopz-story-intelligence.js';
import {createDraftAnalysis} from './customer-draft-analysis.mjs';
import {createDraftStore} from './customer-drafts.mjs';
// Rule-based story proposals only; no frame generation or render approval.
export function proposeStoryboard(draft,analysis){
 const n=draft.durationSeconds/5;
 if(!Number.isInteger(n)||n<2||n>72||analysis.draftId!==draft.id||analysis.beats?.length!==n)throw Error('Invalid analysis');
 const story=createStoryIntelligencePlan({title:analysis.guidance?.title||draft.title||'Untitled Song',lyrics:analysis.guidance?.lyrics?.text||'',songSeconds:draft.durationSeconds,musicPlan:analysis.music,prompt:draft.creativeDirection,format:draft.format,sceneSeconds:5});
 if(story.scenes.length!==n)throw Error('Story timing mismatch');
 return {storyWarnings:story.qualityChecks.warnings,draftId:draft.id,status:'NARRATIVE_REVIEW_REQUIRED',approved:false,performanceReviewed:false,method:'rule-based-story-intelligence',beats:analysis.beats.map((b,i)=>{
 const scene=story.scenes[i];
 const phase=i===0?'Establish the setting and introduce the lead':i===n-1?'Resolve the current action and finish the sequence':i<n/3?'Develop the opening action':i<2*n/3?'Advance the established action without restarting':'Build toward the resolution';
 return {startSeconds:i*5,endSeconds:(i+1)*5,singing:null,vocalActivity:b.vocalActivity,vocalCoverage:b.vocalCoverage,vocalRanges:b.vocalRanges,action:`${phase}. Customer direction takes priority: ${String(draft.creativeDirection||'').slice(0,1000)}. Suggested action: ${scene.action}. Camera: ${scene.shot}; ${scene.cameraMovement}.`,directionGuidance:shotGuidance(analysis.guidance,scene,draft.creativeDirection),storySuggestion:{emotion:scene.emotion,location:scene.location,lighting:scene.lighting,audioIntensity:scene.audioIntensity,section:scene.section,lyricsTiming:scene.lyricTiming,emotionalSubtones:scene.emotionalSubtones},continuity:{identity:'Preserve approved lead references',wardrobe:'Preserve prior wardrobe unless explicitly changed',environment:'Follow customer concept and prior scene state',props:'Preserve prior prop ownership and placement',actionProgress:i===0?'Opening state':`Continue from scene ${i} ending state`,screenDirection:'Preserve established screen direction',lighting:'Maintain motivated lighting across connected shots'},referencePreparation:{status:'REVIEW_REQUIRED',requirements:['Approved identity references','Scene-specific environment and blocking; confirm suggested location against customer direction','Distinct approved starting frame if singing is selected']}};
 })};
}
export function createStoryboardProposal(root){const store=createDraftStore(root),analyze=createDraftAnalysis(root);return async(user,id)=>{const draft=await store.get(user,id),analysis=await analyze(user,id),proposal=proposeStoryboard(draft,analysis);try{return await directStoryboard(proposal,draft,analysis);}catch{return {...proposal,storyWarnings:[...proposal.storyWarnings,"OBIN unavailable; deterministic fallback used"]};}};}
export function mountStoryboardProposal({app,authRouter,root}){const propose=createStoryboardProposal(root),active=new Set();app.post('/api/customer/pilot/drafts/:id/storyboard',async(req,res)=>{let user;try{user=await authRouter.authenticatedUser(req);}catch{return res.sendStatus(401);}if(!user?.id)return res.sendStatus(401);if(active.has(user.id)||active.size>=2)return res.sendStatus(429);active.add(user.id);try{res.json(await propose(user,req.params.id));}catch{res.status(400).json({error:'Storyboard proposal unavailable'});}finally{active.delete(user.id);}});}
