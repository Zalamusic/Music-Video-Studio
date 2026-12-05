// Hard gate for an optional paid planner. No inference, media, or spending here.
// Reject a bad candidate before it is converted to generation requests.
const key=s=>typeof s==='string'?s.toLowerCase().replace(/\W+/g,' ').trim():'';
// The review is about a proposal, never evidence that the rendered action
// occurred. Protect a long autonomous sequence without punishing a deliberate
// artist-directed parade, run or choreographed repeating phrase.
const transit=s=>/\b(?:walk(?:s|ed|ing)?|enter(?:s|ed|ing)?|step(?:s|ped|ping)?|approach(?:es|ed|ing)?|return(?:s|ed|ing)?)\b/.test(
 key(s).replace(/\b(?:without|no|never|do not|instead of) (?:\w+ ){0,2}(?:walk(?:s|ed|ing)?|enter(?:s|ed|ing)?|step(?:s|ped|ping)?|approach(?:es|ed|ing)?|return(?:s|ed|ing)?)\b/g,''));
const specificallyRepetitive=draft=>/\b(?:repetit(?:ion|ive)|parade|procession|repeat(?:ed|ing)? (?:walk|entrance|step|gesture)|continuous(?:ly)? walk|choreographed loop)\b/i.test(draft.creativeDirection??'');
export function directorViolations(beats,draft={},fallback=[]){
 const errors=[];
 if(!Array.isArray(beats)||!beats.length||!Array.isArray(fallback)||beats.length!==fallback.length)return ['incomplete-plan'];
 const independent=[undefined,'obin'].includes(draft.creativeDirectionMode)&&!specificallyRepetitive(draft);
 const long=independent&&beats.length>=5;
 const leadKeys=new Set(['lead','lead performer','main performer','artist',key(draft.artistName)].filter(Boolean));
 const affirmingBrief=String(draft.creativeDirection??'').split(/[.!?;\n]+/)
  .filter(x=>!(/\b(?:not|no|without|never|avoid)\b/i).test(x)).join(' ');
 const explicitDouble=/\b(?:two (?:copies|versions) of|double of|clone of|duplicate of|mirror double of) (?:the )?(?:lead|artist|performer)\b/i.test(affirmingBrief);
 let transitRun=0;
 const readyBodies=new Set();
 for(const [i,b] of beats.entries()){
  const code=x=>errors.push('shot-'+(i+1)+':'+x), prev=beats[i-1], reference=fallback[i];
  if(!b||!reference||b.startSeconds!==reference.startSeconds){code('off-timeline');continue;}
  if(!b.blocking||!b.cinematography){code('missing-coverage');continue;}
  if(!explicitDouble&&(b.blocking.extras??[]).some(e=>leadKeys.has(key(e?.id))))code('lead-recast-as-extra');
  if(b.singing){
   if(!reference.singing)code('outside-planned-vocal-window');
   if(b.engine!=='ltx')code('not-audio-driven');
   if((b.blocking.extras??[]).length)code('multiple-featured-faces-in-vocal-shot');
   if(!['MS','MCU','CU'].includes(b.cinematography.size)||['POV','over-the-shoulder'].includes(b.cinematography.angle))code('vocal-mouth-not-readable');
  }
  if(long){
   const body=key(b.blocking.body), start=key(b.blocking.start), end=key(b.blocking.end);
   const way=transit(b.blocking.body)&&start&&end&&start!==end;
   transitRun=way&&!b.singing?transitRun+1:0;
   if(transitRun===3)code('unmotivated-consecutive-transit');
   if(way&&!b.singing&&body.length>=16&&readyBodies.has(body)&&key(prev?.blocking?.body)!==body)code('replayed-earlier-approach');
   if(way&&!b.singing)readyBodies.add(body);
  }
  if(prev?.blocking&&['obin',undefined].includes(draft.creativeDirectionMode)&&!b.singing&&!prev.singing){
   const a=key(b.blocking.body), p=key(prev.blocking.body), x=key(b.action), y=key(prev.action);
   if((a.length>=12&&a===p)||(x.length>=12&&x===y))code('repeated-action');
  }
 }
 if(long){
  const unlocked=beats.filter(b=>b?.cinematography&&!b.singing&&b.cinematography.size);
  const intended=String(draft.creativeDirection??'');
  const lockedScale=/\b(?:all|every|only|one|single) (?:wide|full body|full-body|medium|close[- ]up|unbroken|locked|static)\b/i.test(intended);
  if(unlocked.length>=4&&!lockedScale&&new Set(unlocked.map(b=>b.cinematography.size)).size<3&&
     new Set(fallback.filter(b=>!b?.singing&&b?.cinematography).map(b=>b.cinematography.size)).size>=3)
   errors.push('sequence:insufficient-shot-scale-coverage');
  if(unlocked.length>=5&&!lockedScale&&!unlocked.some(b=>['CU','ECU'].includes(b.cinematography.size))&&
     fallback.some(b=>!b?.singing&&['CU','ECU'].includes(b?.cinematography?.size)))
   errors.push('sequence:missing-readable-facial-detail');
 }
 return errors;
}
export function guardDirectorCandidate(beats,draft,fallback){
 const errors=directorViolations(beats,draft,fallback);
 if(errors.length)throw Error('Director candidate failed creative guard: '+errors.join(', '));
}
