// Closed, typed production policy for Film School craft that OCME has admitted.
// Decisions are subordinate to the artist, structural contract and dispatch gate.
// They do not grant authority, infer absent assets, or certify generated footage.
const qualifications=new Set(['independently-validated','production-verified','independent-film-school-review']);
const decisionPolicy='film-production-application-v1';
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=3_600_000;
const shotKey=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(v);
const isArray=(v,max)=>Array.isArray(v)&&v.length<=max;
const distinctIds=v=>isArray(v,12)&&v.every(shotKey)&&new Set(v).size===v.length?v:[];
const deepFreeze=x=>{
 if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))deepFreeze(v);Object.freeze(x);}
 return x;
};
const conditions=deepFreeze({
 'visual-bookend-frames':['editing','motion'],
 'visual-world-anchor':['environment','camera'],
 'visual-identity-anchors':['identity'],
 'visual-wardrobe-boundary':['wardrobe'],
 'visual-reference-coverage':['camera','identity'],
 'visual-fabric-contact':['wardrobe','motion'],
 'visual-portal-handoff':['motion','editing'],
 'visual-ensemble-intent':['cast','motion'],
 'visual-rhythm-performance':['singing','editing'],
});
export const filmDecisionLocks=conditions;
const measuredKind='plan-requirement-not-footage-verification';
const definitions=deepFreeze({
 'frame-bookends':{phase:'narrative',notes:'Carry the opening and closing action phase and eyeline across adjoining coverage without inventing story events.',
   check:'film-qa-frame-handoff',repair:'reframe-shot-bookends'},
 'spatial-anchor':{phase:'camera',notes:'Keep the approved spatial mark and light side; do not add a reverse angle without geometry.',
   check:'film-qa-spatial-anchor',repair:'recheck-established-camera-axis'},
 'same-character-reference':{phase:'identity',notes:'Compare visible identity and silhouette against the same approved character and mark missing viewpoints unknown.',
   check:'film-qa-identity-anchor',repair:'restore-approved-character-reference'},
 'wardrobe-boundary':{phase:'continuity',notes:'Carry the approved wardrobe and accessories unless this beat has an approved change.',
   check:'film-qa-wardrobe-boundary',repair:'restore-approved-wardrobe-reference'},
 'same-reference-camera-coverage':{phase:'camera',notes:'Use the approved reference angle, or mark missing coverage without inventing a new identity viewpoint.',
   check:'film-qa-reference-angle',repair:'restore-approved-reference-angle'},
 'material-contact':{phase:'action',notes:'Check contact and clearance using the approved material and movement only.',
   check:'film-qa-material-contact',repair:'restore-approved-clearance-within-shot'},
 'continue-approved-action':{phase:'action',notes:'Resume the approved action from its final pose and screen direction without repeating it.',
   check:'film-qa-action-continues',repair:'repair-action-handoff-only'},
 'independent-background-actions':{phase:'background',notes:'Direct only approved background cast, with separate roles, clear paths, and independent timing unless explicitly choreographed.',
   check:'film-qa-background-has-purpose',repair:'recheck-background-body-paths-only'},
 'score-cue-check':{phase:'editing',notes:'Before approving the existing cut, compare it to measured musical events. Never retime the approved recording.',
   check:'film-qa-score-cue',repair:'recheck-cut-against-original-score'},
 'lead-vocal-window':{phase:'lip-sync',notes:'Compare visible lead performance with the approved isolated vocal window; do not change the lip-sync engine or apply sync to extras.',
   check:'film-qa-lead-vocal-window',repair:'recheck-authorized-vocal-window-only'},
});
const qaConditions=deepFreeze({
 'frame-bookends':['opening-closing-phase-mismatch'],
 'spatial-anchor':['director-disagrees-with-approved-camera','blocked-screen-direction','screen-direction-reversal','camera-axis-crossed'],
 'same-character-reference':['identity-anchor-mismatch','review-failed-identity'],
 'wardrobe-boundary':['locked-wardrobe-changed','wardrobe-continuity-mismatch'],
 'same-reference-camera-coverage':['director-disagrees-with-approved-camera','unapproved-reference-angle'],
 'material-contact':['contact-clearance-failed','physical-overlap'],
 'continue-approved-action':['action-phase-mismatch','unmotivated-action-restart'],
 'independent-background-actions':['unapproved-background-canon','background-path-intersection','background-behavior-missing'],
 'score-cue-check':['cut-outside-music-cue-tolerance','film-score-cue-review'],
 'lead-vocal-window':['non-lead-visible-during-isolated-lip-sync','lead-vocal-window-mismatch','missing-authorized-vocal-window'],
});
const decisionTechnique=deepFreeze({
 'frame-bookends':'visual-bookend-frames','spatial-anchor':'visual-world-anchor',
 'same-character-reference':'visual-identity-anchors','wardrobe-boundary':'visual-wardrobe-boundary',
 'same-reference-camera-coverage':'visual-reference-coverage','material-contact':'visual-fabric-contact',
 'continue-approved-action':'visual-portal-handoff','independent-background-actions':'visual-ensemble-intent',
 'score-cue-check':'visual-rhythm-performance','lead-vocal-window':'visual-rhythm-performance',
});
export function filmProductionDecisions({
 filmEvidence,locks=[],protectedShot=false,continuing=false,leadSinging=false,extrasIds,
 authorizedVocal=false,scoreCueDistanceMs,scoreEnd=false,lockedCamera=false,referenceIds,
 approvedWardrobe=false,approvedWorldGeometry=false,
}={}){
 const decisions=[],qa=[];
 const result=()=>deepFreeze({policy:decisionPolicy,decisions,qa,protectedShot:protectedShot===true,
  footageQualified:false,dispatchAuthorized:false});
 if(!isArray(filmEvidence,9)||!isArray(locks,32)||locks.some(x=>typeof x!=='string')||protectedShot!==false)return result();
 const refs=distinctIds(referenceIds), extras=distinctIds(extrasIds);
 const seen=new Set();
 const add=(name,x,detail={})=>{
  const d=definitions[name];
  if(seen.has(name))return;
  seen.add(name);
  decisions.push({id:name,evidenceId:x.id,qualification:x.qualification,phase:d.phase,notes:d.notes,...detail});
  qa.push({check:d.check,evidenceId:x.id,decisionId:name,verification:measuredKind});
 };
 for(const x of filmEvidence){
  if(!x||!Object.hasOwn(conditions,x.id)||!qualifications.has(x.qualification)||
   conditions[x.id].some(k=>locks.includes(k)))continue;
  // The only machine-validated hypothesis in memory is cut-to-beat alignment.
  // It cannot establish singer visibility or alter other creative components.
  const measuredOnly=x.qualification==='independently-validated';
  if(measuredOnly&&x.id!=='visual-rhythm-performance')continue;
  switch(x.id){
   case 'visual-bookend-frames':add('frame-bookends',x,{requireSameActionPhaseWhenContinuous:continuing===true});break;
   case 'visual-world-anchor':if(lockedCamera===false)add('spatial-anchor',x,{approvedWorldGeometry:approvedWorldGeometry===true});break;
   case 'visual-identity-anchors':if(refs.length)add('same-character-reference',x,{referenceIds:refs});break;
   case 'visual-wardrobe-boundary':if(approvedWardrobe===true)add('wardrobe-boundary',x);break;
   case 'visual-reference-coverage':if(lockedCamera===false&&refs.length)add('same-reference-camera-coverage',x,{referenceIds:refs});break;
   case 'visual-fabric-contact':if(approvedWardrobe===true&&continuing===true)add('material-contact',x);break;
   case 'visual-portal-handoff':if(continuing===true)add('continue-approved-action',x);break;
   case 'visual-ensemble-intent':if(extras.length&&leadSinging===false)add('independent-background-actions',x,{approvedExtraIds:extras});break;
   case 'visual-rhythm-performance':
    if(scoreEnd===false&&finite(scoreCueDistanceMs))add('score-cue-check',x,{cueDistanceMs:scoreCueDistanceMs,reviewThresholdMs:200,
      needsReview:scoreCueDistanceMs>200,preserveOriginalClock:true});
    if(!measuredOnly&&x.qualification==='production-verified'&&leadSinging===true&&authorizedVocal===true)
     add('lead-vocal-window',x,{performer:'approved-lead-only',route:'preserve-existing-approved-method'});
    break;
   default:break;
  }
 }
 return result();
}

