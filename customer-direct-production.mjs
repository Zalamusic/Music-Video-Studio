import {analyzeMusic} from './intelligence/music-intelligence.mjs';
import {collectGuidance} from './intelligence/stage6-guidance.mjs';
import {directStoryboard} from './intelligence/obin-director.mjs';
import {analyzeEditorial} from './intelligence/obin-blocking.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';
import {affordableOrderBudget} from './customer-production-capabilities.mjs';
import {estimateDirection} from './intelligence/obin-budget.mjs';
import {separateAndAnalyze} from './customer-vocal-separation.mjs';
import {proposeStoryboard} from './customer-storyboard-proposal.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';

const clean=(value,length)=>typeof value==='string'?value.replace(/[\x00-\x1f]/g,' ').trim().slice(0,length):'';
const chapters=[
 {start:'Lead is already in motion, establishes a destination and an eyeline',body:'Walk with grounded steps; let the camera reveal the setting',end:'Lead reaches the destination and looks toward someone off-camera'},
 {start:'Lead moves into the established activity from the prior cut',body:'Play one deliberate gesture and let the response arrive slightly late',end:'Lead shifts weight and makes eye contact toward the next action'},
 {start:'Lead begins with a motivated change of angle and eyeline',body:'Make the action and response distinct rather than replaying the entrance',end:'Lead finishes the gesture and settles into the next camera position'},
 {start:'Lead is already in the final action, not entering again',body:'Resolve the human interaction and hold the final expression',end:'Lead settles into a strong final position and holds through the cut'}
];
function directionEnvironment(draft,analysis){
 const brief=draft.creativeDirection??'';
 if(/\b(club|lounge|nightclub|bar|vip)\b/i.test(brief))return ['club','Late-night club with a real bar, occupied tables, a floor, and readable foreground and background depth','Motivated practical lights and reflections; preserve darker areas behind the lead'];
 if(/\b(beach|ocean|shore)\b/i.test(brief))return ['coast','Coastal setting with a legible shoreline and open horizon','Natural wind and directional daylight; grounded feet and believable reflections'];
 if(/\b(jet|plane|runway|airport)\b/i.test(brief))return ['airfield','Private airfield and aircraft; follow the artist’s specified exterior/interior settings','Practical runway and cabin lights logically motivate the lighting'];
 if(/\b(city|urban|street|rooftop)\b/i.test(brief))return ['city','City location specified in the artist brief; preserve geography and practical light direction','Use layers of traffic, windows, and signs rather than a generic effects background'];
 if(brief.trim())return ['concept','Use the artist-specified setting and preserve its physical geography across shots','Light and atmosphere follow the artist brief, color choices, and intended mood'];
 const vibe=(draft.vibe||'').toLowerCase();
 const genre=(draft.genre||analysis.guidance?.genre?.value||'').toLowerCase();
 const profile=analysis.music.analysis||{};
 if(/dream|ethereal|quiet|reflect|lonel|nostalg/.test(vibe))return ['dream','Open atrium above a city at blue hour, with layered glass and distant lights','Slowly moving reflections, diffuse atmosphere, cool shadows and an occasional warm practical'];
 if(/intimate|romant|soulful|warm|seduct|smooth/.test(vibe)||(/r&b|soul|jazz/.test(genre)&&profile.lowEnergyScenes>profile.highEnergyScenes))return ['rooms','Intimate listening room with textured walls, velvet seats and a shallow stage','Warm practicals, soft shadow contrast, and room for small nonverbal reactions'];
 if(/energe|club|upbeat|bold|party/.test(vibe)||(/house|dance|electro/.test(genre)&&profile.highEnergyScenes>=profile.lowEnergyScenes))return ['floor','Repurposed studio floor with practical strip lights and enough depth for independent movement','Rhythmic lighting accents and coherent foregrounds; reserve the strongest color for the peak'];
 return ['concept','Restrained architectural performance space with visible depth, practical windows, and readable geography','Light and texture follow the measured energy and artist mood; avoid genre stereotypes'];
}
function structuredDraft(order){
 const plan=order.plan;
 return {...plan,productionStyle:plan.productionStyle??plan.performanceMode??'auto',creativeDirectionMode:plan.creativeDirectionMode??'obin',id:order.id,title:clean(plan.title,120),lyrics:typeof plan.lyrics==='string'?plan.lyrics.slice(0,12000):'',genre:clean(plan.genre,100),vibe:clean(plan.vibe,120)};
}
// Fixed five-second windows are part of the supported managed engine contract.
export function buildLocalDirection(draft,analysis,routeBudget){
 const template=proposeStoryboard(draft,analysis);
 const count=template.beats.length;
 const [locId,setting,atmosphere]=directionEnvironment(draft,analysis);
 let previous=null;
 const beats=template.beats.map((beat,i)=>{
  const look=draft.wardrobeLooks?.[i];
  const open=i===0,close=i===count-1;
  const phase=open?0:close?3:i<count/2?1:2;
  const chapter=chapters[phase];
  const lookId=look?'look-'+look.photoIndex:'lead-original';
  const wardrobe=clean(look?.label,120)||'Keep the established outfit and identity from the owned reference';
  const changeLook=!!previous&&(previous.lookId!==lookId);
  const requested=/\b(lip[ -]?sync(?:s|ed|ing)?|sing(?:s|ing)? (?:the lyrics|to camera|into the mic)|performance[- ]video)\b/i.test(draft.creativeDirection??'');
  const explicitIntro=/\b(open|start|begin) (?:with|on) (?:the )?(?:lead |artist )?(?:singing|performance|lip[ -]?sync)\b/i.test(draft.creativeDirection??'');
  const style=draft.productionStyle??draft.performanceMode??'auto';
  const assumed=(requested||style==='hybrid'||style==='performance')&&beat.vocalActivity!==false;
  const selection=style==='performance'
   ? beat.vocalActivity!==false&&(explicitIntro||!open||routeBudget?.hasNarrative===false)
   : style==='story'?false:!open&&(beat.vocalActivity===true||assumed&&(i%3!==0||style==='hybrid'&&close));
  const singing=routeBudget?.hasPerformance===false?false:selection;
  const extras=locId==='club'?[
   {id:'bar-guest',activity:'conversing across a table',trigger:'the lead passes their table',reaction:'gives a brief side-eye and returns to the conversation'},
   {id:'bartender',activity:'finishing a glass and putting it down',trigger:'a guest signals at the bar',reaction:'slides the glass over without looking toward the camera'}
  ]:[];
  const blocking={lookId,locationId:locId,changeLook,carryAction:!open&&!close&&!changeLook&&i%2===1,wardrobe,setting,atmosphere,
   start:singing?'Lead faces a readable angle and is already engaged in the performance':chapter.start,end:singing?'Hold a natural performance stance and a stable face through the cut':chapter.end,body:singing?'Perform to the exact supplied audio slice; breathe naturally and keep the lips and jaw visible':chapter.body,extras};
  const arc=open?'Establish geography before cutting to the lead.':close?'Resolve the story, do not restart an earlier action.':'Advance the story from the established action; use a new angle and a distinct event.';
  const mode=draft.creativeDirectionMode??'obin';
  const brief=clean(draft.creativeDirection,mode==='vision'?1200:mode==='collaborative'?650:460);
  const emphasis=mode==='vision'
   ? 'Follow the artist’s explicit scene, action, wardrobe, and camera directives; add only details needed to execute the brief.'
   :mode==='collaborative'
    ? 'Keep the artist’s explicit choices fixed. For unassigned details, complete coverage and continuity from the music.'
    :'Choose shot design and scenery from the music, mood, and story; use the brief as guidance.';
  const action=[mode==='vision'&&brief?'Artist instructions: '+brief:null,emphasis,arc,chapter.body,beat.directionGuidance,
   mode!=='vision'&&brief?'Artist input: '+brief:null,mode==='obin'?beat.storySuggestion?.emotion?('Scene emotion: '+beat.storySuggestion.emotion):null:null,
   clean(draft.vibe,100)?'Artist mood: '+clean(draft.vibe,100):''].filter(Boolean).join(' ').slice(0,1750);

  previous=blocking;
  return {...beat,action,singing,engine:singing?'ltx':'minimax',blocking,edit:{entry:'cut',exit:close&&!singing?'fade-black':'cut'}};
 });
 return {...template,method:'obin-local-director',beats:analyzeEditorial(beats,analysis.guidance?.audio?.beatSeconds)};
}
function applyWardrobeAndFrames(plan,draft){
 let previous=null;const sceneFrames=[],lookFramePaths=[],frameContinuationScenes=[];
 for(let i=0;i<plan.sceneEngines.length;i++){
  const b=plan.sceneIntelligence[i].blocking;
  const look=draft.wardrobeLooks?.[i];
  const ownedFrame=look?draft.photoPaths[look.photoIndex]:draft.photoPath;
  const wardrobeFrame=look?ownedFrame:null;
  if(!ownedFrame)throw Error('Missing owned starting frame');
  const continuation=i>0&&b.carryAction&&previous?.lookId===b.lookId&&previous?.locationId===b.locationId;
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
  return {...b,blocking:{...b.blocking,lookId:'lead-original',changeLook:false,wardrobe:'Keep the established outfit and identity from the owned reference'}};
 });
 let previous=null;
 return proposal.beats.map((b,i)=>{
  if(!b.blocking)throw Error('Missing camera and character blocking');
  const look=draft.wardrobeLooks[i],lookId='look-'+look.photoIndex;
  const changeLook=previous!==null&&previous!==lookId;
  previous=lookId;
  return {...b,blocking:{...b.blocking,lookId,changeLook,carryAction:!changeLook&&b.blocking.carryAction,wardrobe:clean(look.label,120)||'Use the assigned owned wardrobe reference'}};
 });
}
export function createDirectProductionPlanner({root,env=process.env,fetchImpl=fetch,budget,analyze=analyzeMusic,guidanceFor=collectGuidance,separate=env.CUTLOOPZ_LOCAL_DEMUCS_ENABLED==='true'?separateAndAnalyze:null,direct=directStoryboard,onDirectorFallback=()=>{}}){
 return async order=>{
  const draft=structuredDraft(order);
  const current=Object.fromEntries(Object.entries(budget.prices).filter(([engine,price])=>
   !draft.enginePriceSnapshot||Object.hasOwn(draft.enginePriceSnapshot,engine)&&price<=draft.enginePriceSnapshot[engine]));
  const routeBudget=affordableOrderBudget({...budget,prices:current},draft.durationSeconds,order.renderBudgetUSD,draft.productionStyle);
  const vocal=separate?await separate({root,songPath:draft.songPath,durationSeconds:draft.durationSeconds}):null;
  const [music,guidance]=await Promise.all([analyze(draft.songPath,{maxAnalysisSeconds:draft.durationSeconds,minSceneSeconds:3,maxSceneSeconds:10}),guidanceFor(draft.songPath,draft,vocal?.transcription,{localOnly:true})]);
  if(!Number.isFinite(music.durationSeconds)||Math.abs(music.durationSeconds-draft.durationSeconds)>.2||!music.scenes?.length)throw Error('Incomplete production audio analysis');
  const analysis={draftId:order.id,music,guidance,beats:Array.from({length:draft.durationSeconds/5},(_,i)=>({startSeconds:i*5,endSeconds:(i+1)*5,vocalActivity:vocal?vocal.intervals.some(v=>v.startSeconds<(i+1)*5&&v.endSeconds>i*5):null}))};
  const fallback=buildLocalDirection(draft,analysis,routeBudget);
  let plan,directionMethod='obin-local-director';
  if(!order.ownerAuthorization&&env.OPENAI_API_KEY&&env.CUTLOOPZ_OBIN_MODEL){
   try{
    const proposal=await direct(fallback,draft,analysis,{env,fetchImpl,automated:true,routeBudget});
    // Keep the cloud and deterministic paths on the exact same server-side contracts.
    const beats=constrainWardrobe(proposal,draft).map(b=>routeManagedBeat(b,routeBudget.prices));
    if(draft.productionStyle==='story'&&beats.some(b=>b.singing||b.engine==='ltx'))throw Error('Direction conflicts with story-only mode');
    if(['performance','hybrid'].includes(draft.productionStyle)&&beats.every(b=>!b.singing)&&fallback.beats.some(b=>b.singing))throw Error('Direction omitted requested performance');
    if(draft.productionStyle==='hybrid'&&beats.every(b=>b.singing))throw Error('Direction omitted requested story coverage');
    const candidate=planCustomerScenes(draft,beats);
    if(estimateDirection(candidate.sceneEngines,routeBudget).estimatedUSD>order.renderBudgetUSD)throw Error('Direction exceeds the reserved budget');
    plan=candidate;directionMethod='obin-executive-director';
   }catch(e){onDirectorFallback(e);}
  }
  if(!plan)plan=planCustomerScenes(draft,fallback.beats.map(b=>routeManagedBeat(b,routeBudget.prices)));
  const estimated=estimateDirection(plan.sceneEngines,routeBudget).estimatedUSD;
  if(estimated>order.renderBudgetUSD)throw Error('Reserved render budget exceeded');
  return applyWardrobeAndFrames({...plan,artistName:draft.artistName,directionMethod},draft);
 };
}
