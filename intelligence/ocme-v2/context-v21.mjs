// OCME v2.1: reason over approved, adjacent shot state. This module does not
// generate facts, infer a new shot, send requests, or splice neighboring prose
// into a provider prompt. Only bounded editorial instructions can be emitted.
const transitions = /\b(?:flashback|flash[- ]forward|time jump|jump forward in time|dream sequence|hard reset|jump cut|intentional(?:ly)? (?:breaks? continuity|discontinuity))\b/i;
const resetProhibition = /\b(?:no|never|without|avoid|do not|don['’]t)\s+(?:(?:another|a|an|new|the|a new|a repeated|an unnecessary)\s+)*(?:repeat(?:ed|ing)?\s+(?:entrance|entry|opening)|reset(?:s|ting)?\b|start(?:ing)? over|re[- ]?enter(?:ing|s)?\b|entrance\b)/i;
const denials = {
  cast: /\b(?:no|never|without|avoid|do not|don['’]t)\s+(?:(?:any|the|add|additional|new)\s+)*(?:crowds?|extras?|background characters|background people|second singer)\b/i,
  singing: /\b(?:no|never|without|avoid|do not|don['’]t)\s+(?:(?:any|visible|the|show|add)\s+)*(?:sing(?:s|ing)?|lip[- ]?sync|mouth(?:ing)? (?:the )?lyrics)\b/i,
  camera: /\b(?:no|never|without|avoid|do not|don['’]t)\s+(?:(?:any|the|use|add|show|camera)\s+)*(?:dolly|orbit|pan(?:ning)?|tracking|crane|push[- ]in|pull[- ]back|handheld|camera movement|moves?)\b/i,
};
const stateRules = {
  identity: /\b(?:same|unchanged|keep|retain|preserve)\b[^.!?;\n]{0,38}\b(?:identity|appearance|face|hair|hairstyle)\b/i,
  wardrobe: /\b(?:same|unchanged|keep|retain|preserve)\b[^.!?;\n]{0,38}\b(?:wardrobe|outfit|costume|dress|accessories)\b/i,
  environment: /\b(?:same|unchanged|keep|retain|preserve)\b[^.!?;\n]{0,38}\b(?:location|room|setting|environment|layout|geography)\b/i,
};
const changes = {
  identity: /\b(?:change(?:s|d| into)?|new|different|switch(?:es)? to)\b[^.!?;\n]{0,32}\b(?:identity|appearance|face|hair|hairstyle)\b/i,
  wardrobe: /\b(?:change(?:s|d| into)?|new|different|switch(?:es)? to)\b[^.!?;\n]{0,32}\b(?:wardrobe|outfit|costume|dress|accessories)\b/i,
  environment: /\b(?:change(?:s|d| into)?|new|different|switch(?:es)? to|cut to)\b[^.!?;\n]{0,32}\b(?:location|room|setting|environment|layout|geography)\b/i,
};
const explicitNegation = /\b(?:no|never|without|avoid|do not|don['’]t|not)\b\s*(?:\S+\s+){0,4}$/i;
const block = c => c?.intelligence?.blocking;
const fromScene = (job,c) => {
  if (!Array.isArray(job?.scenePrompts) || !Number.isFinite(c?.startSeconds)) return '';
  const value=job.scenePrompts.find(s=>s?.startSeconds===c.startSeconds)?.prompt;
  return typeof value==='string'?value.slice(0,5000):'';
};
const action = c => [block(c)?.start,block(c)?.body,block(c)?.finish].filter(s=>typeof s==='string').join('\n').slice(0,5000);
const enabled = (phrase, input) => {
 // Conjunctions introducing a new instruction and hard punctuation stop
 // negation scope. Keep scanning if the first occurrence was only negated.
 return input.split(/[\n.;!?]+|\b(?:but|instead|however|then)\b/gi).some(clause=>
   [...clause.matchAll(new RegExp(phrase.source,phrase.flags+'g'))].some(match=>
     !explicitNegation.test(clause.slice(Math.max(0,match.index-100),match.index).split(/[,]+/).at(-1))));
};
const safeStateKeys=x=>Object.keys(stateRules).filter(k=>enabled(stateRules[k],x));
const sameTimeline=(before,after)=>Number.isFinite(before?.startSeconds)&&Number.isFinite(before?.durationSeconds)&&before.durationSeconds>0&&Number.isFinite(after?.startSeconds)&&Math.abs(before.startSeconds+before.durationSeconds-after.startSeconds)<.001;
const carry=c=>c?.continuation===true||c?.frameContinuation===true||block(c)?.carryAction===true;
const cameraSignals=['tracking','handheld'];
export function buildContextV21(job,index) {
  const clips = job?.clips;
  if (!Number.isInteger(index)||!Array.isArray(clips)||clips.length>72||index<0||index>=clips.length) return null;
  const current=clips[index], previous=clips[index-1], following=clips[index+1];
  if (current?.number!==index+1) return null;
  const priorKnown=previous?.number===index&&sameTimeline(previous,current);
  const nextKnown=following?.number===index+2&&sameTimeline(current,following);
  const shot=fromScene(job,current)||action(current);
  const prev=priorKnown?(fromScene(job,previous)||action(previous)):'';
  const next=nextKnown?(fromScene(job,following)||action(following)):'';
  const intentionalChange=enabled(transitions,shot);
  const incoming=priorKnown&&carry(current)&&!intentionalChange;
  const plannedChange=Object.keys(changes).filter(key=>enabled(changes[key],shot));
  const incomingState=incoming?safeStateKeys(prev).filter(k=>!plannedChange.includes(k)):[];
  const nextIsCut=enabled(transitions,next)||Object.keys(changes).some(key=>enabled(changes[key],next));
  return Object.freeze({
    continuityFrom:incoming?previous.number:null,
    continuityTo:nextKnown&&carry(following)&&!nextIsCut?following.number:null,
    intentionalChange, plannedChange:Object.freeze(plannedChange), incomingState:Object.freeze(incomingState),
    noReset:resetProhibition.test(shot),
    denied:Object.freeze(Object.keys(denials).filter(k=>denials[k].test(shot))),
  });
}
export function contextualIntentV21(context,intent) {
  const contextV21=context?.contextV21;
  if (!contextV21 || !intent) return {intent,blockedKernels:[],executionNotes:[],contextApplied:false};
  const locks=new Set(intent.locks||[]), exclude=new Set(intent.exclude||[]), weights={...intent.weights};
  const blockedKernels=new Set(),executionNotes=[];
  const brief=typeof context.brief==='string'?context.brief.slice(0,8000):'';
  const local=typeof context.shotText==='string'?context.shotText.slice(0,8000):'';
  const deny=key=>contextV21.denied?.includes(key)||denials[key].test(brief)||denials[key].test(local);
  if(deny('cast')){locks.add('cast');blockedKernels.add('ensemble');exclude.add('group');exclude.add('duet');}
  if(deny('singing')){locks.add('singing');blockedKernels.add('performance');exclude.add('singing');}
  if(deny('camera')){locks.add('camera');for(const cue of cameraSignals)exclude.add(cue);}
  const planned=Object.keys(changes).filter(k=>contextV21.plannedChange?.includes(k));
  const inherited=Object.keys(stateRules).filter(k=>contextV21.incomingState?.includes(k)&&!planned.includes(k));
  const preserveCurrent=key=>safeStateKeys(brief).includes(key)||safeStateKeys(local).includes(key);
  const conflictingChange=planned.some(preserveCurrent);
  const allowCarry=Number.isInteger(contextV21.continuityFrom)&&contextV21.continuityFrom>0;
  if(contextV21.intentionalChange||enabled(transitions,local)||planned.length){
    locks.add('editing');
    if(contextV21.intentionalChange||enabled(transitions,local)||conflictingChange) {
      blockedKernels.add('continuity');exclude.add('carry');
    }
    for(const key of planned)locks.add(key);
    if(!conflictingChange) executionNotes.push('- Honor the approved change at this cut. Carry only state left unchanged by the brief.');
  } else if(allowCarry) {
    if(!exclude.has('carry'))weights.carry=Math.max(weights.carry||0,5);
    for(const key of inherited)locks.add(key);
    executionNotes.push('- For this approved continuation only, start from the preceding approved end state; do not replay the preceding action.');
  }
  if(!contextV21.intentionalChange&&!conflictingChange&&Number.isInteger(contextV21.continuityTo)&&contextV21.continuityTo>0)
    executionNotes.push('- End at the current shot’s approved finish state so the next approved continuation can pick it up.');
  if(contextV21.noReset||resetProhibition.test(brief)||resetProhibition.test(local)){
    exclude.add('entrance');
    if(!executionNotes.some(s=>s.includes('replay'))) executionNotes.push('- Do not add or replay an entrance or reset the directed action.');
  }
  if(conflictingChange) return {intent,blockedKernels:[],executionNotes:[],contextApplied:false,needsIntentReview:true};
  for(const k of exclude)delete weights[k];
  return {intent:{...intent,weights,locks:[...locks],exclude:[...exclude]},blockedKernels:[...blockedKernels],executionNotes,contextApplied:Boolean(executionNotes.length||blockedKernels.size||exclude.size!==(intent.exclude||[]).length)};
}
