import {validateBlocking,blockingPrompt} from './intelligence/obin-blocking.mjs';
import {validateEdit} from './intelligence/obin-editing.mjs';
import {routeShot} from './intelligence/shot-routing.mjs';
import {cinematographyGuidance} from './intelligence/cinematography.mjs';
// Trusted explicit narrative beats, not inferred vocal activity or generated imagery.
export function planCustomerScenes(intake,beats){
 const n=intake.durationSeconds/5;
 if(!Number.isInteger(n)||n<2||n>72||!Array.isArray(beats)||beats.length!==n)throw Error('Complete five-second beat list required');
 const sceneEngines=[],scenePrompts=[],sceneIntelligence=[];
 let previous=null;const hasBlocking=beats.some(b=>b?.blocking!=null);
 for(let i=0;i<n;i++){
  const b=beats[i];
  if(b?.startSeconds!==i*5||typeof b.singing!=='boolean'||typeof b.action!=='string'||!b.action.trim()||b.action.length>2000)throw Error('Invalid explicit narrative beat');
  const {engine,cinematography}=routeShot(b,i);
  cinematographyGuidance(cinematography);
  const blocking=hasBlocking?validateBlocking(b.blocking,previous,i):null;
  if(hasBlocking&&!blocking)throw Error('Incomplete Obin blocking');
  const edit=validateEdit(b.edit);
  if(edit.beatCutFrames&&(!blocking||i===0||b.singing||beats[i-1].singing))throw Error('Beat cut cannot retime a singing scene');
  sceneEngines.push(engine);scenePrompts.push({startSeconds:i*5,prompt:b.action});
  sceneIntelligence.push({cinematography,routing:b.routing??null,environment:blocking?.setting??b.continuity.environment,edit,...(typeof b.matchFrame==='boolean'?{matchFrame:b.matchFrame}:{}),...(b.directing?{directing:b.directing}:{}),...(blocking?{blocking,blockingText:blockingPrompt(blocking,previous)}:{})});
  previous=blocking;
 }
 return {...intake,sceneEngines,scenePrompts,sceneIntelligence};
}
