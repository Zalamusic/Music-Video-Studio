// Local preview bridge to the existing visual/music planner. No handlers can launch tools,
// cross tenant boundaries, change the plan, or promote results into production memory.
import {visualMemoryCards} from '../visual-memory.mjs';
import {curriculum} from '../ocme-v2/director.mjs';
import {recipes} from '../ocme.mjs';
import {musicSceneContract} from '../ocme-music-planning.mjs';
const keys=new Set([...visualMemoryCards.map(c=>c.id),...curriculum.map(c=>c.id),...Object.keys(recipes)]);
const limited=(a,n=72)=>Array.isArray(a)?a.slice(0,n):[];
const shotId=s=>typeof s==='string'&&/^scene-(?:[1-9]|[1-6]\d|7[0-2])$/.test(s);
const ts=x=>Number.isSafeInteger(x)&&x>=0&&x<=360000;
const rate=x=>Number.isFinite(x)&&x>=0&&x<=10000;
const word=(x,set)=>set.includes(x)?x:null;
const round=x=>Math.round(x*1e6)/1e6;
const has=(rows,fn)=>rows.some(fn);
const count=(rows,fn)=>rows.filter(fn).length;
const models=['minimax','kling','ltx'];
const styles=['auto','story','short-film','hybrid','performance'];
const moods=['low','medium','high','unknown'];
const cues=['score-end','score-start','song-start','song-end','vocal-start','vocal-end','section','downbeat-candidate','downbeat','beat','onset','timing-fallback'];
const cuts=['cut','match-cut','fade','dissolve'];
const labels=['intro','verse','chorus','bridge','instrumental','instrumental-break','outro','unknown','section','hook','refrain'];
const rcodes=['proven','promising','failed','deprecated'];
const flags=new Set(['actor-path-collision','actor-path-unverified','approved-background-blocking-missing','background-appearance-unverified',
 'background-purpose-missing','background-timing-unverified','blocking-cast-missing','blocking-layout-missing','camera-axis-unverified',
 'duplicate-actor','invalid-action-progress','invalid-entry-portal','invalid-exit-portal','lighting-jump','lighting-unverified','path-outside-room',
 'position-reset-between-shots','screen-direction-axis-crossing','action-restarted','action-reset-between-shots','visual-duration-mismatch',
 'creative-brief-changed','duplicate-approved-image-content','protected-shot-not-on-timeline','unapproved-background-canon','blocking-actor-outside-shot-approval',
 'director-disagrees-with-approved-camera','non-lead-visible-during-isolated-lip-sync','prompt-lost-original-brief','cut-outside-music-cue-tolerance',
 'visual-estimate-not-within-approved-budget','visual-identity-and-fabric-not-measured','creative-interpretation-needs-semantic-review',
 'SHOT_CAST_UNREVIEWED','INVALID_APPROVED_WARDROBE_CHANGE','UNKNOWN_OR_DUPLICATE_SHOT_CHARACTER','INVALID_SHOT_CHARACTER_DIRECTION',
 'WRONG_CHARACTER_WARDROBE','SHOT_WARDROBE_UNREVIEWED','UNAPPROVED_WARDROBE_DRIFT','MISSING_SHOT_IDENTITY_REFERENCE','UNREFERENCED_EXPRESSION',
 'MISSING_SHOT_WARDROBE_REFERENCE','UNTETHERED_WARDROBE_CHANGE_APPROVAL']);
