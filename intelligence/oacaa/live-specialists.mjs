// Bounded, provider-neutral specialist reasoning. Only normalized local features
// leave this module. Model replies are selectable review advice, never evidence,
// approval, executable tools, timeline changes, or render instructions.
import {isDeepStrictEqual as equal} from 'node:util';
import {isObject, sha256, supportedKeys} from './canonical.mjs';
import {specialists} from './specialists.mjs';
import {evaluateConstitution} from './constitution.mjs';

const MAX_SHOTS=72, MAX_ITEMS=24, MAX_ACTIONS=4;
const own=(x,k)=>Object.hasOwn(x,k);
const list=(x,n=MAX_SHOTS)=>Array.isArray(x)?x.slice(0,n):[];
const sid=x=>typeof x==='string'&&/^scene-(?:[1-9]|[1-6]\d|7[0-2])$/.test(x);
const aid=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(x);
const num=(x,max=360000)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:null;
const positive=(x,max)=>num(x,max)>0;
const choice=(x,set)=>set.includes(x)?x:null;
const keys=(x,k)=>supportedKeys(x,k)&&Object.keys(x).length===k.length;
const engines=['minimax','kling','ltx'];
const spec={
 music:['inspect-music-boundary','review-vocal-music-cue','request-reviewed-cue-sheet'],
 cinematography:['review-camera-intent','inspect-screen-direction','inspect-framing-against-reference'],
 research:['request-source-rights-review','request-technique-validation','defer-unverified-research'],
 storyboard:['review-frame-coverage','review-board-contradiction','request-opening-closing-reference'],
 character:['request-identity-reference-review','request-missing-angle-reference','review-expression-reference'],
 wardrobe:['review-look-continuity','verify-intentional-look-change','request-fabric-reference'],
 set:['review-light-direction','review-layout-evidence','review-set-reference'],
 spatial:['inspect-continuation-path','inspect-actor-clearance','inspect-screen-direction'],
 performance:['review-performance-blocking','review-vocal-music-cue','review-expression-reference'],
 extras:['inspect-independent-background-purposes','inspect-actor-clearance','review-background-timing'],
 models:['review-route-evidence','inspect-model-format-fit','review-route-estimate'],
 prompts:['review-prompt-brief-alignment','inspect-engine-instruction-fit','request-owner-semantic-review'],
 editing:['inspect-music-boundary','review-picture-only-transition','review-existing-picture-handle'],
 lipsync:['request-artist-mouth-review','review-isolated-vocal-window','request-aligned-reference-review'],
 cost:['review-route-estimate','request-current-provider-quote','reconcile-cost-estimates'],
 quality:['request-owner-semantic-review','inspect-measured-timing','request-sampled-footage-review','review-scoped-blocker'],
};
const actions=Object.freeze(Object.fromEntries(Object.entries(spec).map(([k,v])=>[k,Object.freeze(v)])));
const stages=['blocked','owner-review-required','held-for-required-evidence','insufficient-evidence','blocked-timeline-contract'];
const signals=Object.freeze({
 music:/vocal|section|music|cue|tempo|beat/i, cinematography:/camera|axis|fram|direction|intent/i, research:/research|source|rights|contradict/i,
 storyboard:/board|reference|frame|memory/i, character:/identity|character|expression|cast/i, wardrobe:/wardrobe|look|fabric/i,
 set:/light|layout|room|environment/i, spatial:/blocking|path|position|collision|portal|clearance|direction|axis|reset|action/i,
 performance:/performance|vocal|expression/i, extras:/background|extras|collision|actor/i, models:/engine|generator|route|format/i,
 prompts:/prompt|semantic|brief/i, editing:/edit|timing|cut|transition|duration/i, lipsync:/lip.sync|vocal|mouth|singing/i,
 cost:/cost|budget|estimate|quote/i, quality:/./,
});
const caps=new Set(['suggest-manual-review','inspect-existing-source','check-verified-reference','request-missing-evidence','route-to-owner']);
const remedy=(shotId,kind,reason)=>({shotId,kind,reason,effect:'advisory-only',mayRerender:false});
const boundReasons=new Set([
 'render-span-mismatch','unexpected-media-shape','local-video-observation-invalid','render-evidence-unbound','render-manifest-mismatch',
 'render-identity-wardrobe-motion-unverified','lip-sync-unverified','sparse-picture-observation','discard-generator-audio-on-assembly',
 'structural-approval-changed','local-sampling-did-not-qualify-film','inspect-exposure-without-changing-grade',
]);
const durationCredit=new Set(['stream-reported','container-reported']);

/**
 * An exact media binding belongs to the local operator. A matching ID alone,
 * provider status, or a bare URL never qualifies a clip. A local decode
 * verifies structural evidence only; this does not claim biometric identity,
 * wardrobe colors, visible movement, fidelity to the brief, or lip timing.
 */
