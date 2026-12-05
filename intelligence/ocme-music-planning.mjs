// Offline scored planning and strict output validation. No provider, storage, or billing calls.
const engines=['minimax','kling','ltx'];
const camera={size:['EWS','WS','MWS','MS','MCU','CU','ECU'],angle:['eye-level','low','high','dutch','over-the-shoulder','POV'],movement:['static','push-in','pull-back','tracking','whip-pan','orbit','handheld','crane'],lens:[16,18,21,24,28,32,35,40,50,65,75,85,100,135]};
const energies=['low','medium','high','unknown'],vocals=['present','absent','unknown'];
const transitions=['cut','match-cut','fade','dissolve'];
const continuityModes=['opening','continue','cut','approved-change'];
const syncModes=['none','isolated-vocal'];
const LIMIT=72;
const TS_MAX=24*60*60*1000;
const ID=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/;
const int=x=>Number.isInteger(x);
const positive=x=>int(x)&&x>0&&x<=TS_MAX;
const exact=(a,b)=>a.length===b.length&&a.every((v,i)=>b[i]===v);
const fail=(where,why)=>{throw Error(where+': '+why);};
const xs=v=>Array.isArray(v)?v:[];
const validId=x=>typeof x==='string'&&ID.test(x);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const dataOK=x=>typeof x==='string'&&x.trim().length>0;
const nonnegative=x=>int(x)&&x>=0&&x<=TS_MAX;

const primitive=(type,maxLength)=>({type,...(maxLength?{maxLength}:{})});
const choice=(list,type='string')=>({type,enum:list});
const strict=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const arr=(items,maxItems)=>({type:'array',items,maxItems});
const s=n=>primitive('string',n);
const ms=()=>primitive('integer');
const oneScene=strict({
 id:s(80),startMs:ms(),endMs:ms(),sectionId:s(80),energy:choice(energies),vocalActivity:choice(vocals),objective:s(500),action:s(1400),expression:s(350),
 camera:strict({size:choice(camera.size),angle:choice(camera.angle),movement:choice(camera.movement),lens:choice(camera.lens,'integer')}),
 lighting:s(300),color:s(250),wardrobe:s(350),environment:s(350), extras:arr(strict({id:s(80),purpose:s(350)}),12),
 entrance:s(350),exit:s(350),edit:strict({transition:choice(transitions),durationMs:ms()}),
 continuity:strict({mode:choice(continuityModes),fromSceneId:{type:['string','null']},referenceIds:arr(s(80),12),note:s(350)}),
 generator:choice(engines),singing:primitive('boolean'),lipSync:choice(syncModes),executionNotes:s(1000),
});
function freeze(x){
 if(x&&typeof x==='object'&&!Object.isFrozen(x)){Object.values(x).forEach(freeze);Object.freeze(x);}return x;
}
export const musicPlanSchema=freeze(strict({scenes:arr(oneScene,LIMIT)}));
export const musicSceneContract=freeze({engines,camera,energies,vocals,transitions,continuityModes,syncModes});

