import {attestVariableInputs,requireVariableRenderSnapshot} from './customer-variable-production.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import path from 'node:path';
import {realpath,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validateReferenceImage} from './customer-media-validation.mjs';
// Trusted planner output only; this validates prepared frames, not their artistic content.
export async function validateScenePreparation(plan,{root}={}){
 if(!path.isAbsolute(root||''))throw Error('Private frame root required');
 const base=await realpath(root);
 if(plan.oacaaVariable){
  const s=requireVariableRenderSnapshot(plan.oacaaVariable);
  if(s.durationSeconds!==plan.durationSeconds||s.format!==plan.format||
    fingerprint(await attestVariableInputs(base,plan))!==fingerprint(s.mediaProof))throw Error('Variable scene preparation no longer matches protected media');
  return plan;
 }
 const n=plan.durationSeconds/5;
 if(!Number.isInteger(n)||n<2||n>72||!Array.isArray(plan.sceneEngines)||plan.sceneEngines.length!==n||!Array.isArray(plan.scenePrompts)||plan.scenePrompts.length!==n)throw Error('Complete five-second scene plan required');
 const seen=new Set();
 const owned=plan.framePolicy==='authenticated-owned-reference-v1';
 const refs=new Set();
 if(owned){
  for(const p of plan.photoPaths){
   if(!path.isAbsolute(p)||await realpath(p)!==p||!p.startsWith(base+path.sep))throw Error('Invalid owned visual reference');
   refs.add(p);
  }
  const continuation=new Set(plan.frameContinuationScenes||[]);
  for(let i=0;i<n;i++){
   const e=plan.sceneEngines[i],sc=plan.scenePrompts[i],frame=plan.sceneFrames[i],look=plan.lookFramePaths[i],b=plan.sceneIntelligence[i]?.blocking;
   if(!['ltx','minimax','kling'].includes(e)||sc?.startSeconds!==i*5||!sc.prompt?.trim()||!b)throw Error('Invalid autonomous scene');
   if(look!=null&&!refs.has(look)||frame!=null&&!refs.has(frame))throw Error('Unexpected autonomous frame reference');
   if(continuation.has(i+1)){
    const previous=plan.sceneIntelligence[i-1]?.blocking;
    if(!previous||!b.carryAction||previous.lookId!==b.lookId||previous.locationId!==b.locationId||frame)throw Error('Invalid autonomous continuation');
   }else if(['ltx','kling'].includes(e)&&!frame)throw Error('Starting reference required for performance');
   else if(e==='minimax'&&frame)throw Error('Unexpected narrative starting frame');
  }
  for(const p of refs)await validateReferenceImage(p);
  return plan;
 }
 const digest=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
 for(const p of plan.photoPaths?.length?plan.photoPaths:[plan.photoPath]){await validateReferenceImage(p);seen.add(await digest(p));}
 const frames=[],lookFramePaths=[],looks=new Map();
 for(let i=0;i<n;i++){
  const e=plan.sceneEngines[i];if(!['ltx','minimax'].includes(e)||plan.scenePrompts[i]?.startSeconds!==i*5||typeof plan.scenePrompts[i]?.prompt!=='string'||!plan.scenePrompts[i].prompt.trim())throw Error('Invalid scene specification');
  const b=plan.sceneIntelligence?.[i]?.blocking,p=plan.sceneFrames?.[i],lookBoundary=b&&(i===0||b.changeLook);
  if(e==='minimax'&&!p){
   if(b?.changeLook)throw Error('A new wardrobe requires a reviewed reference image');
   frames.push(null);lookFramePaths.push(b?looks.get(b.lookId)??null:null);continue;
  }
  if(e==='minimax'&&!lookBoundary)throw Error('Unexpected wardrobe reference');
  if(!path.isAbsolute(p||''))throw Error('Missing scene frame');
  const f=await realpath(p);if(!f.startsWith(base+path.sep))throw Error('Frame outside private storage');
  await validateReferenceImage(f);const hash=await digest(f);if(seen.has(hash))throw Error('Reused reference or scene frame');seen.add(hash);
  if(lookBoundary)looks.set(b.lookId,f);
  frames.push(f);lookFramePaths.push(b?looks.get(b.lookId)??null:null);
 }
 return {...plan,sceneFrames:frames,lookFramePaths};
}