export function evaluateObservedFootage({executive,mediaEvidence,observedShots,previousExecutive,constitutionOptions={}}={}){
 const issues=[], remedies=[], issueKeys=new Set(), coverage={contractShots:0,boundVideoShots:0,structurallyCheckedShots:0,
  decodedSampledShots:0,unboundAssets:0,identityMeasured:false,wardrobeMeasured:false,humanMotionMeasured:false,
  approvedLipSyncMeasured:false,achievedIntentMeasured:false,independentFilmApproval:false};
 const add=(code,shotId=null,severity='review',reason=null,kind='suggest-manual-review')=>{
  const k=JSON.stringify([code,shotId,severity]);if(issueKeys.has(k))return;
  issueKeys.add(k);issues.push({code,shotId,severity});
  if(boundReasons.has(reason)&&caps.has(kind))remedies.push(remedy(shotId,kind,reason));
 };
 const finish=(structuralStatus)=>{
  const held=issues.some(x=>x.severity==='block');
  return {version:1,status:held?'blocked':coverage.boundVideoShots===0?'held-for-footage-evidence':'owner-review-required',
   structuralStatus,issues,remedies:remedies.slice(0,MAX_SHOTS*2),coverage,approvalRequired:true,
   timelineFingerprint:sha256(executive?.contract?.contractFingerprint)?executive.contract.contractFingerprint:null,
   observedFootageVerified:false,dispatchAllowed:false,allowsRerender:false};
 };
 const plan=executive?.preview, contract=executive?.contract;
 if(executive?.stagingOnly!==true||executive?.dispatchAllowed!==false||executive?.providerNetworkCalls!==0||
    !plan||contract?.kind!=='oacaa-variable-timeline'||contract?.sendAllowed!==false||
    !Array.isArray(contract.shots)||contract.shots.length>MAX_SHOTS||!contract.shots.length){
  add('trusted-staging-plan-missing',null,'block','structural-approval-changed','route-to-owner');
  return finish('unavailable');
 }
 function baselineLocks(){
  const old=previousExecutive?.contract, prev=previousExecutive?.preview;
  if(!old||!prev||previousExecutive?.dispatchAllowed!==false||old.sendAllowed!==false)return false;
  if(!equal(old.soundtrack,contract.soundtrack)||prev.plan?.creativeBrief!==plan.plan?.creativeBrief||
     prev.planningInput?.music?.privateMediaDigest!==plan.planningInput?.music?.privateMediaDigest||
     !equal(prev.planningInput?.references,plan.planningInput?.references)||!equal(old.inserts,contract.inserts)||
     old.format!==contract.format||old.shots?.length!==contract.shots.length)return false;
  for(const [index,s] of contract.shots.entries()){
   const past=old.shots[index], a=prev.plan?.scenes?.[index], b=plan.plan?.scenes?.[index];
   const keys=['id','startMs','endMs','engine','sourceMs','trimInMs','trimOutMs','firstFrameReferenceId',
    'referenceIds','continuityFromShotId','lipSync','editorial','generatorPrompt','boardInputRevision','renderKey'];
   if(!past||keys.some(k=>!equal(past[k],s[k]))||
      ['id','environment','wardrobe','camera','singing','action','expression','extras','entrance','exit','approvedVocalWindows']
       .some(k=>!equal(a?.[k],b?.[k])))return false;
  }
  return true;
 }
 let reviewed;
 try{reviewed=evaluateConstitution(plan,contract,constitutionOptions);}
 catch{add('independent-review-unavailable',null,'block','structural-approval-changed','route-to-owner');return finish('unavailable');}
 if(previousExecutive!==undefined&&!baselineLocks())add('prior-approved-plan-changed',null,'block','structural-approval-changed','route-to-owner');
 for(const row of list(reviewed.issues,MAX_SHOTS*30))if(row?.severity==='block')
  add('constitution-'+row.code,sid(row.shotId)?row.shotId:null,'block','structural-approval-changed','route-to-owner');
 const shots=new Map(contract.shots.filter(s=>sid(s?.id)).map(s=>[s.id,s]));
 coverage.contractShots=shots.size;
 if(!mediaEvidence){
  add('local-footage-evidence-unavailable',null,'review','render-evidence-unbound','request-missing-evidence');
  return finish(reviewed.status);
 }
 if(mediaEvidence.kind!=='oacaa-local-media-evidence'||mediaEvidence.version!==1||mediaEvidence.externalCalls!==0||
    !Array.isArray(mediaEvidence.assets)||mediaEvidence.assets.length>128){
  add('local-footage-evidence-format-invalid',null,'block','local-sampling-did-not-qualify-film','route-to-owner');
  return finish(reviewed.status);
 }
 const found=new Map();
 for(const a of mediaEvidence.assets){
  if(!aid(a?.id)||found.has(a.id)||!sha256(a.sha256)||!['video','audio','reference'].includes(a.kind)){
   add('duplicate-or-invalid-local-asset',null,'block','render-manifest-mismatch','route-to-owner');continue;
  }
  found.set(a.id,a);
 }
 const used=new Set(),usedFilms=new Set(),seenShots=new Set();
 if(observedShots!==undefined&&(!Array.isArray(observedShots)||observedShots.length>MAX_SHOTS))
  add('footage-bindings-invalid',null,'block','render-manifest-mismatch','route-to-owner');
 for(const link of list(observedShots)){
  const a=found.get(link?.assetId), s=shots.get(link?.shotId), id=s?.id??null;
  if(!keys(link,['assetId','shotId','expectedSha256'])||!a||!s||seenShots.has(id)||used.has(a.id)||
     usedFilms.has(a.sha256)||a.kind!=='video'||a.sha256!==link.expectedSha256){
   add('footage-binding-unproven',id,'block','render-manifest-mismatch','route-to-owner');continue;
  }
  seenShots.add(id);used.add(a.id);usedFilms.add(a.sha256);
  coverage.boundVideoShots++;
  const v=a.observed?.video;
  const priorBlockCount=issues.filter(q=>q.severity==='block').length;
  if(!positive(a.durationMs)||!durationCredit.has(a.durationEvidence)||!positive(a.observed?.bytes,Number.MAX_SAFE_INTEGER)||!isObject(v)||!positive(v.width,16384)||
      !positive(v.height,16384)||typeof v.fps!=='number'||!Number.isFinite(v.fps)||v.fps<1||v.fps>240||
      typeof v.codec!=='string'||!v.codec.length){
   add('bound-video-observations-invalid',id,'block','local-video-observation-invalid','inspect-existing-source');
  }else{
   const tolerance=Math.max(75,Math.ceil(2000/v.fps)), d=Math.abs(a.durationMs-s.sourceMs);
   if(d>tolerance)add('bound-video-source-duration-mismatch',id,'block','render-span-mismatch','inspect-existing-source');
   const wrongOrientation=contract.format==='vertical'?v.width>=v.height:v.width<=v.height;
   if(wrongOrientation)add('bound-video-frame-orientation-mismatch',id,'block','unexpected-media-shape','inspect-existing-source');
   if(typeof v.startMs==='number'&&Math.abs(v.startMs)>tolerance)
    add('bound-video-start-offset-needs-review',id,'review','render-span-mismatch','inspect-existing-source');
   const samples=list(a.observed.frames,12).filter(f=>num(f?.observedMs)!==null&&f.observedMs<=a.durationMs&&
    Number.isFinite(f.lumaMean)&&Number.isFinite(f.lumaStd));
   if(samples.length>0)coverage.decodedSampledShots++;
   if(samples.length<2||samples.at(-1).observedMs-samples[0].observedMs<0.4*a.durationMs)
    add('bound-video-sampling-sparse',id,'review','sparse-picture-observation','inspect-existing-source');
   if(samples.length>=2&&samples.every(f=>f.lumaMean<0.05||f.lumaMean>0.95))
    add('sampled-exposure-extreme-needs-context',id,'review','inspect-exposure-without-changing-grade','inspect-existing-source');
   if(a.observed.audio)add('generator-audio-cannot-replace-approved-score',id,'review','discard-generator-audio-on-assembly','inspect-existing-source');
  }
  if(issues.filter(q=>q.severity==='block').length===priorBlockCount)coverage.structurallyCheckedShots++;
  add('visual-continuity-unmeasured',id,'review','render-identity-wardrobe-motion-unverified','check-verified-reference');
  if(s.lipSync==='isolated-vocal')add('visible-artist-lip-sync-unmeasured',id,'review','lip-sync-unverified','check-verified-reference');
 }
 coverage.unboundAssets=[...found.keys()].filter(id=>!used.has(id)).length;
 for(const id of shots.keys())if(!seenShots.has(id)){add('no-shot-bound-video-evidence',id,'review','render-evidence-unbound','request-missing-evidence');}
 return finish(reviewed.status);
}