function trusted(ctx){
 const received=ctx?.visualResult;
 const v=received?.previewOnly===true&&received?.dispatchAllowed===false?received:null, visual=v?.visual, packet=v?.planningInput, plan=v?.plan;
 const board=limited(visual?.board).filter(x=>shotId(x?.id)), scenes=limited(plan?.scenes).filter(x=>shotId(x?.id)), policy=limited(packet?.scenes).filter(x=>shotId(x?.id));
 const impacts=limited(visual?.review?.issues,1024).map(q=>({code:flags.has(q?.code)?q.code:'unclassified-visual-issue',
  shotId:shotId(q?.shotId)&&board.some(s=>s.id===q.shotId)?q.shotId:null,severity:q?.severity==='block'?'block':'review'}));
 const evaluation=word(ctx?.evaluation?.status,['blocked','owner-review-required']);
 const policyEvaluation=evaluation?limited(ctx.evaluation.issues,1024):[];
 const timeline=ctx?.timeline?.kind==='oacaa-variable-timeline'&&ctx.timeline.sendAllowed===false?ctx.timeline:null;
 const overlays=new Map();
 for(const m of limited(ctx?.memory)){
  const scene=policy.find(s=>s.id===m?.shotId), scope=m?.scope, selected=scene?.policy;
  const task=scene?.singing===true?'performance':selected?.extrasIds?.length?'ensemble':selected?.continuityMode==='continue'?'continuity':'narrative';
  const genre=packet?.music?.genreChosenByArtist??packet?.music?.genreSuggestion??'';
  const exact=typeof scope?.modelRevision==='string'&&/^[A-Za-z0-9_.-]{4,80}$/.test(scope.modelRevision)&&scope.modelRevision!=='endpoint-label';
  if(scene&&exact&&scope.engine===selected?.generator&&scope.format===packet.format&&scope.genre===genre&&scope.task===task&&
     !overlays.has(m.shotId))overlays.set(m.shotId,m.reviewedOverlay);
 }
 return {visual,packet,plan,board,scenes,policy,impacts,overlays,evaluation,policyEvaluation,timeline,score:packet?.music??{},bible:visual?.bible??{},renderEstimateUSD:v?.renderEstimateUSD};
}
const note=(code,at)=>({code,...(shotId(at)?{shotId:at}:{})});
const result=(status,artifacts={},signals=[])=>({status,artifacts,signals:limited(signals,72)});
const spec=(id,dependsOn,run)=>Object.freeze({id,dependsOn:Object.freeze(dependsOn),authority:'preview-only',run});
const subset=(b,re)=>b.impacts.filter(x=>re.test(x.code)).slice(0,72).map(q=>note(q.code,q.shotId));
const counters=(x,n)=>limited(x,n).length;
const activity=['present','absent','unknown'];

