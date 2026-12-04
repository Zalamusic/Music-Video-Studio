// Hard gate for an optional paid planner. No inference, media, or spending here.
// Reject a bad candidate before it is converted to generation requests.
const key=s=>typeof s==='string'?s.toLowerCase().replace(/\W+/g,' ').trim():'';
export function directorViolations(beats,draft={},fallback=[]){
 const errors=[];
 if(!Array.isArray(beats)||!beats.length||!Array.isArray(fallback)||beats.length!==fallback.length)return ['incomplete-plan'];
 for(const [i,b] of beats.entries()){
  const code=x=>errors.push('shot-'+(i+1)+':'+x), prev=beats[i-1], reference=fallback[i];
  if(!b||!reference||b.startSeconds!==reference.startSeconds){code('off-timeline');continue;}
  if(!b.blocking||!b.cinematography){code('missing-coverage');continue;}
  if(b.singing){
   if(!reference.singing)code('outside-planned-vocal-window');
   if(b.engine!=='ltx')code('not-audio-driven');
   if((b.blocking.extras??[]).length)code('multiple-featured-faces-in-vocal-shot');
   if(!['MS','MCU','CU'].includes(b.cinematography.size)||['POV','over-the-shoulder'].includes(b.cinematography.angle))code('vocal-mouth-not-readable');
  }
  if(prev?.blocking&&['obin',undefined].includes(draft.creativeDirectionMode)&&!b.singing&&!prev.singing){
   const a=key(b.blocking.body), p=key(prev.blocking.body), x=key(b.action), y=key(prev.action);
   if((a.length>=12&&a===p)||(x.length>=12&&x===y))code('repeated-action');
  }
 }
 return errors;
}
export function guardDirectorCandidate(beats,draft,fallback){
 const errors=directorViolations(beats,draft,fallback);
 if(errors.length)throw Error('Director candidate failed creative guard: '+errors.join(', '));
}
