// OACAA independent, staging-only critique. These comparisons prove consistency
// with supplied policy, not that a real render looks or sounds correct.
import {isDeepStrictEqual as equal} from 'node:util';
import {compileTimeline,makeMockOutput} from './timeline.mjs';

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const arr=x=>Array.isArray(x)?x:[];
const word=x=>typeof x==='string'&&x.trim().length>0;
const ident=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/.test(x);
const ms=x=>Number.isSafeInteger(x)&&x>=0&&x<=86400000;
const MAX=72;
const project=(x,keys)=>Object.fromEntries(keys.map(k=>[k,x?.[k]]));
const cam=x=>project(x,['size','angle','movement','lens']);
const ids=x=>Array.isArray(x)&&x.length<=12&&x.every(ident)&&new Set(x).size===x.length;
const uniqueShots=x=>Array.isArray(x)&&x.length<=MAX&&x.every(s=>ident(s?.id))&&new Set(x.map(s=>s.id)).size===x.length;
const uniqueMap=x=>new Map(arr(x).filter(s=>ident(s?.id)).map(s=>[s.id,s]));
const codes=x=>typeof x==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(x);
const key=x=>JSON.stringify([x.code,x.shotId,x.severity,x.source]);
const knownEngines=['minimax','kling','ltx'];
const fields={wardrobe:'locked-wardrobe-changed',environment:'locked-environment-changed'};
const noteOpt=(status,issues)=>({version:1,status,approved:false,dispatchAllowed:false,issues,
 score:{block:issues.filter(i=>i.severity==='block').length,review:issues.filter(i=>i.severity==='review').length},
 evidence:{kind:'deterministic-preproduction-structure',renderEvaluated:false,semanticFidelityVerified:false,
  measuredIdentity:false,measuredMotion:false,measuredLipSync:false,approvalRequired:true}});