export function filmTargetedCorrections(decisionSet,{shotId,issues,protectedShot=false}={}){
 if(protectedShot!==false||decisionSet?.policy!==decisionPolicy||decisionSet.protectedShot!==false||!shotKey(shotId)||
   !isArray(issues,256)||!isArray(decisionSet.decisions,9))return [];
 const out=[];
 for(const d of decisionSet.decisions){
  if(!Object.hasOwn(definitions,d?.id)||!qualifications.has(d.qualification)||d.evidenceId!==decisionTechnique[d.id]||
    (d.qualification==='independently-validated'&&d.id!=='score-cue-check'))continue;
  const tags=qaConditions[d.id];
  const triggers=[...new Set(issues.filter(i=>i?.shotId===shotId&&tags.includes(i.code)&&['review','block'].includes(i.severity)).map(i=>i.code))].sort();
  if(!triggers.length)continue;
  out.push({shotId,kind:'review-film-shot-correction',correction:definitions[d.id].repair,
    sourceTechniqueId:d.evidenceId,triggerCodes:triggers,requiresApproval:true,preserveOtherApprovedShots:true,
    mayDispatch:false,mayRegenerate:false});
 }
 return deepFreeze(out);
}

const supportedEngines=new Set(['minimax','kling','ltx']);
const scopeValue=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(x);
/**
 * The Film School evidence cannot verify provider behavior. A separate OCME
 * exact-revision matched, production-reviewed route can be ranked for review
 * only among already compatible priced candidates, leaving checkout unchanged.
 */