const cameraSizes=['EWS','WS','MWS','MS','MCU','CU','ECU'];
const cameraMoves=['static','push-in','pull-back','tracking','whip-pan','orbit','handheld','crane'];
const states=['ready','review','unavailable'];
function planProjection(id,s,board,policy){
 const extra=list(policy?.policy?.extrasIds,12).length;
 const context={
  music:{durationMs:s.endMs-s.startMs,energy:choice(s.energy,['low','medium','high','unknown']),visibleSinging:s.singing===true},
  cinematography:{size:choice(s.camera?.size,cameraSizes),movement:choice(s.camera?.movement,cameraMoves),lensMm:num(s.camera?.lens,300)},
  research:{availableCandidateCount:list(board?.reviewedMemory?.research,32).length},
  storyboard:{approvedRefs:list(board?.referenceIds,12).length,openingFramePresent:aid(board?.approvedOpeningFrameId),
   openingMarks:list(board?.opening?.actors,32).length,closingMarks:list(board?.closing?.actors,32).length},
  character:{approvedRefs:list(board?.referenceIds,12).length,onFloorCount:list(board?.opening?.actors,32).length},
  wardrobe:{wardrobeLocked:typeof policy?.policy?.state?.wardrobe==='string'},
  set:{floorPlanPresent:Array.isArray(board?.roomBounds),openingLightSpecified:typeof board?.opening?.lightKey==='string'},
  spatial:{continuesPriorShot:sid(board?.dependsOnShotId),openingMarks:list(board?.opening?.actors,32).length,closingMarks:list(board?.closing?.actors,32).length},
  performance:{visibleSinging:s.singing===true,energy:choice(s.energy,['low','medium','high','unknown'])},
  extras:{roleCount:extra,directionCount:list(board?.backgroundGuidance,32).length},
  models:{engine:choice(s.generator,engines),alternatives:list(board?.visualRouting,3).length},
  prompts:{engine:choice(s.generator,engines),ownsReference:list(board?.referenceIds,12).length>0},
  editing:{durationMs:s.endMs-s.startMs,transition:choice(s.edit?.transition,['cut','match-cut','fade','dissolve']),closestCueMs:num(board?.musicCueDistanceMs)},
  lipsync:{visibleSinging:s.singing===true,approvedWindowCount:list(s.approvedVocalWindows,32).length,
   cameraSize:choice(s.camera?.size,cameraSizes),isolatedVocalMode:s.lipSync==='isolated-vocal'},
  cost:{routeCandidateCount:list(board?.visualRouting,3).length},
  quality:{protected:board?.protectedFromSuggestedChange===true,boardStatus:choice(board?.status,['unverified','review','blocked','blocking-checked'])},
 };
 return context[id];
}