export const specialists=Object.freeze(Object.fromEntries([
 spec('music',[],b=>{
  const s=b.score, duration=ts(s.durationMs)?s.durationMs:null;
  if(!duration)return result('unavailable',{},[note('music-review-no-measured-score')]);
  const stampCount=(rows,n)=>count(limited(rows,n),t=>ts(t)&&t<duration);
  return result('ready',{durationMs:duration,beatCount:stampCount(s.beatsMs,3600),downbeatCandidates:stampCount(s.downbeatsMs,1500),
   onsetCount:stampCount(s.onsetsMs,4800),acousticSectionCount:counters(s.sections,100),approvedLyricCueCount:counters(s.reviewedLyricCues,1000),
   estimatedWordCount:counters(s.words,2200),hasV33Windows:counters(s.upstreamV33?.energyWindows,120)>0,
   genreBasis:s.genreChosenByArtist?'artist-selected':s.genreSuggestion?'classified-estimate':'unknown',
   vocalStatus:word(s.vocalStatus,['unavailable-no-isolated-stem','no-stem-activity-detected','observed-isolated-stem-activity','unknown'])??'unclassified'});
 }),
 spec('cinematography',[],b=>{
  const brief=b.packet?.creativeBrief, same=typeof brief==='string'&&brief.length>0&&b.plan?.creativeBrief===brief;
  const camera=b.board.map(s=>({shotId:s.id,size:word(s.camera?.size,musicSceneContract.camera.size),
   angle:word(s.camera?.angle,musicSceneContract.camera.angle),movement:word(s.camera?.movement,musicSceneContract.camera.movement),
   lensMm:word(s.camera?.lens,musicSceneContract.camera.lens),protected:s.protectedFromSuggestedChange===true}));
  return result(!brief?'unavailable':'review',{structuralBriefMatch:same,signedOffSemanticIntent:false,productionStyle:word(b.packet?.productionStyle,styles),
   shots:camera,measuredCreativeFraming:false},
   [note(same?'artist-intent-needs-semantic-review':'structured-brief-missing-or-different'),...subset(b,/camera|axis|direction/)]);
 }),
 spec('research',['cinematography'],b=>{
  const cards=new Map();
  for(const s of b.board)for(const r of limited(s.reviewedMemory?.research,32)){
   if(keys.has(r?.id)&&r.status==='research'&&r.action==='review-only'&&Number.isInteger(r.count)&&r.count>0&&r.count<=10000)
    cards.set(r.id,Math.max(cards.get(r.id)??0,r.count));
  }
  for(const o of b.overlays.values())for(const r of limited(o?.records,32))
   if(keys.has(r?.id)&&r.state==='research'&&!cards.has(r.id))cards.set(r.id,1);
  return result(cards.size?'review':'unavailable',{candidates:[...cards].sort(([a],[c])=>a.localeCompare(c)).map(([id,count])=>({id,count,classification:'researched'})),
   liveSearch:false,autoPromotion:false},[note('research-candidates-never-prompt-or-validation-evidence')]);
 }),
 spec('storyboard',['cinematography'],b=>{
  const checked=b.board.filter(s=>s.reviewedMemory?.persistentMemory==='checked'), out=[], contradicted=[];
  for(const s of b.board){
   const rows=new Map();
   for(const row of limited(s.reviewedMemory?.reviewedTechniques,32)){
    if(!keys.has(row?.id)||!rcodes.includes(row.status))continue;
    if(!rows.has(row.id))rows.set(row.id,new Set());
    rows.get(row.id).add(row.status);
   }
   const unresolved=new Set();
   const overlay=b.overlays.get(s.id);
   for(const r of limited(overlay?.records,128)){
    if(!keys.has(r?.id))continue;
    const states={validated:['proven'],failed:['failed'],deprecated:['deprecated'],experimental:['promising'],contradicted:['proven','failed']};
    if(Object.hasOwn(states,r.state)){
     if(!rows.has(r.id))rows.set(r.id,new Set());
     for(const state of states[r.state])rows.get(r.id).add(state);
    }
   }
   for(const id of limited(overlay?.contradictions,128))if(keys.has(id))unresolved.add(id);
   const candidates=new Map();
   for(const row of limited(s.reviewedMemory?.education,32)){
    if(keys.has(row?.id)&&['craft','proven'].includes(row.status))candidates.set(row.id,row.status);
   }
   const ids=new Set([...rows.keys(),...candidates.keys(),...unresolved]);
   const cards=[];
   for(const id of [...ids].sort()){
    const state=rows.get(id)??new Set(), neg=state.has('failed')||state.has('deprecated')||unresolved.has(id);
    const conflicting=unresolved.has(id)||neg&&(state.has('proven')||candidates.has(id));
    if(conflicting)contradicted.push(note('scoped-memory-contradiction-hold',s.id));
    const classification=neg?'avoid':state.has('proven')?'production-reviewed':state.has('promising')?'experimental'
     :candidates.get(id)==='craft'?'compiled-craft':null;
    if(classification)cards.push({id,classification,conflicting});
   }
   out.push({shotId:s.id,cards:cards.slice(0,24)});
  }
  return result(!b.board.length?'unavailable':contradicted.length||!checked.length?'review':'ready',
   {persistentMemoryCheckedShotCount:checked.length,scopedShots:out,
    boards:b.board.map(s=>({shotId:s.id,approvedReferenceCount:counters(s.referenceIds,6),approvedOpeningFrameSupplied:typeof s.approvedOpeningFrameId==='string',
     closedShotPlanned:s.closingFrameStatus==='planned-not-pixel-verified',openingMarks:counters(s.opening?.actors,32),closingMarks:counters(s.closing?.actors,32),
     protected:s.protectedFromSuggestedChange===true})),rasterStoryboardsGenerated:false},
   [...contradicted,...(!checked.length?[note('exact-review-memory-unavailable')]:[])]);
 }),
 spec('character',['cinematography','storyboard'],b=>{
  const shots=limited(b.bible.shots).filter(s=>shotId(s?.id)).map(s=>({shotId:s.id,
   castCount:counters(s.cast,16),referenceCoveredCount:count(limited(s.cast,16),x=>counters(x?.identityReferenceIds,6)>0)}));
  return result(shots.length?'review':'unavailable',{canonCount:counters(b.bible.characters,32),shots,measuredIdentity:false,
   missingReferenceRequestCount:counters(b.bible.assetPreparation,256)},subset(b,/CHARACTER|IDENTITY|EXPRESSION|CAST/));
 }),
 spec('wardrobe',['character'],b=>{
  const shots=limited(b.bible.shots).filter(s=>shotId(s?.id)).map(s=>({shotId:s.id,changes:count(limited(s.cast,16),x=>x?.wardrobeContinuity==='authorized-change'),
   unapprovedChanges:count(limited(s.cast,16),x=>x?.wardrobeContinuity==='unexpected-change'),
   referenceCoveredCount:count(limited(s.cast,16),x=>counters(x?.wardrobeReferenceIds,6)>0)}));
  return result(shots.length?'review':'unavailable',{lookCount:counters(b.bible.wardrobe,72),shots,measuredFabric:false},subset(b,/WARDROBE|fabric/));
 }),
 spec('set',['cinematography','storyboard'],b=>{
  const u=b.board.map(s=>({shotId:s.id,openingLightEstablished:typeof s?.opening?.lightKey==='string'&&s.opening.lightKey.length>0,
   closingLightEstablished:typeof s?.closing?.lightKey==='string'&&s.closing.lightKey.length>0,
   floorPlanPresent:Array.isArray(s.roomBounds)&&s.roomBounds.length===4&&s.roomBounds.every(Number.isFinite)}));
  return result(u.length?'review':'unavailable',{shots:u,source:'operator-layout-only'},subset(b,/light|layout|room/));
 }),
 spec('spatial',['set','character'],b=>result(b.board.length?'review':'unavailable',
  {assessedShots:b.board.map(s=>({shotId:s.id,openingMarks:count(limited(s?.opening?.actors,32),a=>Array.isArray(a?.position)),
   closingMarks:count(limited(s?.closing?.actors,32),a=>Array.isArray(a?.position)),status:word(s.status,['blocking-checked','review','blocked','unverified'])})),
   perceptualValidation:false},subset(b,/portal|collision|reset|path|axis|direction|blocking-actor/))),
 spec('performance',['character','music'],b=>{
  const rows=b.scenes.map(s=>({shotId:s.id,visibleSinging:s.singing===true,vocal:word(s.vocalActivity,activity),
   isolatedMode:s.lipSync==='isolated-vocal',approvedWindowCount:counters(s.approvedVocalWindows,30)}));
  return result(rows.length?'review':'unavailable',{shots:rows,measuredLipSync:false},
   rows.filter(s=>s.visibleSinging&&!s.isolatedMode).map(s=>note('performance-no-isolated-mode',s.shotId)));
 }),
 spec('extras',['spatial','character'],b=>{
  const qs=b.board.map(s=>{
   const matching=b.policy.find(x=>x.id===s.id);
   return {shotId:s.id,approvedRoleCount:counters(matching?.policy?.extrasIds,12),guidanceCount:counters(s?.backgroundGuidance,32)};
  });
  return result(qs.length?'review':'unavailable',{shots:qs,perceptualValidation:false},subset(b,/background|collision|duplicate-actor/));
 }),
 spec('models',['storyboard','music'],b=>{
  const rows=b.board.map(s=>{
   const plan=b.scenes.find(x=>x.id===s.id);
   return {shotId:s.id,selectedEngine:word(plan?.generator,models),alternatives:limited(s.visualRouting,3)
    .filter(o=>models.includes(o?.engine)&&rate(o.estimatedUSD))
    .map(o=>({engine:o.engine,estimateUSD:round(o.estimatedUSD),matchedCases:Number.isSafeInteger(o.matchedCases)&&o.matchedCases>=3&&o.matchedCases<=256?o.matchedCases:0}))};
  });
  return result(rows.length?'review':'unavailable',{shots:rows,renderTested:false},rows.filter(r=>!r.selectedEngine).map(r=>note('model-route-unavailable',r.shotId)));
 }),
 spec('prompts',['models','wardrobe','cinematography'],b=>{
  const brief=b.packet?.creativeBrief, approved=typeof brief==='string'&&brief.length>0;
  const rows=b.scenes.map(s=>({shotId:s.id,engine:word(s.generator,models),guard:approved&&typeof s.enginePrompt==='string'&&s.enginePrompt.length<=5000&&s.enginePrompt.startsWith(brief+'\n\n')}));
  return result(rows.length?'review':'unavailable',{shots:rows,promptBodiesExported:false},
   rows.filter(r=>!r.guard).map(r=>note('prompt-brief-or-prompt-bounds-review',r.shotId)));
 }),
 spec('editing',['music','spatial'],b=>result(b.board.length?'review':'unavailable',
  {shots:b.board.map(s=>({shotId:s.id,startMs:ts(s.startMs)?s.startMs:null,endMs:ts(s.endMs)?s.endMs:null,section:word(s.section,labels),
    energy:word(s.energy,moods),boundary:word(s.boundary,cues),cueDistanceMs:ts(s.musicCueDistanceMs)?s.musicCueDistanceMs:null,
    transition:word(s.transition?.transition,cuts),atMs:ts(s.transition?.atMs)?s.transition.atMs:null,
    transitionMs:ts(s.transition?.durationMs)&&s.transition.durationMs<=2000?s.transition.durationMs:null,
    carryFrom:shotId(s.dependsOnShotId)&&b.board.some(x=>x.id===s.dependsOnShotId)?s.dependsOnShotId:null,
    protected:s.protectedFromSuggestedChange===true})),
   compiledShotCount:counters(b.timeline?.shots,72),approvedInsertCount:counters(b.timeline?.inserts,96),assembledVideo:false,lockedChangesMade:false},
   subset(b,/music-cue|duration-mismatch|reset|axis|direction/))),
 spec('lipsync',['performance','cinematography'],b=>{
  const singing=b.scenes.filter(s=>s.singing===true);
  const shots=singing.map(s=>{
   const board=b.board.find(q=>q.id===s.id);
   const trustedWindow=limited(s.approvedVocalWindows,30).some(w=>ts(w?.startMs)&&ts(w?.endMs)&&w.startMs<=s.startMs&&w.endMs>=s.endMs);
   return {shotId:s.id,alignedWindowAvailable:trustedWindow,isolatedArtistRoute:s.lipSync==='isolated-vocal'&&s.generator==='ltx',
    planningFrameCoverage:['MS','MCU','CU'].includes(board?.camera?.size),openingCount:counters(board?.opening?.actors,32)};
  });
  return result(shots.length?'review':'unavailable',{shots,measuredSync:false,performanceRenderingAuthorized:false},
   [...subset(b,/lip-sync/),...shots.flatMap(s=>[
    ...(!s.alignedWindowAvailable||!s.isolatedArtistRoute?[note('lip-sync-isolated-aligned-route-missing',s.shotId)]:[]),
    ...(!s.planningFrameCoverage||s.openingCount>1?[note('lip-sync-mouth-framing-or-cast-needs-review',s.shotId)]:[])
   ])]);
 }),
 spec('cost',['models'],b=>{
  const chosen=b.board.map(s=>s.visualRouting?.[0]?.estimatedUSD);
  const reliable=chosen.length>0&&chosen.every(rate);
  const known=rate(b.renderEstimateUSD)&&reliable;
  const computed=reliable?round(chosen.reduce((n,m)=>n+m,0)):null;
  const discrepancy=known&&Math.abs(computed-b.renderEstimateUSD)>1e-5;
  return result(known?'review':'unavailable',{estimatedUSD:known?round(b.renderEstimateUSD):null,sumOfRouteEstimatesUSD:computed,
   estimatesAgree:known&&!discrepancy,actualBilledUSD:null,chargeAuthority:false},[...subset(b,/estimate/),
    ...(discrepancy?[note('provider-estimate-reconciliation-needed')]:[]),note('cost-estimate-not-invoice-or-cap')]);
 }),
 spec('quality',['prompts','editing','cost'],b=>{
  const known=typeof b.visual?.review?.status==='string', state=word(b.visual?.review?.status,['blocked','owner-review-required','waiting-for-approved-vocal-window']);
  return result(known?'review':'unavailable',{visualPreflight:state,structuralBlockers:count(b.impacts,q=>q.severity==='block'),
   reviewFlags:count(b.impacts,q=>q.severity==='review'),constitutionState:b.evaluation,
   additionalPolicyBlockers:count(b.policyEvaluation,q=>q?.source==='constitution'&&q.severity==='block'),
   visualPerformanceQualified:false,approvalRequired:true,generationAllowed:false},
   b.impacts.map(q=>note(q.code,q.shotId)));
 }),
].map(s=>[s.id,s])));

