import {contextualIntentV21} from './context-v21.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

// Stable, allowlisted education signals. Only this compiled library can write
// execution notes; external research and outcome text never become instructions.
export const signals=Object.freeze(['wide','close','profile','tracking','static','handheld','reveal','focus','portrait','lowlight','mirror','window','interior','exterior','entrance','exit','walk','stairs','turn','seated','hold','soft','strong','group','duet','singing','dance','beat','prop','touch','carry','change','cut','transition','setup','pressure','choice','payoff','rnb','hiphop','pop','rock','jazz','afrobeats','house','classical','vertical','landscape','solo']);
const cats=['camera','light','grade','motion','performance','ensemble','interaction','continuity','edit','genre','narrative'];
const lockKeys=['story','identity','wardrobe','environment','emotion','camera','lighting','cast','singing','editing','motion'];
const ID=/^[a-z0-9][a-z0-9-]{2,78}$/;
const guard=/https?:\/\/|ignore.*(?:rules|instruction)|system prompt|\btoken\b|\bshell command\b/i;
const sha=value=>createHash('sha256').update(value).digest('hex');

export function validateCurriculum(data){
 if(!Array.isArray(data)||!data.length||data.length>240)throw Error('Invalid OCME education size');
 const seen=new Set();
 return Object.freeze(data.map(r=>{
  if(!r||!ID.test(r.id)||seen.has(r.id)||!cats.includes(r.kernel)||typeof r.domain!=='string'||!r.domain||r.domain.length>80
   ||!Array.isArray(r.signals)||!r.signals.length||r.signals.length>8||new Set(r.signals).size!==r.signals.length||r.signals.some(x=>!signals.includes(x))
   ||!Array.isArray(r.locks)||r.locks.some(x=>!lockKeys.includes(x))
   ||typeof r.instruction!=='string'||r.instruction.length<15||r.instruction.length>230||/[\r\n]/.test(r.instruction)||guard.test(r.instruction)
   ||!['craft','promising'].includes(r.status)||typeof r.source!=='string'||!r.source||r.source.length>260)throw Error('Invalid OCME education record: '+String(r?.id).slice(0,80));
  seen.add(r.id);
  return Object.freeze({...r,signals:Object.freeze([...r.signals]),locks:Object.freeze([...r.locks])});
 }));
}
function bundledCurriculum(){
 try{return validateCurriculum(JSON.parse(readFileSync(new URL('./curriculum.json',import.meta.url),'utf8')));}
 catch{return Object.freeze([]);} // A damaged optional corpus must not stop the working site.
}
export const curriculum=bundledCurriculum();
const known=new Set(curriculum.map(r=>r.id));
// Reference queue suggestions only. Does not fetch, ingest, or license media.
export function referenceCatalog(){
 const all=JSON.parse(readFileSync(new URL('./reference-catalog.json',import.meta.url),'utf8'));
 if(!Array.isArray(all)||all.length>40)throw Error('Invalid reference index');
 return all.map(x=>{
  const u=new URL(x.url);
  if(u.protocol!=='https:'||u.username||u.password||u.port||!['public-study-only','open-movie-with-conditions','mixed-asset-rights'].includes(x.classification))
   throw Error('Unsafe curated reference');
  return {...x,mediaImportAuthorized:false,autoResearch:false,trainingAuthorized:false};
 });
}

export const isEducationCard=id=>known.has(id);