function knownContext(executive){
 const v=executive?.preview,c=executive?.contract;
 return executive?.stagingOnly===true&&executive?.dispatchAllowed===false&&executive?.providerNetworkCalls===0&&
  v?.previewOnly===true&&v?.dispatchAllowed===false&&c?.sendAllowed===false&&c?.kind==='oacaa-variable-timeline';
}
const leaf=(values)=>({type:'string',enum:values});
const responseFor=(request)=>{
 const {id,evidence}=request;
 const shots=[...new Set(evidence.map(e=>e.shotId??'production'))];
 return {type:'object',additionalProperties:false,required:['specialist','status','advice'],properties:{
  specialist:leaf([id]),status:leaf(request.requiresAbstention?['abstain']:['advisory','abstain']),advice:{type:'array',maxItems:request.requiresAbstention?0:MAX_ACTIONS,
   items:{type:'object',additionalProperties:false,required:['shotId','action','evidenceIds','priority'],properties:{
    shotId:leaf(shots),action:leaf(actions[id]),evidenceIds:{type:'array',minItems:1,maxItems:3,items:leaf(evidence.map(e=>e.id))},
    priority:leaf(['first','later']),
   }}}}};
};
const system='Choose review advice only from your allowed actions. Each item must cite supplied observation IDs from that exact shot or production scope. Never invent a measured finding, facts, approval, new action, command, tool call or permission. If there is no applicable advice, abstain with an empty list. Return only matching structured JSON.';
export function buildSpecialistRequests({executive,mediaEvidence,research,observedShots,includeAll=false}={}){
 if(!knownContext(executive))return [];
 const v=executive.preview, all=Object.keys(specialists).filter(id=>own(actions,id));
 const selected=new Set(list(executive.delegation?.selected,all.length).filter(x=>all.includes(x)));
 const reviewed=evaluateObservedFootage({executive,mediaEvidence,observedShots});
 const sceneMap=new Map(list(v.visual?.board).filter(b=>sid(b?.id)).map(b=>[b.id,b]));
 const policyMap=new Map(list(v.planningInput?.scenes).filter(b=>sid(b?.id)).map(b=>[b.id,b]));
 const stagesIssues=list(executive.review?.issues,2048).filter(i=>typeof i?.code==='string'&&i.code.length<=120);
 if(reviewed.coverage.boundVideoShots>0)selected.add('quality');
 if(num(research?.eligibleCount,128)>0)selected.add('research');
 return all.filter(id=>includeAll===true||selected.has(id)).map(id=>{
  const local=executive.delegation?.results?.[id];
  const highlights=list(v.plan?.scenes).filter(s=>sid(s?.id)&&num(s.startMs)!==null&&num(s.endMs)!==null&&s.endMs>s.startMs)
   .filter(s=>id!=='lipsync'||s.singing===true)
   .filter(s=>id!=='performance'||s.singing===true||v.planningInput?.music?.artistVocalIntervals?.length)
   .filter(s=>id!=='extras'||list(policyMap.get(s.id)?.policy?.extrasIds,12).length>0)
   .map(s=>{
    const issues=stagesIssues.filter(i=>i.shotId===s.id&&signals[id].test(i.code));
    const foot=reviewed.issues.filter(i=>i.shotId===s.id&&signals[id].test(i.code));
    return {shotId:s.id,kind:'scoped-plan-record',facts:{...planProjection(id,s,sceneMap.get(s.id),policyMap.get(s.id)),
     issueCount:Math.min(issues.length,99),hardIssueCount:Math.min(issues.filter(i=>i.severity==='block').length,99),
     localFootageDiagnosticCount:Math.min(foot.length,99)}};
   });
  highlights.sort((a,b)=>b.facts.hardIssueCount-a.facts.hardIssueCount||b.facts.issueCount-a.facts.issueCount||
   b.facts.localFootageDiagnosticCount-a.facts.localFootageDiagnosticCount);
  const evidence=[{shotId:null,kind:'production-review-state',facts:{
   specialistState:choice(local?.status,states)??'unavailable',
   constitutionStatus:choice(executive.review?.status,stages)??'insufficient-evidence',
   availableSceneCount:sceneMap.size,
   ...(id==='quality'?{boundVideoShotCount:reviewed.coverage.boundVideoShots,measuredNarrativeQuality:false,measuredArtistIdentity:false,measuredAudioSync:false}:{}),
   ...(id==='research'?{eligibleSourceCount:num(research?.eligibleCount,128)??0,productionValidatedCount:0}:{}),
  }},...highlights.slice(0,MAX_ITEMS-1)].map((x,i)=>({id:'observation-'+i,...x}));
  const requireAbstention=['lipsync','performance','extras'].includes(id)&&highlights.length===0;
  const request={id,authority:'advisory-only',scope:'music-video-and-film-preproduction',evidence,actions:[...actions[id]],system,requiresAbstention:requireAbstention};
  return {...request,schema:responseFor(request)};
 });
}

