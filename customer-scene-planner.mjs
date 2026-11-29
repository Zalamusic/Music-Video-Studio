import {cinematographyGuidance} from './intelligence/cinematography.mjs';
// Trusted explicit narrative beats, not inferred vocal activity or generated imagery.
export function planCustomerScenes(intake,beats){
 const n=intake.durationSeconds/5;
 if(!Number.isInteger(n)||n<3||n>72||!Array.isArray(beats)||beats.length!==n)throw Error('Complete five-second beat list required');
 const sceneEngines=[],scenePrompts=[],sceneIntelligence=[];
 for(let i=0;i<n;i++){
  const b=beats[i];
  if(b?.startSeconds!==i*5||typeof b.singing!=='boolean'||typeof b.action!=='string'||!b.action.trim()||b.action.length>2000)throw Error('Invalid explicit narrative beat');
  const cinematography={size:b.singing?'MCU':i===0?'WS':'MWS',angle:'eye-level',movement:b.singing?'push-in':i===0?'tracking':'static',lens:b.singing?50:35,singing:b.singing,continuity:b.continuity};
  cinematographyGuidance(cinematography);
  sceneEngines.push(b.singing?'ltx':'minimax');scenePrompts.push({startSeconds:i*5,prompt:b.action});sceneIntelligence.push({cinematography,environment:b.continuity.environment});
 }
 return {...intake,sceneEngines,scenePrompts,sceneIntelligence};
}