export function filmVerifiedRoute({evidence,choices,selectedEngine,format,genre,task,protectedShot=false,
 ownerRouteLocked=false,locks=[],availableBudgetUSD,authorizedVocal=false,leadSinging=false}={}){
 if(!evidence?.retrieve||protectedShot!==false||ownerRouteLocked!==false||!isArray(locks,32)||
   locks.some(x=>['singing','camera','identity','motion','story'].includes(x))||!supportedEngines.has(selectedEngine)||
   !isArray(choices,3)||!finite(availableBudgetUSD)||![format,genre,task].every(scopeValue))
  return null;
 const existing=choices.find(x=>x?.engine===selectedEngine&&x.compatible===true&&finite(x.estimatedUSD));
 if(!existing)return null;
 const technique='visual-comparable-route';
 const verified=choices.filter(x=>{
  if(!supportedEngines.has(x?.engine)||!scopeValue(x.modelRevision)||x.modelRevision==='endpoint-label'||
    x.compatible!==true||!finite(x.estimatedUSD)||x.estimatedUSD>availableBudgetUSD||x.estimatedUSD>existing.estimatedUSD||
    (leadSinging===true&&(authorizedVocal!==true||x.supportsApprovedVocal!==true))||
    (leadSinging===false&&x.engine==='ltx'))return false;
  try{
   const scope={engine:x.engine,modelRevision:x.modelRevision,format,genre,task};
   const proof=evidence.retrieve(scope,{techniqueIds:[technique]});
   return proof?.mode==='apply'&&!proof.unavailable&&proof.validatedIds?.includes(technique)&&!proof?.suppressedIds?.includes(technique)&&
    proof?.records?.some(r=>r.id===technique&&r.state==='validated'&&(r.sources?.includes('oacaa-detached-reviewed')||r.sources?.includes('oacaa-production-outcome-verified')));
  }catch{return false;}
 }).sort((a,b)=>a.estimatedUSD-b.estimatedUSD||a.engine.localeCompare(b.engine));
 const best=verified.find(x=>x.engine===selectedEngine)??verified[0];
 return best?deepFreeze({suggestedEngine:best.engine,modelRevision:best.modelRevision,estimatedUSD:best.estimatedUSD,
   existingRoutePreserved:true,requiresApproval:true,mayDispatch:false,proof:'exact-production-reviewed-route'}):null;
}