export function evaluateConstitution(result,timeline,options={}){
 const issues=[],seen=new Set();
 const add=(code,shotId=null,severity='block',source='constitution')=>{
  const issue={code,shotId,severity,source};
  if(!seen.has(key(issue))){issues.push(issue);seen.add(key(issue));}
 };
 if(!plain(result)||result.previewOnly!==true||result.dispatchAllowed!==false||
    result.approvalRequired!==true||result.visual?.review?.generationAllowed!==false||
    (plain(timeline)&&(timeline.sendAllowed!==false||timeline.productionCalls!==0||timeline.dispatchAllowed===true)))add('staging-boundary-not-proven');
 if(!result?.plan){
  add('visual-plan-evidence-missing',null,'review');
  return noteOpt(issues.some(i=>i.severity==='block')?'blocked':'insufficient-evidence',issues);
 }
 if(!plain(options)){
  add('invalid-constitution-scopes');
  return noteOpt('blocked',issues);
 }
 const packet=result.planningInput, plan=result.plan, visual=result.visual;
 const approved=packet?.scenes, scenes=plan?.scenes, rows=timeline?.shots, board=visual?.board;
 if(![approved,scenes,rows,board].every(a=>uniqueShots(a)&&a.length>0)){
  add('incomplete-or-duplicate-shot-evidence');
  return noteOpt('blocked',issues);
 }
 if(timeline.kind!=='oacaa-variable-timeline'||!ms(packet?.music?.durationMs)||packet.music.durationMs<=0||
    timeline.durationMs!==packet.music.durationMs||!equal(timeline.soundtrack,{startMs:0,endMs:packet?.music?.durationMs,preserve:true}))
  add('approved-soundtrack-clock-changed');
 try{makeMockOutput(timeline);}catch{add('timeline-contract-fingerprint-mismatch');}
 if(scenes.length!==approved.length||rows.length!==approved.length||board.length!==approved.length)add('approved-shot-count-changed');
 const brief=options.creativeBrief??packet?.creativeBrief;
 if(!word(brief)||packet?.creativeBrief!==brief||plan.creativeBrief!==brief)add('exact-creative-brief-changed');
 const knownRefs=arr(packet?.references).map(x=>x?.id);
 if(!ids(knownRefs))add('owned-reference-evidence-invalid');
 const authorized=new Set(knownRefs);
 const ctxs=[['visual',visual?.review?.issues],['bible',visual?.bible?.issues],['blocking',visual?.blocking?.issues]];
 for(const [source,report] of ctxs){
  if(!Array.isArray(report)){add(source+'-evidence-missing',null,'review');continue;}
  if(report.length>2048){add(source+'-evidence-limit');continue;}
  for(const i of report){
   if(!codes(i?.code)||!(i.shotId===null||approved.some(s=>s.id===i.shotId))||!['block','review'].includes(i.severity)){
    add('invalid-'+source+'-finding');continue;
   }
   if(source!=='visual'||!ctxs.slice(1).some(([,others])=>arr(others).some(x=>x?.code===i.code&&x.shotId===i.shotId&&x.severity===i.severity)))
    add(i.code,i.shotId,i.severity,source);
  }
 }
 if(visual?.review?.status==='blocked'&&!issues.some(i=>i.severity==='block'))add('upstream-visual-stage-blocked');
 const bibles=uniqueMap(visual?.bible?.shots), blocking=uniqueMap(visual?.blocking?.shots);
 const cast=uniqueMap(visual?.bible?.characters);
 const wardrobe=uniqueMap(visual?.bible?.wardrobe);
 if(!Array.isArray(visual?.bible?.shots)||!Array.isArray(visual?.blocking?.shots))
  add('identity-and-blocking-shot-metadata-unavailable',null,'review');
 const previous=options.previousResult;
 const priorBoard=uniqueMap(previous?.visual?.board), priorScenes=uniqueMap(previous?.plan?.scenes), priorPolicies=uniqueMap(previous?.planningInput?.scenes);
 const requestedProtected=options.protectedShotIds??[];
 if(!Array.isArray(requestedProtected)||requestedProtected.some(id=>!approved.some(s=>s.id===id)))add('unknown-protected-shot');
 const protectedIds=new Set(arr(requestedProtected));
 if(options.cameraByShot!==undefined&&(!plain(options.cameraByShot)||
    Object.keys(options.cameraByShot).some(id=>!approved.some(s=>s.id===id))))add('unbound-camera-lock');
 let at=0;
 for(const [i,source] of approved.entries()){
  const {id}=source, s=scenes[i], row=rows[i], b=board[i], lock=source.policy;
  if(!ms(source.startMs)||!ms(source.endMs)||source.startMs!==at||source.endMs<=at||!plain(lock))
   add('trusted-shot-clock-invalid',id);
  at=source.endMs;
  const interval=project(source,['id','startMs','endMs']);
  if(![s,row,b].every(x=>plain(x)&&equal(interval,project(x,['id','startMs','endMs'])))){
   add('shot-clock-or-order-changed',id);continue;
  }
  if(!plain(lock))continue;
  const protectedShot=protectedIds.has(id)||b.protectedFromSuggestedChange===true||
    priorBoard.get(id)?.protectedFromSuggestedChange===true;
  const expectedCamera=options.cameraByShot?.[id];
  if(!equal(cam(s.camera),cam(b.camera))||(expectedCamera&&!equal(cam(s.camera),cam(expectedCamera))))
   add('locked-camera-changed',id);
  const refList=s.continuity?.referenceIds;
  if(!ids(refList)||!ids(lock.referenceIds)||!equal(refList,lock.referenceIds)||!equal(refList,b.referenceIds)||!equal(refList,row.referenceIds)||
     lock.referenceIds.some(r=>!authorized.has(r)))
   add('approved-identity-reference-changed',id);
  const opening=source.firstFrameReferenceId??null;
  if(row.firstFrameReferenceId!==opening||b.approvedOpeningFrameId!==opening||(opening!==null&&!arr(lock.referenceIds).includes(opening))||
     (lock.generator==='kling'&&opening===null))add('approved-opening-frame-changed',id);
  if(!knownEngines.includes(lock.generator)||s.generator!==lock.generator||row.engine!==lock.generator)add('qualified-generator-changed',id);
  const duration=s.endMs-s.startMs, generatorLength=row.sourceMs;
  if(!ms(generatorLength)||!ms(row.trimInMs)||!ms(row.trimOutMs)||row.trimInMs+duration+row.trimOutMs!==generatorLength||
      (row.engine==='minimax'&&(generatorLength<2000||generatorLength>10000||generatorLength%1000!==0))||
      (row.engine==='kling'&&generatorLength!==5000)||
      (row.engine==='ltx'&&(generatorLength<2000||generatorLength>10000||row.trimInMs||row.trimOutMs)))
   add('qualified-generator-source-span-changed',id);
  if(row.boardInputRevision!==b.inputRevision||typeof row.boardInputRevision!=='string'||!/^[0-9a-f]{64}$/.test(row.boardInputRevision))
   add('approved-board-revision-changed',id);
  for(const [field,code] of Object.entries(fields)){
   if(Object.hasOwn(lock.state??{},field)&&s[field]!==lock.state[field])add(code,id);
   if(lock.continuityMode==='continue'&&s[field]!==scenes[i-1]?.[field])add(code,id);
  }
  const from=lock.continuityMode==='continue'?approved[i-1]?.id:null;
  if(s.continuity?.mode!==lock.continuityMode||s.continuity?.fromSceneId!==from||row.continuityFromShotId!==from||
    b.dependsOnShotId!==from||(lock.continuityMode==='continue'&&!from))add('approved-continuity-edge-changed',id);
  if([['sectionId','sectionId'],['energy','energy'],['vocalActivity','vocalActivity']].some(([a,z])=>s[a]!==source[z]))
   add('music-analysis-lock-changed',id);
  const extras=arr(s.extras), roles=extras.map(x=>x?.id);
  if(!ids(lock.extrasIds)||!ids(roles)||!equal(roles,lock.extrasIds))add('approved-background-cast-changed',id);
  if(extras.some(x=>!word(x?.purpose)))add('background-purpose-missing',id);
  const duties=extras.map(x=>typeof x?.purpose==='string'?x.purpose.toLowerCase().trim().replace(/\s+/g,' '):'');
  if(duties.some((d,i)=>d&&duties.indexOf(d)!==i))add('identical-background-direction-needs-review',id,'review');
  const onFloor=blocking.get(id), roster=arr(bibles.get(id)?.cast);
  for(const person of roster){
   if(!plain(person)){add('invalid-visual-character',id);continue;}
   if(!cast.has(person.characterId)||person.role!==cast.get(person.characterId)?.role||
      (person.role==='background'&&!arr(lock.extrasIds).includes(person.characterId)))
    add('visual-character-scope-changed',id);
   if(person.wardrobeId!==null&&wardrobe.get(person.wardrobeId)?.characterId!==person.characterId)
    add('visual-wardrobe-owner-changed',id);
   if(person.wardrobeContinuity==='unexpected-change')add('visual-wardrobe-continuity-failed',id);
  }
  const openActors=arr(onFloor?.opening?.actors), closeActors=arr(onFloor?.closing?.actors);
  if(onFloor&&(b.environmentId!==onFloor.environmentId||!equal(b.opening,onFloor.opening)||!equal(b.closing,onFloor.closing)))
   add('board-layout-changed-since-blocking-review',id);
  const scopedActors=new Set([...arr(lock.extrasIds),...roster.map(x=>x.characterId)]);
  if([...openActors,...closeActors].some(x=>!scopedActors.has(x?.actorId)))add('unapproved-blocking-actor',id);
  if(roles.some(r=>!openActors.some(x=>x?.actorId===r)||!closeActors.some(x=>x?.actorId===r)))
   add('independent-background-blocking-unverified',id,'review');
  const singing=source.singing;
  const sync=singing===true?'isolated-vocal':'none';
  if(typeof singing!=='boolean'||s.singing!==singing||s.lipSync!==sync||b.lipSync!==sync||row.lipSync!==sync||
     (singing&&(s.generator!=='ltx'||roles.length||openActors.length>1||closeActors.length>1||
       !['MS','MCU','CU'].includes(s.camera?.size)||['POV','over-the-shoulder'].includes(s.camera?.angle)||
       !arr(s.approvedVocalWindows).some(v=>ms(v?.startMs)&&ms(v?.endMs)&&v.startMs<=s.startMs&&v.endMs>=s.endMs))))
   add('approved-artist-only-lip-sync-changed',id);
  if(!word(s.enginePrompt)||!s.enginePrompt.startsWith(brief+'\n\n')||row.generatorPrompt!==s.enginePrompt)
   add('validated-model-prompt-changed',id);
  if(s.edit?.transition!==lock.editTransition||s.edit?.durationMs!==lock.editDurationMs||
      b.transition?.transition!==lock.editTransition||b.transition?.durationMs!==lock.editDurationMs)
   add('approved-edit-style-changed',id);
  if(s.edit?.atMs!==source.startMs)add('derived-scene-edit-clock-mismatch',id);
  if(b.transition?.atMs!==source.startMs)add('board-edit-revision-needs-regeneration',id);
  const editType=lock.editTransition==='fade'?'fade-out':lock.editTransition, editDuration=lock.editDurationMs;
  if(!plain(row.editorial)||row.editorial.pictureOnly!==true||row.editorial.type!==editType||
    (['fade-out','dissolve'].includes(editType)&&(row.editorial.startMs!==s.startMs-editDuration||row.editorial.endMs!==s.startMs||s.singing||scenes[i-1]?.singing))||
    (editType==='dissolve'&&(row.trimInMs<editDuration||row.editorial.incomingSourceStartMs!==row.trimInMs-editDuration))||
    (editType==='match-cut'&&row.editorial.reviewToleranceMs!==editDuration))add('validated-picture-editorial-changed',id);
  if(plain(row.editorial)&&row.editorial.atMs!==source.startMs)
   add('derived-timeline-edit-clock-mismatch',id);
  if(protectedShot&&previous){
   const old=priorBoard.get(id),oldScene=priorScenes.get(id),oldPolicy=priorPolicies.get(id);
   if(!old||!oldScene||!oldPolicy||!equal(old,b)||!equal(oldScene,s)||!equal(oldPolicy,source))
    add('protected-approved-shot-changed',id);
  }else if(protectedShot&&!previous)add('protected-shot-prior-revision-not-supplied',id,'review');
 }
 if(at!==timeline.durationMs)add('timeline-does-not-cover-approved-recording');
 // An even fully consistent package has never evaluated output pixels or audio.
 add('semantic-creative-review-remains',null,'review');
 add('render-quality-and-lip-sync-unmeasured',null,'review');
 return noteOpt(issues.some(i=>i.severity==='block')?'blocked':'owner-review-required',issues);
}