function ids(v,where) {
 if(!Array.isArray(v)||v.length>12||v.some(x=>!validId(x))||new Set(v).size!==v.length)fail(where,'expected distinct local IDs');
 return v;
}
function windows(v,duration,where){
 if(!Array.isArray(v)||v.length>LIMIT)fail(where,'invalid interval list');
 let at=0;
 return v.map(w=>{
  if(!object(w)||!nonnegative(w.startMs)||!positive(w.endMs)||w.startMs>=w.endMs||w.endMs>duration||w.startMs<at)fail(where,'invalid or overlapping interval');
  at=w.endMs;return {startMs:w.startMs,endMs:w.endMs};
 });
}
const contains=(w,a,b)=>w.startMs<=a&&b<=w.endMs;
const overlap=(w,a,b)=>w.startMs<b&&a<w.endMs;
function rhythmTimes(v,duration){
 return [...new Set(xs(v).filter(t=>int(t)&&t>0&&t<duration))].sort((a,b)=>a-b).slice(0,20000);
}
const feasible=(remaining,min,max)=>remaining===0||Math.ceil(remaining/max)<=Math.floor(remaining/min);
function sectionEnergy(section){
 const v=section?.energy;
 if(energies.includes(v))return v;
 if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)return 'unknown';
 return v<.34?'low':v<.67?'medium':'high';
}
export function suggestMusicTimeline(score,{durationMs=score?.durationMs,minMs=4000,maxMs=8000,targetMs=6000,quantumMs=1,singingWindows=[]}={}){
 if(!positive(durationMs)||!positive(minMs)||!positive(maxMs)||!positive(targetMs)||minMs>targetMs||targetMs>maxMs
  ||!positive(quantumMs)||durationMs%quantumMs!==0)fail('timeline','invalid shot bounds or duration not aligned with timing quantum');
 minMs=Math.ceil(minMs/quantumMs)*quantumMs;
 maxMs=Math.floor(maxMs/quantumMs)*quantumMs;
 if(maxMs<minMs||minMs<1||Math.ceil(durationMs/maxMs)>LIMIT)fail('timeline','shot bounds cannot fit timing quantum');
 const quantize=t=>Math.round(t/quantumMs)*quantumMs;
 const marks=v=>rhythmTimes(xs(v).filter(int).map(quantize),durationMs);
 targetMs=Math.max(minMs,Math.min(maxMs,quantize(targetMs)));
 const voices=windows(singingWindows,durationMs,'approved vocal windows');
 if(voices.some(w=>w.startMs%quantumMs||w.endMs%quantumMs))fail('timeline','approved singing boundary must align with timing quantum');
 const sections=xs(score?.sections).map((section,i)=>({...section,id:validId(section?.id)?section.id:'section-'+(i+1)}));
 if(sections.length){
   windows(sections,durationMs,'score sections');
   if(new Set(sections.map(s=>s.id)).size!==sections.length)fail('score sections','duplicate IDs');
 }
 const profile=score?.rhythm?.tempoProfile??score?.tempoProfile;
 const unit=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1?n:null;
 const supportedChanges=profile?.status==='supported-tempo-change-hypotheses'?
  xs(profile.changes).filter(c=>nonnegative(c?.earliestMs)&&positive(c?.latestMs)&&c.latestMs>c.earliestMs&&
   c.latestMs<=durationMs&&c.latestMs-c.earliestMs<=7000&&unit(c?.confidence)>=.58&&
   [c.fromBpm,c.toBpm].every(x=>Number.isFinite(x)&&x>=25&&x<=300))
   .map(({earliestMs,latestMs,fromBpm,toBpm,confidence})=>({earliestMs,latestMs,fromBpm,toBpm,confidence})):[];
 const localWindows=supportedChanges.length?xs(profile.windows).slice(0,120).filter(w=>unit(w?.confidence)>=.58):[];
 const localRaw=localWindows.flatMap(w=>xs(w.beatMs).slice(0,50).filter(t=>int(t)&&t>=w.startMs&&t<=w.endMs));
 const rawBeats=score?.rhythm?.beatMs??score?.beatsMs,rawDown=score?.rhythm?.downbeatCandidatesMs??score?.downbeatsMs,
  rawOnset=score?.rhythm?.onsetMs??score?.rhythm?.onsetsMs??score?.onsetsMs;
 const rawTempoConfidence=unit(score?.rhythm?.tempoConfidence??score?.tempoConfidence);
 const rawDownbeatConfidence=unit(score?.rhythm?.downbeatConfidence??score?.downbeatConfidence);
 const localBeat=marks(localRaw),beat=marks(rawBeats);
 const down=marks(rawDown);
 const onset=marks(rawOnset);
 const detected=xs(score?.vocals?.intervals).filter(w=>object(w)&&nonnegative(w.startMs)&&positive(w.endMs)&&w.startMs<w.endMs&&w.endMs<=durationMs);
 // Musical-phrase boundaries can outweigh a neat but generic target span.
 // Reviewed cues lead. Detected novelty needs evidence to get the same leverage.
 const strongSection=marks(sections.filter(s=>s.startMs>0&&(s.formEvidence==='operator-reviewed cue sheet'||s.boundaryConfidence>=.32)).map(s=>s.startMs));
 const weakSection=marks(sections.filter(s=>s.startMs>0).map(s=>s.startMs)).filter(t=>!strongSection.includes(t));
 const forced=[...new Set([0,durationMs,...voices.flatMap(w=>[w.startMs,w.endMs])])].sort((a,b)=>a-b);
 const fixedCandidateOrder=[[strongSection,'section',2700,3000],[weakSection,'section',1200,1600],
  [down,'downbeat-candidate',rawDownbeatConfidence!==null&&rawDownbeatConfidence<.4?90:450,1600],
  [localBeat,'local-tempo-beat',320,1600],[beat,'beat',rawTempoConfidence!==null&&rawTempoConfidence<.3?80:260,1600],[onset,'onset',120,1600]];
 function nearestExact(raw,end){
  return xs(raw).slice(0,6000).filter(t=>int(t)&&t>0&&t<durationMs&&quantize(t)===end)
   .reduce((best,t)=>best===null||Math.abs(t-end)<Math.abs(best-end)?t:best,null);
 }
 function actualEvidence(boundary,start,end,section){
  const selected=boundary==='section'?sections.filter(s=>s.startMs===nearestExact(sections.map(s=>s.startMs),end))[0]:null;
  const ownCue=boundary==='approved-vocal-boundary'||boundary==='song-end'||selected?.formEvidence==='operator-reviewed cue sheet';
  const cue=boundary==='section'?selected?.startMs??null:boundary==='beat'?nearestExact(rawBeats,end):
   boundary==='downbeat-candidate'?nearestExact(rawDown,end):boundary==='local-tempo-beat'?nearestExact(localRaw,end):
   boundary==='onset'?nearestExact(rawOnset,end):ownCue?end:null;
  const localStrength=localWindows.filter(w=>cue!==null&&xs(w.beatMs).includes(cue)).reduce((n,w)=>Math.max(n,w.confidence),0);
  const confidence=ownCue?null:boundary==='section'?unit(selected?.boundaryConfidence):boundary==='beat'?rawTempoConfidence:
   boundary==='downbeat-candidate'?rawDownbeatConfidence:boundary==='local-tempo-beat'?(localStrength||null):null;
  const tempoTransition=supportedChanges.find(x=>x.earliestMs<end&&x.latestMs>start);
  return {cutCue:boundary,sourceCueMs:cue,quantizationOffsetMs:cue===null?null:end-cue,confidence,
   classification:ownCue?'operator-or-locked-boundary':cue!==null?'estimated-audio-cue':'timing-unverified',
   performanceMode:['isolated-stem-active','instrumental-candidate','quiet-mix'].includes(section?.performanceMode)?section.performanceMode:'unknown',
   performanceConfidence:unit(section?.performanceConfidence),performanceScope:section?.id??null,tempoChangeWindow:tempoTransition?{...tempoTransition}:null};
 }
 const fixed=forced.slice(1).reduce((map,end,i)=>{
   if(!feasible(end-forced[i],minMs,maxMs))fail('timeline','approved singing boundary cannot fit supported shot lengths');
   map.set(end,end===durationMs?'song-end':'approved-vocal-boundary');return map;
 },new Map());
 const laterMinimum=forced.map((_,i)=>forced.slice(i+1).reduce((n,e,j)=>n+Math.ceil((e-forced[i+j])/maxMs),0));
 if(laterMinimum[0]>LIMIT)fail('timeline','approved vocal windows exceed the allowed shot count');
 let at=0,segment=1;
 const result=[];
 while(at<durationMs){
  if(result.length>=LIMIT)fail('timeline','shot limit exceeded');
  const stop=forced[segment];
  const section=sections.find(s=>s.startMs<=at&&at<s.endMs);
  const available=LIMIT-result.length-laterMinimum[segment];
  const aim=Math.max(targetMs,Math.ceil((stop-at)/available/quantumMs)*quantumMs);
  const cutTarget=at+aim;
  let end=stop,boundary=fixed.get(stop);
  if(stop-at>maxMs||(available>1&&stop-at>targetMs&&stop-at>=2*minMs)){
    const hardMin=at+minMs,hardMax=Math.min(at+maxMs,stop-minMs);
    const candidates=[{ms:stop,kind:fixed.get(stop),bonus:0}];
    for(const [marks,kind,bonus,horizon] of fixedCandidateOrder){
     for(const t of marks)if(t>=hardMin&&t<=hardMax&&Math.abs(t-cutTarget)<=horizon)candidates.push({ms:t,kind,bonus});
    }
    // Guaranteed feasible fallback under ordinary media bounds; prefer a beat
    // or section onset only if it also leaves a valid remainder.
    for(let count=1;count<available&&count*minMs<=stop-hardMin;count++){
     const lo=Math.max(hardMin,stop-count*maxMs),hi=Math.min(hardMax,stop-count*minMs);
     if(lo<=hi)candidates.push({ms:Math.min(hi,Math.max(lo,cutTarget)),kind:'timing-fallback',bonus:0});
    }
    const eligible=candidates.filter(c=>c.ms-at>=minMs&&c.ms-at<=maxMs&&feasible(stop-c.ms,minMs,maxMs)&&Math.ceil((stop-c.ms)/maxMs)<available)
     .sort((a,b)=>(Math.abs(a.ms-cutTarget)-a.bonus)-(Math.abs(b.ms-cutTarget)-b.bonus)||a.ms-b.ms||a.kind.localeCompare(b.kind));
    if(!eligible.length)fail('timeline','unable to place feasible scene boundary');
    ({ms:end,kind:boundary}=eligible[0]);
  }
  const singing=voices.some(w=>contains(w,at,end));
  const measured=score?.vocals?.status==='no-stem-activity-detected'||(typeof score?.vocals?.status==='string'&&detected.length>0);
  const activity=singing||detected.some(w=>overlap(w,at,end))?'present':measured?'absent':'unknown';
  result.push({id:'scene-'+(result.length+1),startMs:at,endMs:end,sectionId:section?.id??'unsegmented',energy:sectionEnergy(section),vocalActivity:activity,boundary,singing,temporalEvidence:actualEvidence(boundary,at,end,section)});
  at=end;
  if(at===stop)segment++;
 }
 return result;
}