export function validateSpecialistAdvice(request,value){
 const id=request?.id;
 if(!own(actions,id)||request?.authority!=='advisory-only'||!Array.isArray(request.evidence)||!request.evidence.length||request.evidence.length>MAX_ITEMS||
    !keys(value,['specialist','status','advice'])||value.specialist!==id||!['advisory','abstain'].includes(value.status)||!Array.isArray(value.advice)||
    (request.requiresAbstention===true&&value.status!=='abstain')||value.advice.length>MAX_ACTIONS||((value.status==='abstain')!==!value.advice.length))
  throw Error('Invalid scoped specialist advice');
 const obs=new Map(request.evidence.map(e=>[e.id,e]));
 if(obs.size!==request.evidence.length)throw Error('Ambiguous specialist evidence scope');
 const duplicates=new Set();
 const advice=value.advice.map(a=>{
  if(!keys(a,['shotId','action','evidenceIds','priority'])||!(a.shotId==='production'||sid(a.shotId))||
     !actions[id].includes(a.action)||!['first','later'].includes(a.priority)||!Array.isArray(a.evidenceIds)||!a.evidenceIds.length||a.evidenceIds.length>3||
     new Set(a.evidenceIds).size!==a.evidenceIds.length||
     a.evidenceIds.some(ref=>!obs.has(ref)||(obs.get(ref).shotId??'production')!==a.shotId))
   throw Error('Specialist action or evidence escaped its scope');
  const k=JSON.stringify([a.shotId,a.action]);
  if(duplicates.has(k))throw Error('Duplicate specialist advice');
  duplicates.add(k);
  return {shotId:a.shotId==='production'?null:a.shotId,action:a.action,evidenceIds:[...a.evidenceIds],priority:a.priority};
 });
 return {id,status:value.status,advice,authority:'advisory-only',approvalRequired:true,dispatchAllowed:false,
  writesEvidence:false,authorizedChanges:[],tools:[]};
}