export function optimizePlan(result,timeline,options={}){
 let nextResult=result,nextTimeline=timeline,review=evaluateConstitution(result,timeline,options);
 const history=[];
 const limit=Number.isInteger(options?.maxPasses)?Math.max(0,Math.min(2,options.maxPasses)):2;
 let attempted=0;
 for(const first of [true,false]){
  const target=first?'derived-scene-edit-clock-mismatch':'derived-timeline-edit-clock-mismatch';
  const deltas=review.issues.filter(i=>i.code===target&&i.source==='constitution');
  if(!deltas.length)continue;
  if(attempted++>=limit)break;
  const draftResult=first?structuredClone(nextResult):nextResult;
  let draftTimeline=first?nextTimeline:structuredClone(nextTimeline);
  const changed=[];
  for(const {shotId:id} of deltas){
   const source=uniqueMap(nextResult.planningInput?.scenes).get(id);
   const board=uniqueMap(nextResult.visual?.board).get(id);
   const row=uniqueMap(draftTimeline?.shots).get(id);
   const scene=uniqueMap(draftResult.plan?.scenes).get(id);
   // Do not alter a protected shot, an uncertain boundary, or a retained asset
   // revision. No offsets, pacing, inputs, camera or prose are rewritten.
   if(arr(options?.protectedShotIds).includes(id)||board?.protectedFromSuggestedChange===true||
      uniqueMap(options?.previousResult?.visual?.board).get(id)?.protectedFromSuggestedChange===true||
      ![board,row,scene].every(x=>plain(x)&&x.startMs===source?.startMs&&x.endMs===source?.endMs)||
      !ms(source?.startMs)||board.transition?.atMs!==source.startMs)continue;
   if(first&&plain(scene.edit))scene.edit.atMs=source.startMs;
   else if(!first&&plain(row.editorial)&&Object.hasOwn(row.editorial,'atMs'))row.editorial.atMs=source.startMs;
   else continue;
   changed.push(id);
  }
  if(!changed.length)continue;
  if(!first){
   // Recompile purely local derived data to ensure the repaired marker matches
   // the rest of the contract. Reject if any other information would change.
   const sources=Object.fromEntries(draftTimeline.shots.map(s=>[s.id,project(s,['sourceMs','trimInMs'])]));
   const inserts=arr(draftTimeline.inserts).map(s=>project(s,['id','shotId','startMs','endMs','referenceId']));
   try{
    const regenerated=compileTimeline(draftResult,{sourceByShot:sources,inserts});
    const {contractFingerprint:old,...oldBody}=draftTimeline;
    const {contractFingerprint:fresh,...freshBody}=regenerated;
    if(!equal(oldBody,freshBody))continue;
    draftTimeline=regenerated;
   }catch{continue;}
  }
  const verified=evaluateConstitution(draftResult,draftTimeline,options);
  const oldKeys=new Set(review.issues.map(key));
  // A pass is accepted only if it resolves a blocker and introduces no new
  // issue. In particular no "repair" can approve, replace or hide a hold.
  if(verified.score.block>=review.score.block||verified.issues.some(i=>!oldKeys.has(key(i))))continue;
  history.push({kind:first?'rederive-scene-edit-marker':'rederive-editorial-marker',shotIds:changed,
   priorBlockers:review.score.block,remainingBlockers:verified.score.block,accepted:true});
  nextResult=draftResult;nextTimeline=draftTimeline;review=verified;
 }
 return {result:nextResult,timeline:nextTimeline,review,history,passes:history.length};
}
