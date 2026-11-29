import path from 'node:path';
import {realpath,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {validateReferenceImage} from './customer-media-validation.mjs';
// Trusted planner output only; this validates prepared frames, not their artistic content.
export async function validateScenePreparation(plan,{root}={}){
 if(!path.isAbsolute(root||''))throw Error('Private frame root required');
 const base=await realpath(root);
 const n=plan.durationSeconds/5;
 if(!Number.isInteger(n)||n<3||n>72||!Array.isArray(plan.sceneEngines)||plan.sceneEngines.length!==n||!Array.isArray(plan.scenePrompts)||plan.scenePrompts.length!==n)throw Error('Complete five-second scene plan required');
 const seen=new Set();
 const digest=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
 for(const p of plan.photoPaths?.length?plan.photoPaths:[plan.photoPath]){await validateReferenceImage(p);seen.add(await digest(p));}
 const frames=[];
 for(let i=0;i<n;i++){
  const e=plan.sceneEngines[i];if(!['ltx','minimax'].includes(e)||plan.scenePrompts[i]?.startSeconds!==i*5||typeof plan.scenePrompts[i]?.prompt!=='string'||!plan.scenePrompts[i].prompt.trim())throw Error('Invalid scene specification');
  if(e==='minimax'){frames.push(null);continue;}
  const p=plan.sceneFrames?.[i];if(!path.isAbsolute(p||''))throw Error('Missing scene frame');
  const f=await realpath(p);if(!f.startsWith(base+path.sep))throw Error('Frame outside private storage');
  await validateReferenceImage(f);const hash=await digest(f);if(seen.has(hash))throw Error('Reused reference or scene frame');seen.add(hash);frames.push(f);
 }
 return {...plan,sceneFrames:frames};
}