// These operation names designate human review tasks, not renderer operations.
const editNotes=Object.freeze({
 'inspect-music-boundary':'Compare the current cut to the original soundtrack cue. Record the discrepancy; keep the approved cut and score clock unchanged.',
 'review-vocal-music-cue':'Compare the approved performance window to the source vocal cue without quantizing or nudging it.',
 'request-reviewed-cue-sheet':'Ask for a reviewed cue sheet before proposing any differently timed cut.',
 'review-camera-intent':'Compare framing with the approved creative direction; retain the locked coverage.',
 'inspect-screen-direction':'Compare existing opening and closing marks along the approved screen axis; do not reverse or invent a transition.',
 'inspect-framing-against-reference':'Compare the assigned reference and current framing. Note the mismatch without cropping or replacing the shot.',
 'request-source-rights-review':'Verify that the research source is authorized before using or sharing it.',
 'request-technique-validation':'Record the technique as experimental until independently reviewed against the applicable model revision.',
 'defer-unverified-research':'Hold the unverified source outside the approved production decisions.',
 'review-frame-coverage':'Inspect existing opening and closing coverage against the approved story and reference slate.',
 'review-board-contradiction':'Ask the owner to resolve the inconsistent board notes without changing the approved shot.',
 'request-opening-closing-reference':'Request approved opening or closing coverage; do not synthesize a missing reference.',
 'request-identity-reference-review':'Compare the assigned identity reference with the currently available shot; no biometric or continuity pass is implied.',
 'request-missing-angle-reference':'Request an approved same-person reference for the missing angle instead of guessing appearance.',
 'review-expression-reference':'Review the approved expression and existing coverage without inventing a performance beat.',
 'review-look-continuity':'Compare the current look to the approved wardrobe and preceding shot. Preserve intentional changes.',
 'verify-intentional-look-change':'Ask the owner to confirm whether the visible wardrobe difference was intentional.',
 'request-fabric-reference':'Request the applicable approved fabric or outfit reference; do not substitute styling.',
 'review-light-direction':'Compare existing lighting to the approved key side and reference. Do not recolor automatically.',
 'review-layout-evidence':'Verify the existing layout and floor marks before any spatial correction.',
 'review-set-reference':'Compare the approved set reference to the existing background. Do not replace a location.',
 'inspect-continuation-path':'Compare the outgoing and incoming floor marks and action phase. Keep current shot timing.',
 'inspect-actor-clearance':'Check the already approved paths and spacing; do not change the cast or blocking without review.',
 'review-performance-blocking':'Compare the current performance pose and floor marks with the approved shot.',
 'inspect-independent-background-purposes':'Review each approved background role for a distinct purpose, cadence and eyeline.',
 'review-background-timing':'Review existing background timing against the approved lead performance; do not add people or change the music timing.',
 'review-route-evidence':'Check scoped review evidence for the approved route. Owner approval is required for any route change.',
 'inspect-model-format-fit':'Check the current generator against the approved reference and format constraints without changing routes.',
 'review-route-estimate':'Compare the current estimate to the existing capped approval. No quote or spending is authorized.',
 'review-prompt-brief-alignment':'Compare the exact artist brief to the existing prompt. Do not revise the approved brief or model prompt.',
 'inspect-engine-instruction-fit':'Inspect existing engine instruction compatibility; require a separate approved revision before changing instructions.',
 'request-owner-semantic-review':'Ask the owner to confirm the creative interpretation. Metadata does not prove intent or quality.',
 'review-picture-only-transition':'Review only existing, approved picture handles. Do not move cut points or change the soundtrack.',
 'review-existing-picture-handle':'Check the existing approved source handle before suggesting an edit. Do not regenerate or retime footage.',
 'request-artist-mouth-review':'Request owner review of the approved artist’s visible mouth against the isolated vocal.',
 'review-isolated-vocal-window':'Confirm the current isolated-vocal window remains aligned. Do not nudge, replace or extend it.',
 'request-aligned-reference-review':'Review the aligned video and vocal reference without assuming synchronization was measured.',
 'request-current-provider-quote':'Ask the owner to verify the approved provider price and cap before committing resources.',
 'reconcile-cost-estimates':'Reconcile the current estimates offline; do not change the budget or select a replacement provider.',
 'inspect-measured-timing':'Review local timing measurements if present; otherwise obtain the exact bound clip first.',
 'request-sampled-footage-review':'Review the exact bound clip and approved references. Sparse samples do not qualify a full film.',
 'review-scoped-blocker':'Address the stated structural blocker in a separately approved revision before release.',
 'review-bound-source-duration':'Inspect the bound source file against the approved source duration; do not stretch, trim, replace or render.',
 'review-bound-frame-orientation':'Inspect the bound source orientation against the locked format; do not crop, rotate or replace automatically.',
 'inspect-bound-exposure-samples':'Review the flagged sample frames in context. Keep the approved grade; the samples do not prove an exposure defect.',
 'remove-generator-audio-in-review-preview':'For a separately approved local picture-only preview, exclude generator audio and retain the exact approved soundtrack. Do not remove any portion of the approved soundtrack.',
 'request-exact-bound-clip':'Request the exact current clip and approved digest. Do not substitute an unbound result.',
});
const diagnosticActions=Object.freeze({
 'bound-video-source-duration-mismatch':['review-bound-source-duration','local-measurement','source-timing-incompatible'],
 'bound-video-frame-orientation-mismatch':['review-bound-frame-orientation','local-measurement','source-orientation-incompatible'],
 'bound-video-start-offset-needs-review':['review-bound-source-duration','local-measurement',null],
 'sampled-exposure-extreme-needs-context':['inspect-bound-exposure-samples','local-sample-proxy',null],
 'generator-audio-cannot-replace-approved-score':['remove-generator-audio-in-review-preview','local-measurement',null],
 'no-shot-bound-video-evidence':['request-exact-bound-clip','missing-evidence',null],
 'footage-binding-unproven':['request-exact-bound-clip','missing-evidence','binding-unproven'],
 'bound-video-observations-invalid':['request-exact-bound-clip','missing-evidence','local-observation-unusable'],
 'visible-artist-lip-sync-unmeasured':['request-artist-mouth-review','missing-evidence',null],
});
const pictureChangeReviews=new Set(['review-picture-only-transition','review-existing-picture-handle']);
const heldProviderStatuses=new Set(['provider-outcome-held','missing-usage-held','estimate-exceeded-held']);
const sourceRank={ 'local-measurement':0,'local-sample-proxy':1,'structural-plan':2,'missing-evidence':3,'model-advice':4 };
const shotSort=(a,b)=>a===b?0:a===null?-1:b===null?1:Number(a.slice(6))-Number(b.slice(6));
const obsId=x=>typeof x==='string'&&/^observation-(?:\d|1\d|2[0-3])$/.test(x);

