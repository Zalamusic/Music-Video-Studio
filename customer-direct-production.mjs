import {createFilmMemory} from './intelligence/oacaa/film-memory.mjs';
import {scopedFilmCraft} from './intelligence/oacaa/film-ocme-context.mjs';
import {getVisualMemory} from './intelligence/visual-memory.mjs';
import {interpretIntent} from './intelligence/ocme-v2/director.mjs';
import {createOacaaExecutive} from './intelligence/oacaa/executive.mjs';
import {createVisualPreproduction} from './customer-visual-preproduction.mjs';
import {createAdvancedMusicPlanner} from './customer-advanced-music-direction.mjs';
import {guardDirectorCandidate} from './intelligence/obin-candidate-gate.mjs';
import {createFilmCoverage} from './intelligence/obin-film.mjs';
import {vocalWindow} from './customer-vocal-intelligence.mjs';
import {analyzeMusic} from './intelligence/music-intelligence.mjs';
import {collectGuidance,shotGuidance} from './intelligence/stage6-guidance.mjs';
import {createCinematicCoverage,musicalCoverage} from './intelligence/obin-coverage.mjs';
import {directStoryboard} from './intelligence/obin-director.mjs';
import {analyzeEditorial} from './intelligence/obin-blocking.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';
import {affordableOrderBudget} from './customer-production-capabilities.mjs';
import {estimateDirection} from './intelligence/obin-budget.mjs';
import {separateAndAnalyze} from './customer-vocal-separation.mjs';
import {proposeStoryboard} from './customer-storyboard-proposal.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';

