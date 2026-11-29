import {analyzeMusic} from './intelligence/music-intelligence.mjs';
import {createAutomaticPreparation} from './customer-auto-preparation.mjs';
// Rhythm analysis is not vocal detection. Require reviewed vocal/visible-performance decisions.
export function createMusicPreparation({root,loadIntake,planNarrative,resolveApprovedFrame,analyze=analyzeMusic,loadVocalActivity}={}){
 if(typeof planNarrative!=='function'||typeof analyze!=='function')throw Error('Trusted narrative and analysis services required');
 return createAutomaticPreparation({root,loadIntake,resolveApprovedFrame,loadNarrative:async(order,intake)=>{
  const music=await analyze(intake.songPath,{maxAnalysisSeconds:intake.durationSeconds,minSceneSeconds:3,maxSceneSeconds:10});
  if(!Number.isFinite(music?.durationSeconds)||Math.abs(music.durationSeconds-intake.durationSeconds)>0.2||!Array.isArray(music.scenes)||!music.scenes.length)throw Error('Incomplete music analysis');
  const vocalActivity=loadVocalActivity ? await loadVocalActivity({order,intake}) : null;
  const result=await planNarrative({order,intake,music,vocalActivity});
  if(result?.orderId!==order.id||result?.performanceReviewed!==true||!Array.isArray(result.beats))throw Error('Reviewed performance timing required');
  return result.beats;
 }});
}