/** Resolve accepted specialist reports into a deterministic owner-review queue. */
export function resolveSpecialistActions({executive,specialistReports,footageReview}={}){
 const holds=new Map(), merged=new Map();
 const base={version:1,approvalRequired:true,preservesApprovedPlan:true,dispatchAllowed:false,paidGenerationAllowed:false,
  rendersAuthorized:false,tools:[],authorizedChanges:[]};
 const hold=(shotId,code)=>holds.set(JSON.stringify([shotId,code]),{shotId,code,route:'owner-review',effect:'hold-proposed-change'});
 const done=(state)=>({...base,status:state,actions:[],holds:[...holds.values()],omittedActionCount:0});
 if(!knownContext(executive)||!sha256(executive?.contract?.contractFingerprint)){
  hold(null,'validated-local-plan-required');
  return done('held');
 }
 const plan=executive.preview, timeline=executive.contract;
 const sceneTable=new Map(list(plan?.plan?.scenes).filter(s=>sid(s?.id)).map(s=>[s.id,s]));
 const boardTable=new Map(list(plan?.visual?.board).filter(b=>sid(b?.id)).map(b=>[b.id,b]));
 const policyTable=new Map(list(plan?.planningInput?.scenes).filter(b=>sid(b?.id)).map(b=>[b.id,b?.policy]));
 const safeShot=s=>s===null||(sid(s)&&sceneTable.has(s));
 const add=(shotId,action,priority,source,specialist=null,evidenceCode=null)=>{
  if(!safeShot(shotId)||!own(editNotes,action))return;
  const k=JSON.stringify([shotId,action]);
  if(!merged.has(k))merged.set(k,{shotId,action,priority:'later',sources:new Set(),specialists:new Set(),diagnostics:new Set()});
  const row=merged.get(k);
  if(priority==='first')row.priority='first';
  row.sources.add(source);
  if(specialist)row.specialists.add(specialist);
  if(evidenceCode)row.diagnostics.add(evidenceCode);
 };
 try{
  const gate=evaluateConstitution(plan,timeline);
  for(const q of gate.issues.filter(x=>x.severity==='block')){
   const id=safeShot(q.shotId)?q.shotId:null;
   hold(id,'independent-plan-check-blocked');
   add(id,'review-scoped-blocker','first','structural-plan');
  }
 }catch{hold(null,'independent-plan-check-unavailable');return done('held');}
 if(footageReview!==undefined){
  if(!isObject(footageReview)||footageReview.version!==1||footageReview.timelineFingerprint!==timeline.contractFingerprint||
     footageReview.approvalRequired!==true||footageReview.observedFootageVerified!==false||footageReview.dispatchAllowed!==false||
     footageReview.allowsRerender!==false||!Array.isArray(footageReview.issues)||footageReview.issues.length>MAX_SHOTS*30)
   hold(null,'stale-or-invalid-footage-review');
  else{
   if(footageReview.status==='blocked')hold(null,'footage-review-has-blocker');
   for(const q of footageReview.issues){
    if(!safeShot(q?.shotId)||!own(diagnosticActions,q?.code)||!['block','review'].includes(q?.severity))continue;
    const [action,source,conflict]=diagnosticActions[q.code];
    if(conflict&&q.severity==='block')hold(q.shotId,conflict);
    add(q.shotId,action,q.severity==='block'?'first':'later',source,null,q.code);
   }
  }
 }
 if(specialistReports!==undefined&&(!Array.isArray(specialistReports)||specialistReports.length>Object.keys(actions).length)){
  hold(null,'specialist-reports-out-of-bounds');
  return done('held');
 }
 const counted=new Map();
 for(const envelope of list(specialistReports,Object.keys(actions).length)){
  if(own(actions,envelope?.id))counted.set(envelope.id,(counted.get(envelope.id)??0)+1);
 }
 for(const envelope of list(specialistReports,Object.keys(actions).length)){
  const id=envelope?.id;
  if(!own(actions,id)||counted.get(id)!==1){hold(null,'ambiguous-specialist-report');continue;}
  if(heldProviderStatuses.has(envelope.status)){hold(null,'provider-review-still-held');continue;}
  if(envelope.status==='rejected'){hold(null,'specialist-reply-invalid');continue;}
  if(!['accepted','advisory','abstain'].includes(envelope.status))continue;
  const result=envelope.status==='accepted'?envelope.advice:envelope;
  if(!keys(result,['id','status','advice','authority','approvalRequired','dispatchAllowed','writesEvidence','authorizedChanges','tools'])||
     result.id!==id||result.authority!=='advisory-only'||result.dispatchAllowed!==false||result.approvalRequired!==true||
     result.writesEvidence!==false||!Array.isArray(result.tools)||result.tools.length||!Array.isArray(result.authorizedChanges)||result.authorizedChanges.length||
     !Array.isArray(result.advice)||result.advice.length>MAX_ACTIONS||!['advisory','abstain'].includes(result.status)||
     (result.advice.length===0)!==(result.status==='abstain')){
   hold(null,'specialist-reply-outside-validated-scope');continue;
  }
  const seen=new Set();
  // Reject the entire role if an invalid entry was spliced into its reply.
  if(result.advice.some(a=>{
   const k=JSON.stringify([a?.shotId,a?.action]), duplicate=seen.has(k);seen.add(k);
   return duplicate||!keys(a,['shotId','action','priority','evidenceIds'])||!safeShot(a.shotId)||!actions[id].includes(a.action)||
    !['first','later'].includes(a.priority)||!Array.isArray(a.evidenceIds)||!a.evidenceIds.length||a.evidenceIds.length>3||
    !a.evidenceIds.every(obsId)||new Set(a.evidenceIds).size!==a.evidenceIds.length;
  })){hold(null,'specialist-advice-outside-validated-scope');continue;}
  for(const a of result.advice){
   const shot=sceneTable.get(a.shotId), board=boardTable.get(a.shotId), authority=policyTable.get(a.shotId);
   if((id==='lipsync'&&shot?.singing!==true)||(id==='extras'&&!list(authority?.extrasIds,12).length)||
      (id==='performance'&&!shot?.singing&&!plan.planningInput?.music?.artistVocalIntervals?.length)){
    hold(a.shotId,'specialist-advice-not-relevant-to-shot');continue;
   }
   if(pictureChangeReviews.has(a.action)){
    const adjacent=timeline.shots.findIndex(x=>x.id===a.shotId);
    const preceding=timeline.shots[adjacent-1];
    if(!shot||board?.protectedFromSuggestedChange||shot.singing===true||
       preceding?.lipSync==='isolated-vocal'||boardTable.get(preceding?.id)?.protectedFromSuggestedChange){
     hold(a.shotId,'editorial-suggestion-conflicts-with-approved-lock');continue;
    }
   }
   add(a.shotId,a.action,a.priority,'model-advice',id);
  }
 }
 const sorted=[...merged.values()].map(r=>({...r,sources:[...r.sources].sort((a,b)=>sourceRank[a]-sourceRank[b]),
  specialists:[...r.specialists].sort(),diagnostics:[...r.diagnostics].sort()}))
  .sort((a,b)=>sourceRank[a.sources[0]]-sourceRank[b.sources[0]]||
   Number(b.priority==='first')-Number(a.priority==='first')||shotSort(a.shotId,b.shotId)||a.action.localeCompare(b.action));
 const perShot=new Map(), limit=96;
 const retained=sorted.filter(a=>{
  const n=(perShot.get(a.shotId)??0)+1;perShot.set(a.shotId,n);return n<=5;
 }).slice(0,limit);
 return {...base,status:holds.size?'held':retained.length?'owner-review-queue-ready':'no-applicable-action',
  actions:retained.map(a=>({...a,instructions:editNotes[a.action],effect:'review-only',requiresOwnerApproval:true,
   mayRerender:false,mayChangeRoute:false})),
  holds:[...holds.values()].sort((a,b)=>shotSort(a.shotId,b.shotId)||a.code.localeCompare(b.code)),
  omittedActionCount:sorted.length-retained.length};
}