const clean=(value,length)=>typeof value==='string'?value.replace(/[\x00-\x1f]/g,' ').trim().slice(0,length):'';
function structuredDraft(order){
 const plan=order.plan;
 return {...plan,productionStyle:plan.productionStyle??plan.performanceMode??'auto',creativeDirectionMode:plan.creativeDirectionMode??'obin',id:order.id,title:clean(plan.title,120),lyrics:typeof plan.lyrics==='string'?plan.lyrics.slice(0,12000):'',genre:clean(plan.genre,100),vibe:clean(plan.vibe,120)};
}
// Fixed five-second windows are part of the supported managed engine contract.
export function buildLocalDirection(draft,analysis,routeBudget){
 const template=proposeStoryboard(draft,analysis);
 const count=template.beats.length;
 const cover=createCinematicCoverage(draft,analysis,count);
 const style=draft.productionStyle??draft.performanceMode??'auto';
 const film=style==='short-film'?createFilmCoverage(draft,count):null;
 const requested=/\b(lip[ -]?sync(?:s|ed|ing)?|sing(?:s|ing)? (?:the lyrics|to camera|into the mic)|performance[- ]video)\b/i.test(draft.creativeDirection??'');
 const explicitIntro=/\b(open|start|begin) (?:with|on) (?:the )?(?:lead |artist )?(?:singing|performance|lip[ -]?sync)\b/i.test(draft.creativeDirection??'');
 const vocalOptions=template.beats.map((b,i)=>({i,b,m:musicalCoverage(b,analysis)})).filter(({b,i})=>b.vocalActivity!==false&&(i>0||explicitIntro));
 const hybridTargets=new Set(vocalOptions.map(({i})=>i).sort((a,b)=>{
  const rank=i=>{const {b,m}=vocalOptions.find(x=>x.i===i);return (b.vocalActivity===true?10+5*(b.vocalCoverage??0):0)+(i>0&&i<count-1?5:0)+(/chorus|hook|refrain/i.test(m.section)?3:0)+(m.intensity==='high'?2:0);};
  return rank(b)-rank(a)||a-b;
 }).slice(0,Math.max(1,Math.floor(count/2))));
 // If measured vocals are clearly present but the default threshold would
 // leave a mixed video entirely picture-only, retain one compact performance
 // plate. Never infer singing from a drum onset, or override artist Story.
 const autoPlate=style==='auto'&&routeBudget?.hasPerformance!==false
  ?vocalOptions.filter(({b,i})=>b.vocalActivity===true&&Number.isFinite(b.vocalCoverage)&&b.vocalCoverage>=.35)
   .sort((a,b)=>b.b.vocalCoverage-a.b.vocalCoverage||Number(a.i===count-1)-Number(b.i===count-1)||a.i-b.i)[0]?.i
  :undefined;
 const hadStrongAutoPlate=vocalOptions.some(({b,i})=>b.vocalActivity===true&&(b.vocalCoverage??1)>=(i===count-1?.70:.50));
 let previous=null;
 const beats=template.beats.map((beat,i)=>{
  const look=draft.wardrobeLooks?.[i];
  const open=i===0,close=i===count-1;
  const lookId=look?'look-'+look.photoIndex:'lead-original';
  const wardrobe=clean(look?.label,120)||'Keep the established outfit and identity from the owned reference';
  const changeLook=!!previous&&(previous.blocking.lookId!==lookId);
  const selection=style==='performance'
   ? beat.vocalActivity!==false&&(explicitIntro||!open||routeBudget?.hasNarrative===false)
   : style==='story'||film?false:style==='hybrid'?hybridTargets.has(i):
    (explicitIntro||!open)&&(beat.vocalActivity===true&&(beat.vocalCoverage??1)>=(close ? .70 : .50)||requested&&beat.vocalActivity!==false||!hadStrongAutoPlate&&i===autoPlate);
  const singing=routeBudget?.hasPerformance===false?false:selection;
  const lookPlan={lookId,wardrobe,changeLook};
  const d=film?{...film(i,lookPlan,previous),music:musicalCoverage(beat,analysis)}:cover(beat,i,singing,lookPlan,previous);
  const [size,angle,movement,lens]=d.camera;
  const mode=draft.creativeDirectionMode??'obin';
  const brief=clean(draft.creativeDirection,film?850:mode==='vision'?750:mode==='collaborative'?430:260);
  const emphasis=film?'Direct a soundtracked short film. Artist story constraints take priority. Perform dramatic action, never lyrics.':mode==='vision'
   ? 'Follow the artist’s explicit scene, action, wardrobe, and camera directives; add only details needed to execute the brief.'
   :mode==='collaborative'
    ? 'Keep the artist’s explicit choices fixed. Choose only the remaining coverage and continuity from the music.'
    :'Use the following coverage, built from musical energy, lyric themes and artist mood.';
  const approved=shotGuidance(analysis.guidance,{action:d.notes,location:d.blocking.setting,shot:size,cameraMovement:movement},draft.creativeDirection);
  const vocalCue=singing&&beat.vocalRanges?.length
   ? 'Vocal activity cues in this shot (seconds): '+beat.vocalRanges.slice(0,6).map(r=>r.join('–')).join(', ')+'. Listen to the supplied audio for mouth timing; hold a natural mouth rest in pauses.'
   : null;
  const action=[
   brief?(mode==='vision'?'Artist instructions: ':'Artist input: ')+brief:null,emphasis,vocalCue,d.notes,
   approved?'Apply relevant technique to this coverage without changing the artist’s constraints: '+clean(approved,340):null,
  ].filter(Boolean).join(' ').slice(0,1900);
  const edit={entry:'cut',exit:close&&!film&&!singing&&d.music.change==='falling'?'fade-black':'cut',
   ...(d.blocking.carryAction?{kind:'match-action'}:!singing&&d.shotIndex===3?{kind:'cutaway'}:{})};
  previous=d;
  return {...beat,action,singing,engine:singing?'ltx':'minimax',blocking:d.blocking,
   continuity:d.continuity,cinematography:{size,angle,movement,lens},matchFrame:d.exactContinuation,
   directing:{purpose:d.purpose,music:{...d.music,vocalCoverage:beat.vocalCoverage??null},...(film?{phase:d.phase}:{}),lookId,locationId:d.blocking.locationId},edit};
 });
 const grid=analysis.guidance?.audio?.beatSeconds??analysis.music?.accentSeconds;
 return {...template,method:film?'obin-short-film-director':'obin-local-director',beats:analyzeEditorial(beats,film?null:grid)};
}
function applyWardrobeAndFrames(plan,draft){
 let previous=null;const sceneFrames=[],lookFramePaths=[],frameContinuationScenes=[];
 for(let i=0;i<plan.sceneEngines.length;i++){
  const b=plan.sceneIntelligence[i].blocking;
  const look=draft.wardrobeLooks?.[i];
  const ownedFrame=look?draft.photoPaths[look.photoIndex]:draft.photoPath;
  const wardrobeFrame=look?ownedFrame:null;
  if(!ownedFrame)throw Error('Missing owned starting frame');
  const continuation=i>0&&b.carryAction&&plan.sceneIntelligence[i].matchFrame!==false&&previous?.lookId===b.lookId&&previous?.locationId===b.locationId;
  if(continuation)frameContinuationScenes.push(i+1);
  sceneFrames.push(['ltx','kling'].includes(plan.sceneEngines[i])&&!continuation?ownedFrame:null);
  lookFramePaths.push(wardrobeFrame);
  previous=b;
 }
 return {...plan,framePolicy:'authenticated-owned-reference-v1',sceneFrames,lookFramePaths,frameContinuationScenes};
}
function constrainWardrobe(proposal,draft){
 // Uploaded wardrobe assignments are authoritative; the model cannot substitute a made-up look.
 if(!draft.wardrobeLooks)return proposal.beats.map(b=>{
  if(!b.blocking)throw Error('Missing camera and character blocking');
  return {...b,...(b.directing?{directing:{...b.directing,lookId:'lead-original'}}:{}),blocking:{...b.blocking,lookId:'lead-original',changeLook:false,wardrobe:'Keep the established outfit and identity from the owned reference'}};
 });
 let previous=null;
 return proposal.beats.map((b,i)=>{
  if(!b.blocking)throw Error('Missing camera and character blocking');
  const look=draft.wardrobeLooks[i],lookId='look-'+look.photoIndex;
  const changeLook=previous!==null&&previous!==lookId;
  previous=lookId;
  return {...b,...(b.directing?{directing:{...b.directing,lookId}}:{}),blocking:{...b.blocking,lookId,changeLook,carryAction:!changeLook&&b.blocking.carryAction,wardrobe:clean(look.label,120)||'Use the assigned owned wardrobe reference'}};
 });
}
export function createDirectProductionPlanner({root,env=process.env,fetchImpl=fetch,budget,ocme,analyze=analyzeMusic,guidanceFor=collectGuidance,separate=env.CUTLOOPZ_LOCAL_DEMUCS_ENABLED==='true'?separateAndAnalyze:null,preparePerformanceStem,direct=directStoryboard,advancedOptions={},oacaaOptions={},onDirectorFallback=()=>{}}){
 const desiredFilmMode=env.OBIN_OACAA_FILM_MEMORY_MODE;
 const filmMemory=oacaaOptions.filmMemory??(['shadow','apply'].includes(desiredFilmMode)?createFilmMemory({root,mode:desiredFilmMode}):null);
 const prepare=async order=>{
  const draft=structuredDraft(order);
  const current=Object.fromEntries(Object.entries(budget.prices).filter(([engine,price])=>
   !draft.enginePriceSnapshot||Object.hasOwn(draft.enginePriceSnapshot,engine)&&price<=draft.enginePriceSnapshot[engine]));
  const routeBudget=affordableOrderBudget({...budget,prices:current},draft.durationSeconds,order.renderBudgetUSD,draft.productionStyle);
  const performanceStem=preparePerformanceStem?await preparePerformanceStem({...draft}):null;
  const vocal=performanceStem ?? (separate&&draft.productionStyle!=='short-film'?await separate({root,songPath:draft.songPath,durationSeconds:draft.durationSeconds}):null);
  const [music,guidance]=await Promise.all([analyze(draft.songPath,{maxAnalysisSeconds:draft.durationSeconds,minSceneSeconds:3,maxSceneSeconds:10}),guidanceFor(draft.songPath,draft,vocal?.transcription,{localOnly:true})]);
  if(!Number.isFinite(music.durationSeconds)||Math.abs(music.durationSeconds-draft.durationSeconds)>.2||!music.scenes?.length)throw Error('Incomplete production audio analysis');
  const analysis={draftId:order.id,music,guidance,beats:Array.from({length:draft.durationSeconds/5},(_,i)=>({startSeconds:i*5,endSeconds:(i+1)*5,...vocalWindow(vocal?.intervals,i*5,(i+1)*5)}))};
  const fallback=buildLocalDirection(draft,analysis,routeBudget);
  const requiresSinging=['performance','hybrid'].includes(draft.productionStyle);
  if(requiresSinging&&!fallback.beats.some(b=>b.singing))
   throw Object.assign(Error('No viable visible singing shot. Production held before provider submission.'),{code:'OBIN_SINGING_PLAN_REQUIRED'});
  const routeOptions={reviews:guidance.providerReviews,format:draft.format,genre:draft.genre,ocme:draft.creativeDirectionMode==='vision'?null:ocme};
  let plan,directionMethod=fallback.method;
  if(draft.productionStyle!=='short-film'&&!order.ownerAuthorization&&env.OPENAI_API_KEY&&env.CUTLOOPZ_OBIN_MODEL){
   try{
    const proposal=await direct(fallback,draft,analysis,{env,fetchImpl,automated:true,routeBudget});
    // Keep the cloud and deterministic paths on the exact same server-side contracts.
    const beats=constrainWardrobe(proposal,draft).map(b=>routeManagedBeat(b,routeBudget.prices,routeOptions));
    guardDirectorCandidate(beats,draft,fallback.beats);
    if(draft.productionStyle==='story'&&beats.some(b=>b.singing||b.engine==='ltx'))throw Error('Direction conflicts with story-only mode');
    if((requiresSinging&&fallback.beats.some((b,i)=>b.singing&&!beats[i]?.singing))||
     (beats.every(b=>!b.singing)&&fallback.beats.some(b=>b.singing)))throw Error('Direction omitted the planned audio-driven performance');
    if(draft.productionStyle==='hybrid'&&beats.every(b=>b.singing))throw Error('Direction omitted requested story coverage');
    const candidate=planCustomerScenes(draft,beats);
    if(estimateDirection(candidate.sceneEngines,routeBudget).estimatedUSD>order.renderBudgetUSD)throw Error('Direction exceeds the reserved budget');
    plan=candidate;directionMethod='obin-executive-director';
   }catch(e){onDirectorFallback(e);}
  }
  if(!plan)plan=planCustomerScenes(draft,fallback.beats.map(b=>routeManagedBeat(b,routeBudget.prices,routeOptions)));
  const estimated=estimateDirection(plan.sceneEngines,routeBudget).estimatedUSD;
  if(estimated>order.renderBudgetUSD)throw Error('Reserved render budget exceeded');
  if(filmMemory&&draft.creativeDirectionMode!=='vision'){
   const intent=interpretIntent({brief:draft.creativeDirection,genre:draft.genre,format:draft.format});
   // Cost, shot duration, route, protected timing and subject decisions never change.
   // A strictly applicable, approved general lesson may be appended to an existing prompt.
   plan.scenePrompts=plan.scenePrompts.map((p,i)=>{
    const engine=plan.sceneEngines[i],blocked=plan.sceneIntelligence[i]?.blocking;
    const shot={singing:engine==='ltx',policy:{extrasIds:blocked?.extras??[],continuityMode:blocked?.carryAction?'continue':'cut'}};
    const task=shot.singing?'performance':shot.policy.extrasIds.length?'ensemble':blocked?.carryAction?'continuity':'narrative';
    const base=getVisualMemory({ocme,engine,format:draft.format,genre:draft.genre,task,shot});
    const scope=scopedFilmCraft({filmMemory,genre:draft.artistGenre??draft.genre,mode:draft.creativeDirectionMode,context:base,locks:intent.locks??[]});
    if(!scope.appliedFilmIds.length)return p;
    const note=' General craft, subordinate to the approved artist brief: '+scope.education[0].instruction;
    return p.prompt.length+note.length<=2000?{...p,prompt:p.prompt+note}:p;
   });
  }
  const plannedSinging=plan.sceneIntelligence.filter((x,i)=>x.cinematography?.singing===true&&plan.sceneEngines[i]==='ltx').length;
  const pictureOnly=['story','short-film'].includes(draft.productionStyle);
  const activity=analysis.beats.some(b=>b.vocalActivity===true)?'measured':
   analysis.beats.some(b=>b.vocalActivity===false)?'none-detected':'unknown';
  const singingReason=pictureOnly?'picture-only-style':plannedSinging?'audio-driven-shots-planned':
   !Object.hasOwn(current,'ltx')?'no-verified-audio-driven-route':
   !routeBudget.hasPerformance?'audio-route-outside-reserved-budget':
   activity==='unknown'?'no-local-vocal-activity-evidence':
   activity==='none-detected'?'no-local-vocal-activity-detected':'no-singing-shot-fit';
  // Persist only the diagnostic enum and count in the existing scene job, not
  // the stem/analyser paths, lyrics, exact audio ranges or private IDs.
  const firstScene=plan.sceneIntelligence[0];
  firstScene.directing={...firstScene.directing,vocalPlanning:{style:draft.productionStyle,activity,reason:singingReason,plannedSingingShots:plannedSinging}};
  return applyWardrobeAndFrames({...plan,artistName:draft.artistName,directionMethod,ocmeIntentMode:draft.creativeDirectionMode,...(performanceStem?.audioPath&&plannedSinging?{performanceAudioPath:performanceStem.audioPath}:{})},draft);
 };
 const preview=createAdvancedMusicPlanner({...advancedOptions,root,env,fetchImpl,budget,ocme,evidence:oacaaOptions.evidence,legacyAnalyze:analyze,preparePerformanceStem});
 // Private staging review only. The existing paid-order callback never invokes this.
 Object.defineProperty(prepare,'previewAdvancedMusic',{value:input=>preview(input)});
 const visualPreview=createVisualPreproduction({preview,ocme,filmMemory});
 Object.defineProperty(prepare,'previewVisualPreproduction',{value:visualPreview});
 // Distinct local-only entry point; neither the paid worker nor HTTP calls this.
 const executiveVisual=createVisualPreproduction({preview,ocme,evidence:oacaaOptions.evidence,enhancedDirection:true,filmMemory});
 Object.defineProperty(prepare,'previewOacaa',{value:createOacaaExecutive({visualPreview:executiveVisual,ocme,evidence:oacaaOptions.evidence,reasoning:oacaaOptions.reasoning})});
 return prepare;
}