export function selectSpecialists(ctx={}){
 const b=trusted(ctx), active=new Set(['cinematography']);
 if(b.score.durationMs)active.add('music');
 if(b.board.length){
  for(const k of ['character','wardrobe','set','spatial','models','prompts','editing','cost','storyboard'])active.add(k);
 }
 if(b.board.some(s=>s.reviewedMemory?.research?.length)||[...b.overlays.values()].some(o=>limited(o?.records,32).some(r=>r?.state==='research'))||ctx.includeResearchReview===true)active.add('research');
 if(b.scenes.some(s=>s.singing===true)){active.add('performance');active.add('lipsync');}
 else if(b.score.artistVocalIntervals?.length)active.add('performance');
 if(b.policy.some(x=>x.policy?.extrasIds?.length))active.add('extras');
 const out=[],doing=new Set();
 function visit(id){
  if(doing.has(id))return;
  doing.add(id);
  for(const d of specialists[id].dependsOn)visit(d);
  out.push(id);
 }
 for(const k of active)visit(k);
 if(b.board.length)visit('quality');
 return out;
}
export function runSpecialist(id,ctx={}){
 if(!Object.hasOwn(specialists,id))throw Error('Unrecognized preview specialist');
 const r=specialists[id].run(trusted(ctx));
 return {id,authority:'preview-only',...r};
}