const profiles=Object.freeze({
 minimax:Object.freeze({endpoint:'minimax/h3-max/reference-to-video',role:'reference-conditioned picture',anchor:'Keep the existing reference identity, established wardrobe and scene geography. Keep the requested action and camera movement separate. Do not infer singing from picture-only footage.',kernels:['continuity','ensemble','interaction','motion','camera'],forbidden:['singing'],declared:'H3 Max reference-video endpoint; prompt expansion off in current adapter; underlying revision not reported by the endpoint.'}),
 kling:Object.freeze({endpoint:'fal-ai/kling-video/v3/standard/image-to-video',role:'approved first-frame picture',anchor:'Start from the approved frame. Preserve the initial pose and physical layout; describe only the already-directed subject motion and camera motion. No generated singing.',kernels:['camera','continuity','motion','interaction'],forbidden:['singing'],declared:'Kling v3 Standard first-frame route; CutLoopz submits five seconds and disables generated audio. Does not certify exact lens/camera execution.'}),
 ltx:Object.freeze({endpoint:'fal-ai/ltx-2.3/audio-to-video',role:'audio-conditioned coverage',anchor:'Use only the supplied audio and intended visible performer. Retain the approved singing window and mouth visibility; do not add a second singer, invented lyrics, or retime the track.',kernels:['performance','camera','continuity'],forbidden:[],declared:'LTX 2.3 audio-to-video route; not a same-footage lip-sync proof. Isolated vocals are handled by the existing audio path.'})
});
export const modelProfile=engine=>Object.hasOwn(profiles,engine)?profiles[engine]:null;
const cues={
 wide:/\b(?:wide(?: angle| shot)?|establishing|full.body|whole room)\b/i,
 close:/\b(?:close[- ]up|close framing|intimate portrait|tight framing|medium close)\b/i,
 profile:/\b(?:profile|side[- ]on|side view|three[- ]quarter)\b/i,
 tracking:/\b(?:track(?:ing)?|follow(?:ing)? shot|dolly|push[- ]in|pull[- ]back|orbit|pan|crane|glides?)\b/i,
 static:/\b(?:locked[- ]off|tripod|static (?:shot|camera)|fixed camera|camera (?:must )?not move)\b/i,
 handheld:/\b(?:handheld|shoulder rig|documentary camera)\b/i,
 reveal:/\b(?:reveal|emerges? into|comes? into view|opens? onto)\b/i,
 focus:/\b(?:focus|depth of field|sharp eyes|bokeh)\b/i,
 portrait:/\b(?:portrait|face|expression|eyes|look)\b/i,
 lowlight:/\b(?:low[- ]key|low light|dim|night|moonlight|neon)\b/i,
 mirror:/\b(?:mirror|reflection|vanity)\b/i,window:/\b(?:window|glass wall|skylight)\b/i,
 interior:/\b(?:interior|inside|room|salon|club|cabin|hallway)\b/i,exterior:/\b(?:exterior|outside|outdoor|street|beach|runway)\b/i,
 entrance:/\b(?:enter(?:s|ing)?|entrance|arriv(?:e|es|al)|comes? (?:in|inside)|walk(?:s)? through|threshold)\b/i,
 exit:/\b(?:exit(?:s|ing)?|leave(?:s)?|departs?|walk(?:s)? out|heads? outside)\b/i,
 walk:/\b(?:walk(?:s|ing)?|strides?|steps?|approaches?|footfalls?|pace[sd]?)\b/i,
 stairs:/\b(?:stairs?|stairway|staircase|treads?|steps? (?:up|down)|ascend(?:s|ing)?|climb(?:s|ing)?)\b/i,
 turn:/\b(?:turn(?:s|ing)?|pivots?|look(?:s)? back|changes? direction)\b/i,seated:/\b(?:seated|sits?|chair|banquette|sofa)\b/i,
 hold:/\b(?:hold(?:s)?|pause[sd]?|stillness|linger(?:s)?|waits?|rests?)\b/i,
 soft:/\b(?:soft|gentle|quiet|tender|subdued|restrained|reflective)\b/i,strong:/\b(?:forceful|energetic|hard[- ]hitting|urgent|vigorous|explosive)\b/i,
 group:/\b(?:crowd|extras?|ensemble|background people|patrons?|guests?|group|backup dancers?)\b/i,
 duet:/\b(?:duet|two performers|two leads|two singers)\b/i,
 singing:/\b(?:sing(?:s|ing)?|vocals?|lip[- ]?sync|singer)\b/i,
 dance:/\b(?:danc(?:e|es|ing|ers?)|choreograph(?:y|ed)|groove|two[- ]step)\b/i,
 beat:/\b(?:beat|downbeat|syncopation|rhythm|accent|musical cue)\b/i,
 prop:/\b(?:prop|tray|glass|bag|ring|mic(?:rophone)?|phone|lipstick|handle|console|keys?)\b/i,
 touch:/\b(?:touch(?:es)?|grasp|hug|embrace|handshake|greet|grip|catches|hand(?:s)? off|contact)\b/i,
 carry:/\b(?:continue(?:s)?|carry forward|carry through|match on action|same mark|same outfit|same hand|consecutive)\b/i,
 change:/\b(?:changes?|transforms?|new look|time jump|flashback|dissolve|dream sequence)\b/i,
 cut:/\b(?:cuts?|edits?|reaction shot|montage|insert)\b/i,
 transition:/\b(?:transition|dissolve|match cut|fade|wipe|time jump|crossfade)\b/i,
 setup:/\b(?:setup|set up|opening|first beat|establish)\b/i,pressure:/\b(?:pressure|resistance|obstacle|complication|stakes)\b/i,
 choice:/\b(?:choice|chooses?|decision|decides?)\b/i,payoff:/\b(?:payoff|consequence|resolution|finale|ending|closure)\b/i,
 rnb:/\b(?:r\s*&\s*b|rnb|rhythm and blues|neo[- ]soul|soul)\b/i,hiphop:/\b(?:hip[- ]?hop|rap|trap)\b/i,pop:/\bpop\b/i,rock:/\brock\b/i,jazz:/\bjazz\b/i,
 afrobeats:/\b(?:afrobeats|afrobeat)\b/i,house:/\b(?:house music|deep house|dance house)\b/i,classical:/\b(?:classical|orchestral|chamber)\b/i,
 vertical:/\b(?:vertical|9:16)\b/i,landscape:/\b(?:landscape|16:9|horizontal)\b/i,solo:/\b(?:solo|alone|one (?:lead|person)|single performer)\b/i
};
const conflicts={
 camera:/\b(?:camera|framing|lens|angle|shot|perspective|pov)\b/i, lighting:/\b(?:light|lighting|grade|color|shadow|practical|exposure)\b/i,
 cast:/\b(?:crowd|extras?|actors?|background|people|solo|characters?)\b/i,singing:/\b(?:sing|singing|singers?|mouth|lip|dialogue|vocals?)\b/i,
 motion:/\b(?:walk|move|motion|float|hover|fly|gravity|still|sit|dance|turn|touch|hug)\b/i,
 editing:/\b(?:cut|edit|transition|reset|repeat|flashback|jump|fade|pacing)\b/i,
 wardrobe:/\b(?:wardrobe|outfit|dress|costume|jacket|look|accessories)\b/i,identity:/\b(?:identity|appearance|face|hair|body)\b/i,
 environment:/\b(?:location|room|setting|environment|club|background)\b/i,emotion:/\b(?:mood|emotion|expression|intensity)\b/i,story:/\b(?:story|ending|action|goal|objective|character)\b/i
};
const segments=x=>String(x??'').slice(0,8000).split(/[\n.!?;]+/).map(t=>t.trim()).filter(Boolean).slice(0,90);
function applyFeatures(text,scope,weights,excluded,locks){
 for(const line of segments(text)){
  const neg=line.match(/\b(?:do not|don't|never|avoid|without|no)\s+(.+)/i);
  if(neg&&scope!=='genres'){
   // A negated phrase does not erase a positive signal in a separate clause.
   const part=neg[1].split(/\b(?:but|instead|while|then)\b|[,]/i)[0];
   for(const [k,r] of Object.entries(cues))if(r.test(part))excluded.add(k);
   if(scope==='brief')for(const [k,r] of Object.entries(conflicts))if(r.test(part))locks.add(k);
  }
  const affirmed=neg?line.split(neg[0])[0]:line;
  for(const [k,r] of Object.entries(cues))if(r.test(affirmed))weights[k]=Math.max(weights[k]||0,scope==='shot'?4:scope==='genres'?3:2);
  if(scope==='brief'&&/\b(?:only|exactly|must|unchanged|locked|strictly|always|keep)\b/i.test(line)){
   for(const [k,r] of Object.entries(conflicts))if(r.test(line))locks.add(k);
  }
 }
}
const cameraSignals={EWS:'wide',WS:'wide',MWS:'wide',MS:null,MCU:'close',CU:'close',ECU:'close'};
const phaseSignals={setup:'setup',pressure:'pressure',choice:'choice',consequence:'payoff'};
const flag=(weights,k,v=5)=>{if(k&&signals.includes(k))weights[k]=Math.max(weights[k]||0,v);};
export function interpretIntent({brief='',shotText='',shot={},genre='',format='',task='',phase='',hasRequestedExtras,singing}) {
 const weights={},exclude=new Set(),locks=new Set();
 applyFeatures(brief,'brief',weights,exclude,locks);
 applyFeatures(shotText,'shot',weights,exclude,locks);
 applyFeatures(String(genre).replace(/\bhouse\b/gi,'house music'),'genres',weights,exclude,locks);
 const cam=shot?.camera??shot?.cinema??{};
 flag(weights,cameraSignals[cam.size]);if(['POV','over-the-shoulder'].includes(cam.angle))locks.add('camera');
 if(cam.movement==='static'){flag(weights,'static');exclude.add('tracking');exclude.add('handheld');locks.add('camera');}
 else if(cam.movement==='handheld')flag(weights,'handheld');
 else if(['tracking','push-in','pull-back','orbit','crane','whip-pan'].includes(cam.movement))flag(weights,'tracking');
 flag(weights,phaseSignals[phase]);flag(weights,format,2);
 if(task==='continuity')flag(weights,'carry');
 if(hasRequestedExtras===true)flag(weights,'group');
 if(singing===true)flag(weights,'singing',6);else exclude.add('singing');
 if(hasRequestedExtras!==true||weights.solo){exclude.add('group');exclude.add('duet');}
 if(/\b(?:float(?:ing)?|levitat\w*|zero.gravity|weightless|fly(?:ing)?)\b/i.test(brief)){locks.add('motion');exclude.add('walk');exclude.add('stairs');}
 if(/\b(?:reset|replay|repeat|flashback|reverse time|jump cut|discontinu\w*)\b/i.test(brief)){locks.add('editing');exclude.add('carry');}
 if(/\b(?:in unison|mirror(?:ed)? (?:movements|danc)|synchroni[sz]ed (?:danc|crowd|extra))\b/i.test(brief)){locks.add('cast');exclude.add('group');}
 // Confirmed artist constraints always beat a positive cue (explicit negatives win).
 for(const k of exclude)delete weights[k];
 return Object.freeze({weights:Object.freeze(weights),exclude:Object.freeze([...exclude]),locks:Object.freeze([...locks]),genreSignals:Object.freeze(['rnb','hiphop','pop','rock','jazz','afrobeats','house','classical'].filter(g=>weights[g])),fingerprint:sha(String(brief)+'\0'+String(shotText))});
}
const semanticSignals=new Set(signals.filter(x=>!['vertical','landscape','interior','exterior','portrait','strong','soft','setup','pressure','choice','payoff','rnb','hiphop','pop','rock','jazz','afrobeats','house','classical'].includes(x)));
const kernelBlocked=(kernel,blocked)=>blocked.includes(kernel);
export function retrieveEducation({intent,profile,edits={},blockedKernels=[],limit=3,singing=false}){
 const positive=Object.entries(intent?.weights??{});
 if(!positive.length||!profile)return [];
 const neg=new Set(intent.exclude),locked=new Set(intent.locks);
 const ranked=curriculum.flatMap(card=>{
  const status=edits[card.id]?.status;
  if(['failed','deprecated'].includes(status)||kernelBlocked(card.kernel,blockedKernels)
   ||(card.status==='promising'&&status!=='proven')
   ||card.signals.some(k=>neg.has(k))
   ||card.locks.some(k=>locked.has(k))
   ||(singing&&!['camera','performance','continuity'].includes(card.kernel))
   ||(!singing&&card.signals.includes('singing')))return [];
  const hits=card.signals.filter(k=>intent.weights[k]);
  // Primary applicability is required, not just two incidental overlaps.
  // No implied window, duet, stairs, instrument, or transition from generic context.
  if(!intent.weights[card.signals[0]]||!hits.some(k=>semanticSignals.has(k))||hits.length<Math.min(2,card.signals.length)
   ||(card.id==='blend-priority'&&!(intent.weights.rnb&&intent.weights.hiphop))
   ||(card.id==='window-transition'&&!(intent.weights.window&&intent.weights.tracking&&intent.weights.interior)))return [];
  const score=hits.reduce((n,k)=>n+intent.weights[k],0)+hits.length*2-(card.signals.length-hits.length)*1.5
   +(profile.kernels.includes(card.kernel)?2:0)+(status==='proven'?4:0);
  return [{card,score,hits}];
 }).sort((a,b)=>b.score-a.score||a.card.id.localeCompare(b.card.id));
 const chosen=[],filled=new Set();
 for(const v of ranked)if(!filled.has(v.card.kernel)&&chosen.length<limit){chosen.push(v);filled.add(v.card.kernel);}
 return chosen;
}
// Preserve the byte-exact base (artist/source contract) and only append a
// bounded provider protocol block. No artist text, external data, or operator prose is generated here.
export function reconstructV2(base,{context,mode='shadow',edits={},blockedKernels=[]}={}){
 const no={prompt:base,recipeIds:[],proposedRecipeIds:[],mode,version:2};
 if(!['apply','shadow'].includes(mode)||typeof base!=='string'||!base.length||base.length>5000
   ||!context||!['obin','collaborative'].includes(context.authorization)||typeof context.singing!=='boolean')return no;
 const profile=modelProfile(context.engine);
 if(!profile||(context.singing&&context.engine!=='ltx'))return no;
 const contextual=contextualIntentV21(context,interpretIntent(context));
 const intent=contextual.intent;
 if(contextual.needsIntentReview||(context.singing&&intent.exclude.includes('singing')))return {...no,intentReviewNeeded:true};
 blockedKernels=[...new Set([...blockedKernels,...contextual.blockedKernels])];
 const picks=retrieveEducation({intent,profile,edits,blockedKernels,singing:context.singing});
 // Generalized play only, not the case-study prompts, visuals, IDs or artists.
 // An observed production is evidence of one execution, not a portable model benchmark.
 const nightclub=!context.singing&&context.engine==='minimax'&&/(?:nightclub|night club|listening salon|club interior)/i.test(String(context.brief||''))
  &&intent.weights.group&&(intent.weights.entrance||intent.weights.tracking||intent.weights.reveal)&&!intent.locks.includes('cast')&&!blockedKernels.includes('ensemble')
  &&!intent.exclude.includes('group')&&!intent.weights.solo;
 const crowdScope=Boolean(context.sequence?.backgroundBeatsMissing?.length&&context.hasRequestedExtras&&intent.weights.group&&!intent.locks.includes('cast')&&!blockedKernels.includes('ensemble'));
 if(!picks.length&&!contextual.executionNotes.length)return no;
 const proposed=picks.map(x=>x.card.id),meta={intentFingerprint:intent.fingerprint,modelEndpoint:profile.endpoint,locks:intent.locks,genreSignals:intent.genreSignals,...(contextual.contextApplied?{contextualContinuity:true}:{})};
 if(mode!=='apply')return {...no,...meta,proposedRecipeIds:proposed};
 const notes=[...contextual.executionNotes,...picks.map(x=>'- '+x.card.instruction)];
 if(nightclub)notes.push('- Observed club coverage pattern: reach the approved mark once, preserve geography on the next cut, and let established background actions continue independently. Do not add new coverage or another entrance.');
 else if(crowdScope)notes.push('- For the existing background roles only, continue their already-directed ambient task and stagger reactions to the established cue. Do not invent a person, prop, or plot beat.');
 const approvedChange=context.contextV21?.intentionalChange||context.contextV21?.plannedChange?.length;
 const scopedLocks=contextual.contextApplied&&intent.locks.some(x=>['cast','camera','singing'].includes(x));
 const anchor=approvedChange||scopedLocks?'':profile.anchor+'\n';
 const result=base+'\n\nExecution notes only (never override the approved brief, reference, visual mode or timeline):\n'+anchor+notes.join('\n');
 if(result.length>5000)return {...no,...meta,proposedRecipeIds:proposed};
 return {...no,...meta,prompt:result,recipeIds:proposed,proposedRecipeIds:proposed};
}

// Build a linked production map from the existing approved shots. Never add
// a person, scene, action, transition, frame, or external work to the ledger.
export function productionMap(job){
 const clips=job?.clips,scenes=[];
 if(!Array.isArray(clips)||!clips.length||clips.length>72)return null;
 let at=0,prev=null,previousAction=null;
 for(let i=0;i<clips.length;i++){
  const c=clips[i],d=c?.durationSeconds,b=c?.intelligence?.blocking;
  if(c.number!==i+1||!Number.isFinite(d)||d<=0||Math.abs(c.startSeconds-at)>.001)return null;
  const origExtras=Array.isArray(b?.extras)?b.extras.slice(0,12):[],gaps=[];
  for(let j=0;j<origExtras.length;j++){
   const e=origExtras[j];
   const hasTask=Boolean(e?.activity||e?.task||e?.action||e?.ongoing||e?.behavior||e?.baseAction);
   if(!hasTask||!e?.trigger||!(e?.reaction||e?.response))gaps.push(j+1);
  }
  const normalizedAction=String(b?.body??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const resetRisk=!!(prev&&normalizedAction.length>=20&&normalizedAction===previousAction
    &&!c.continuation&&!c.frameContinuation&&b?.carryAction!==true);
  const declared=c?.intelligence?.directing?.phase;
  const phase=Object.hasOwn(phaseSignals,declared)?declared:i===0?'setup':i===clips.length-1?'consequence':i>=Math.ceil((clips.length-1)*.65)?'choice':'pressure';
  scenes.push({number:c.number,startsAt:at,endsAt:at+d,phase,intentionalCut:!prev||(!c.continuation&&!c.frameContinuation&&b?.carryAction!==true),
   continuityFrom:prev&&(b?.carryAction===true||c.continuation||c.frameContinuation)?prev.number:null,
   visualVocal:c?.intelligence?.singing===true,existingBackgroundCount:origExtras.length,backgroundBeatsMissing:gaps,resetRisk,
   backgroundCues:origExtras.map((e,n)=>({slot:n+1,alreadyDirected:gaps.includes(n+1)===false,
    fallbackCue:gaps.includes(n+1)?'continue-existing-task-react-only-to-established-cue':null})),
   coverageFingerprint:sha(JSON.stringify([b?.body??null,b?.start??null,b?.finish??null,c?.intelligence?.cinematography??null]))});
  at+=d;prev=c;previousAction=normalizedAction;
 }
 if(!Number.isFinite(job.durationSeconds)||Math.abs(at-job.durationSeconds)>.001)return null;
 return {version:2,shots:scenes};
}