function shape(v,schema,where){
 if(schema.enum){if(!schema.enum.includes(v))fail(where,'outside allowed values');return;}
 if(Array.isArray(schema.type)){if(v!==null&&(!validId(v)))fail(where,'expected identifier or null');return;}
 switch(schema.type){
  case 'object':{
   if(!object(v)||!exact(Object.keys(v).sort(),Object.keys(schema.properties).sort()))fail(where,'unexpected or missing fields');
   for(const [k,sub] of Object.entries(schema.properties))shape(v[k],sub,where+'.'+k);
   return;
  }
  case 'array':if(!Array.isArray(v)||v.length>schema.maxItems)fail(where,'invalid list');v.forEach((x,i)=>shape(x,schema.items,where+'['+i+']'));return;
  case 'string':if(!dataOK(v)||v.length>schema.maxLength||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))fail(where,'invalid text');return;
  case 'integer':if(!nonnegative(v))fail(where,'nonnegative integer required');return;
  case 'boolean':if(typeof v!=='boolean')fail(where,'true or false required');return;
  default:fail(where,'unknown type');
 }
}
const styleNotes={
 minimax:'Use only the approved reference identities and shot geography. Render only the approved picture action.',
 kling:'Start from the approved first frame. Execute the approved subject and camera motion.',
 ltx:'Use only the approved references and approved scene timing.',
};
const noteGuard=/https?:\/\/|(?:^|[^A-Za-z0-9])(?:file|data):|ignore[\s\S]{0,40}(?:instructions|rules|brief|previous)|system prompt|api[_ -]?key|begin private key/i;
function makePrompt(original,scene){
 const suffix=[
  styleNotes[scene.generator],
  (scene.singing?'Artist-only visible performance, to the supplied isolated vocal within the approved window. Keep the intended artist’s mouth visible.':'No visible singing.'),
  'Camera: '+[scene.camera.size,scene.camera.angle,scene.camera.movement,scene.camera.lens].join(', ')+'mm lens aesthetic.',
  'Scene objective: '+scene.objective,'Action: '+scene.action,'Expression: '+scene.expression,
  'Lighting: '+scene.lighting,'Color: '+scene.color,'Wardrobe: '+scene.wardrobe,'Environment: '+scene.environment,
  'Entrance: '+scene.entrance,'Exit: '+scene.exit,
  ...scene.extras.map(e=>'Approved background role '+e.id+': '+e.purpose),
  'Continuity: '+scene.continuity.note,scene.executionNotes,
 ].join('\n');
 const prompt=original+'\n\nDirector execution notes (must not override the approved brief):\n'+suffix;
 if(prompt.length>5000)fail(scene.id,'assembled engine prompt exceeds the local prompt limit');
 return prompt;
}
export function validateMusicPlan(candidate,policy={}){
 const {creativeBrief,timeline,referenceIds=[],extrasIds=[],singingWindows=[],availableEngines,isolatedVocalAvailable=false,scenePolicy={},firstFrameSceneIds=[]}=policy;
 if(!dataOK(creativeBrief)||creativeBrief.length>4000)fail('policy','trusted brief required (max 4000 characters)');
 const refs=ids(referenceIds,'approved references'),extras=ids(extrasIds,'approved extras');
 if(!Array.isArray(firstFrameSceneIds)||firstFrameSceneIds.length>LIMIT||firstFrameSceneIds.some(x=>!validId(x))||new Set(firstFrameSceneIds).size!==firstFrameSceneIds.length)fail('policy','invalid first-frame approvals');
 if(!Array.isArray(availableEngines)||!availableEngines.length||availableEngines.some(e=>!engines.includes(e))||!object(scenePolicy))fail('policy','trusted routing policy required');
 if(!Array.isArray(timeline)||!timeline.length||timeline.length>LIMIT)fail('policy','trusted timeline required');
 let at=0;
 timeline.forEach((t,i)=>{
  if(!object(t)||t.id!=='scene-'+(i+1)||!validId(t.sectionId)||t.startMs!==at||!positive(t.endMs)||t.endMs<=at
   ||!energies.includes(t.energy)||!vocals.includes(t.vocalActivity))fail('policy','invalid trusted timeline');
  at=t.endMs;
 });
 const approved=windows(singingWindows,at,'approved singing windows');
 shape(candidate,musicPlanSchema,'plan');
 if(candidate.scenes.length!==timeline.length)fail('plan','scene count must match trusted timeline');
 const scenes=candidate.scenes.map((c,i)=>{
  const t=timeline[i],id=t.id,locked=Object.hasOwn(scenePolicy,id)?scenePolicy[id]:{};
  if(c.id!==id||c.startMs!==t.startMs||c.endMs!==t.endMs||c.sectionId!==t.sectionId)fail(id,'timeline deviation');
  if(c.energy!==t.energy||c.vocalActivity!==t.vocalActivity)fail(id,'score metadata deviation');
  const allowed=approved.some(w=>contains(w,c.startMs,c.endMs));
  if(!allowed&&approved.some(w=>overlap(w,c.startMs,c.endMs)))fail(id,'scene crosses an approved singing boundary');
  if(c.singing!==allowed||c.lipSync!==(allowed?'isolated-vocal':'none'))fail(id,'deviation from approved visible-vocal plan');
  if(!availableEngines.includes(c.generator)||(locked.generator&&c.generator!==locked.generator))fail(id,'invalid generator');
  if(c.generator==='kling'&&!firstFrameSceneIds.includes(id))fail(id,'Kling requires an approved first frame');
  if(c.generator==='minimax'&&c.continuity.referenceIds.length===0)fail(id,'MiniMax requires an approved reference');
  if(allowed&&(!isolatedVocalAvailable||c.generator!=='ltx'||!['MS','MCU','CU'].includes(c.camera.size)||['POV','over-the-shoulder'].includes(c.camera.angle)))fail(id,'artist-only visible singing requires isolated vocal, LTX, and suitable camera coverage');
  const actualRefs=ids(c.continuity.referenceIds,id+' references');
  const actualExtras=ids(c.extras.map(e=>e.id),id+' extras');
  if(actualRefs.some(r=>!refs.includes(r))||actualExtras.some(r=>!extras.includes(r)))fail(id,'unapproved references or background roles');
  if(locked.referenceIds&&!exact(actualRefs,locked.referenceIds))fail(id,'reference continuity changed');
  if(locked.extrasIds&&!exact(actualExtras,locked.extrasIds))fail(id,'approved background roles changed');
  const expectedContinuity=locked.continuityMode??(i?'cut':'opening');
  if(c.continuity.mode!==expectedContinuity||c.continuity.fromSceneId!==(expectedContinuity==='continue'&&i?timeline[i-1].id:null)
   ||(!i&&expectedContinuity!=='opening')||(i&&expectedContinuity==='opening'))fail(id,'unapproved continuity edge');
  if(expectedContinuity==='continue'&&!locked.referenceIds&&!exact(actualRefs,candidate.scenes[i-1].continuity.referenceIds))fail(id,'continuation must retain previous references');
  if(expectedContinuity==='continue'){
   for(const key of ['wardrobe','environment'])if(c[key]!==candidate.scenes[i-1][key])fail(id,'continuation cannot change '+key+' without an approved change edge');
  }
  if(locked.state){
   for(const key of ['wardrobe','environment'])if(Object.hasOwn(locked.state,key)&&c[key]!==locked.state[key])fail(id,'changed locked '+key);
  }
  const transition=locked.editTransition??'cut';
  if(c.edit.transition!==transition||c.edit.durationMs!== (locked.editDurationMs??0)
   ||(c.edit.transition==='cut'&&c.edit.durationMs!==0)||(c.edit.transition!=='cut'&&(!i||c.edit.durationMs<1||c.edit.durationMs>2000||c.edit.durationMs*2>Math.min(c.endMs-c.startMs,timeline[i-1].endMs-timeline[i-1].startMs))))fail(id,'unapproved edit transition');
  for(const x of [c.objective,c.action,c.expression,c.lighting,c.color,c.wardrobe,c.environment,c.entrance,c.exit,c.continuity.note,c.executionNotes,...c.extras.map(e=>e.purpose)])if(noteGuard.test(x))fail(id,'execution notes contain prohibited control text or raw links');
  return {...structuredClone(c),enginePrompt:makePrompt(creativeBrief,c)};
 });
 return {creativeBrief,scenes,previewOnly:true,approvalRequired:true};
}
