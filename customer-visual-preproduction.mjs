import {filmProductionDecisions,filmTargetedCorrections} from './intelligence/oacaa/film-production-decisions.mjs';
import {scopedFilmCraft} from './intelligence/oacaa/film-ocme-context.mjs';
import {getApprovedBackgroundCue} from './intelligence/oacaa/environment.mjs';
import {createHash} from 'node:crypto';
import {buildVisualBibles} from './intelligence/visual-bibles.mjs';
import {planBlocking} from './intelligence/visual-blocking.mjs';
import {getVisualMemory} from './intelligence/visual-memory.mjs';
import {musicSceneContract} from './intelligence/ocme-music-planning.mjs';
import {interpretIntent} from './intelligence/ocme-v2/director.mjs';

const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const options=['canon','layout','reviews','cameraByShot','protectedShotIds'];
const technicalNote={
 minimax:'Carry only the selected owned reference identities and approved geography; stage action and camera movement separately.',
 kling:'Hold the approved start frame composition and directional axis. Animate only the staged first action.',
 ltx:'Only the lead performs to the existing isolated vocal. Protect readable mouth framing; do not animate extras to the vocal.',
};
const frameDefaults={opening:{actors:[],lightKey:null,cameraSide:'unknown'},closing:{actors:[],lightKey:null,cameraSide:'unknown'}};
const issue=(code,shotId,severity='review')=>({code,shotId,severity});
const rows=(x,n)=>Array.isArray(x)?x.slice(0,n):[];
const localId=x=>typeof x==='string'&&/^[\w-]{1,64}$/.test(x);
const xy=x=>Array.isArray(x)&&x.length===2&&x.every(n=>Number.isFinite(n)&&Math.abs(n)<=10000);
const pointAt=(a,t)=>{
 const fraction=Math.max(0,Math.min(1,(t-a.phase)/(a.until-a.phase)));
 return a.start.map((n,i)=>n+(a.end[i]-n)*fraction);
};
function minimumGap(a,b,lo,hi){
 const clocks=[...new Set([lo,hi,a.phase,a.until,b.phase,b.until].filter(t=>t>=lo&&t<=hi))].sort((x,y)=>x-y);
 let minimum=Infinity;
 for(let i=1;i<clocks.length;i++){
  const left=clocks[i-1],right=clocks[i], a0=pointAt(a,left),a1=pointAt(a,right),b0=pointAt(b,left),b1=pointAt(b,right);
  const d=a0.map((n,j)=>n-b0[j]),v=a1.map((n,j)=>n-b1[j]-d[j]);
  const len=v[0]**2+v[1]**2;
  const t=len?Math.max(0,Math.min(1,-(d[0]*v[0]+d[1]*v[1])/len)):0;
  minimum=Math.min(minimum,Math.hypot(d[0]+t*v[0],d[1]+t*v[1]));
 }
 return minimum;
}
const interactionModes=['exchange-look','acknowledge','hand-off','approved-contact'];
const contactMode=m=>m==='hand-off'||m==='approved-contact';
const cueNames={'exchange-look':'Exchange the approved eyeline','acknowledge':'Acknowledge the other approved actor',
 'hand-off':'Carry out the approved object hand-off','approved-contact':'Make only the approved brief contact'};
const pointText=p=>p.map(v=>Number(v.toFixed(2))).join(', ');
const objectGap=(p,r)=>Array.isArray(r)&&r.length===4&&xy(r.slice(0,2))&&xy(r.slice(2))&&r[0]<r[2]&&r[1]<r[3]?
 Math.hypot(Math.max(r[0]-p[0],p[0]-r[2],0),Math.max(r[1]-p[1],p[1]-r[3],0)):Infinity;
function enhancedBlocking(packet,layout,bible,checked,cameras,protectedIds){
 const shots=new Map(),issues=[];
 const entries=rows(layout?.shots,300),cast=rows(layout?.cast,100);
 const roleFor=(id,canonical)=>canonical?.cast.find(a=>a.characterId===id)?.role??cast.find(a=>a?.id===id)?.role??null;
 for(const [i,s] of packet.scenes.entries()){
  const rawShots=entries.filter(r=>r?.id===s.id), c=rawShots.length===1?rawShots[0]:null;
  const room=rows(layout?.rooms,64).find(r=>r?.id===c?.environmentId), lock=s.policy;
  const blocking=checked.shots.find(x=>x.id===s.id), canonical=bible.shots.find(x=>x.id===s.id), length=s.endMs-s.startMs;
  const p=i?packet.scenes[i-1]:null, prior=shots.get(p?.id), continues=lock.continuityMode==='continue';
  const add=(code,severity='review')=>{if(!issues.some(x=>x.code===code&&x.shotId===s.id))issues.push(issue(code,s.id,severity));};
  const castSet=new Set([...lock.extrasIds,...(canonical?.cast??[]).filter(r=>r.role!=='background').map(r=>r.characterId)]);
  const profiles=new Map(), marks=new Map(), interactionCues=[], interactionResponses=new Map();
  const blockIssues=checked.issues.filter(x=>x.shotId===s.id&&x.severity==='block');
  if(c?.actors?.length>60||c?.interactionCues?.length>12)add('blocking-coverage-limit-exceeded','block');
  for(const a of rows(c?.actors,60)){
   if(!localId(a?.id)||!castSet.has(a.id)||marks.has(a.id))continue;
   const role=roleFor(a.id,canonical), hasTimedPhase=Number.isSafeInteger(a.phaseMs)&&a.phaseMs>=0&&a.phaseMs<length;
   const phase=hasTimedPhase?a.phaseMs:0, until=a.actionEndMs??length;
   if(a.actionEndMs!==undefined&&(!Number.isSafeInteger(until)||until<=phase||until>length)){
    add('actor-action-window-outside-shot','block');continue;
   }
   if(xy(a.start)&&xy(a.end))marks.set(a.id,{id:a.id,role,start:a.start,end:a.end,phase,until,portalIn:localId(a.enter)?a.enter:null,portalOut:localId(a.exit)?a.exit:null,
    contact:rows(a.approvedActorContacts,20),objectContacts:rows(a.approvedObjectContacts,20)});
   if(role!=='background'||!lock.extrasIds.includes(a.id))continue;
   const cue=getApprovedBackgroundCue(layout,s.id,a.id);
   if(!cue||!hasTimedPhase){add('background-role-lacks-approved-independent-direction','block');continue;}
   const phaseNote=a.actionEndMs!==undefined?'Finish by '+until+' ms.':'';
   profiles.set(a.id,{id:a.id,direction:[cue,phaseNote].filter(Boolean).join(' '),phaseMs:phase,
    actionEndMs:until,pathVerifiedByPlan:marks.has(a.id)&&blockIssues.length===0});
  }
  for(const id of lock.extrasIds)if(!profiles.has(id))add('background-role-lacks-approved-independent-direction','block');
  const contact=new Map(),cueIds=new Set();
  const provided=c?.interactionCues;
  if(provided!==undefined&&!Array.isArray(provided))add('invalid-approved-interaction-cue','block');
  for(const q of rows(provided,12)){
   const a=marks.get(q?.actorId),b=marks.get(q?.partnerId),object=rows(room?.objects,90).find(x=>x?.id===q?.objectId);
   if(!plain(q)||Object.keys(q).some(k=>!['id','actorId','partnerId','kind','atMs','responseMs','objectId'].includes(k))||
      !localId(q.id)||cueIds.has(q.id)||!a||!b||a===b||!interactionModes.includes(q.kind)||
      !Number.isSafeInteger(q.atMs)||!Number.isSafeInteger(q.responseMs)||q.atMs<a.phase||q.atMs>a.until||q.atMs>=length||
      q.responseMs<=q.atMs||q.responseMs<b.phase||q.responseMs>b.until||q.responseMs>=length||q.responseMs-q.atMs>1500||
      (q.kind!=='hand-off'&&q.objectId!==undefined)||
      (q.kind==='hand-off'&&(!localId(q.objectId)||!object||
       !a.objectContacts.includes(q.objectId)||!b.objectContacts.includes(q.objectId)))){
    add('invalid-approved-interaction-cue','block');continue;
   }
   const windowStart=Math.max(0,q.atMs-120),windowEnd=Math.min(length,q.responseMs+180);
   const pair=[a.id,b.id].sort().join(':');
   if(contactMode(q.kind)){
    const distance=minimumGap(a,b,q.atMs,q.responseMs);
    if(!a.contact.includes(b.id)||!b.contact.includes(a.id)||distance>1.25||
       (q.kind==='hand-off'&&Math.max(objectGap(pointAt(a,q.atMs),object.rect),objectGap(pointAt(b,q.responseMs),object.rect))>1.25)||
       (contact.get(pair)??[]).some(x=>windowStart<x.end&&windowEnd>x.start)){
     add('approved-contact-geography-or-authorization-mismatch','block');continue;
    }
    if(!contact.has(pair))contact.set(pair,[]);
    contact.get(pair).push({start:windowStart,end:windowEnd});
   }
   cueIds.add(q.id);
   interactionCues.push({id:q.id,actorId:a.id,partnerId:b.id,kind:q.kind,atMs:q.atMs,responseMs:q.responseMs,
    ...(q.objectId?{objectId:q.objectId}:{})});
   for(const [id,line] of [[a.id,cueNames[q.kind]+' with '+b.id+' at '+q.atMs+' ms.'],[b.id,'Respond to '+a.id+' at '+q.responseMs+' ms.']])
    if(!interactionResponses.has(id))interactionResponses.set(id,line);
  }
  for(const [index,a] of [...marks.values()].entries())for(const b of [...marks.values()].slice(index+1)){
   const pair=[a.id,b.id].sort().join(':'), windows=contact.get(pair)??[];
   if(!windows.length&&a.contact.includes(b.id)&&b.contact.includes(a.id)){
    add('approved-contact-window-unreviewed');continue;
   }
   let last=0;
   for(const w of [...windows.sort((x,y)=>x.start-y.start),{start:length,end:length}]){
    if(w.start>last&&minimumGap(a,b,last,w.start)<0.45){
     add('timed-actor-path-conflict','block');break;
    }
    last=w.end;
   }
  }
  const lead=[...marks.values()].find(a=>a.role==='lead'), previousLead=prior?.lead;
  const leadMarks=lead?{actorId:lead.id,start:lead.start,end:lead.end,
   openProgress:blocking?.opening.actors.find(a=>a.actorId===lead.id)?.progress??null,
   closeProgress:blocking?.closing.actors.find(a=>a.actorId===lead.id)?.progress??null}:null;
  if(continues&&lead&&previousLead&&lead.id!==previousLead.actorId)add('continuation-lead-identity-changed','block');
  for(const row of profiles.values()){
   const staged=marks.get(row.id), reaction=interactionResponses.get(row.id);
   if(issues.some(q=>q.shotId===s.id&&q.severity==='block'))row.pathVerifiedByPlan=false;
   const path=staged&&row.pathVerifiedByPlan?'Path '+pointText(staged.start)+' to '+pointText(staged.end)+'.':'';
   row.direction=[row.direction,reaction,path].filter(Boolean).join(' ').slice(0,350);
  }
  const parent=continues?p?.id??null:null, axis=blocking?.opening?.cameraSide??null;
  const coverage=protectedIds.includes(s.id)||cameras[s.id]?'approved-camera-lock':s.singing?'isolated-artist':
   continues&&axis&&axis!=='neutral'?'continue-same-axis':interactionCues.length?'establish-approved-interaction':
   lock.extrasIds.length?'establish-ensemble-geography':i===0?'establish-approved-geography':'approved-subject-coverage';
  const continuation=parent&&lead&&previousLead&&lead.id===previousLead.actorId&&blocking?.roomBounds&&
   blockIssues.length===0?'approved-marks-across-cut':parent?'continuation-needs-floor-mark-review':'no-continuation-edge';
  shots.set(s.id,{coverage,continuation,continuesFrom:parent,axis,lead:leadMarks,roles:[...profiles.values()],interactions:interactionCues,
   evidence:'operator-marks-and-2d-timing-plan',renderMeasured:false,generationAllowed:false});
 }
 return {shots,issues};
}

function checkCameras(pilot,scenes){
 const cams=pilot.cameraByShot??{};
 if(!plain(cams)||Object.entries(cams).some(([id,cam])=>!scenes.some(s=>s.id===id)||!plain(cam)||
     Object.keys(cam).length!==4||Object.entries(musicSceneContract.camera).some(([k,v])=>!v.includes(cam[k]))))
  throw Error('Camera locks must use supported fields and an existing shot ID');
 if(pilot.protectedShotIds&&(!Array.isArray(pilot.protectedShotIds)||new Set(pilot.protectedShotIds).size!==pilot.protectedShotIds.length||
    pilot.protectedShotIds.some(id=>!scenes.some(s=>s.id===id))))throw Error('Protected storyboard IDs must match the music timeline');
 return cams;
}
function cameraFor(s,i,total,context,locked){
 if(locked)return locked;
 if(s.singing)return {size:s.energy==='high'?'MS':'MCU',angle:'eye-level',movement:'static',lens:50};
 const {intent,blocking,bible,direction}=context;
 const canMove=!intent.locks.includes('camera')&&!(intent.exclude??[]).includes('tracking')&&!intent.weights?.static;
 // Default to balanced coverage; do not invent a location or fitted reference.
 const featured=bible?.cast?.find(x=>x.role==='lead'), travel=direction?.lead?
  Math.hypot(direction.lead.start[0]-direction.lead.end[0],direction.lead.start[1]-direction.lead.end[1])>1:blocking?.opening.actors.some(a=>{
  const b=blocking.closing.actors.find(x=>x.actorId===a.actorId);
  return a.position&&b?.position&&Math.hypot(a.position[0]-b.position[0],a.position[1]-b.position[1])>1;
 });
 const stance=featured?.framing, wide=stance==='full-body'||(!stance&&(i===0||s.policy.extrasIds.length||travel));
 const dialogueWide=direction?.coverage==='establish-approved-interaction'&&!stance;
 const camera={size:wide||dialogueWide?'WS':stance==='close-up'?'MCU':i===total-1?'MCU':'MS',angle:'eye-level',movement:'static',lens:wide||dialogueWide?35:50};
 // Choose scale only when framing and floor marks allow it. In dialogue the
 // wide geography stays wide; supporting reaction coverage is only suggested
 // from explicitly approved cues and cast; no invented movement or people.
 if(total>=5&&i>0&&!stance&&!travel&&!dialogueWide&&!s.policy.extrasIds.length&&
    !intent.locks.includes('camera')&&!intent.weights?.static){
  if(i===total-1||s.energy==='low'&&i%3!==0){camera.size='CU';camera.lens=85;}
  else if(i%5===3&&(featured?.expression||intent.weights?.close)){camera.size='ECU';camera.lens=100;}
  else if(i%4===2){camera.size='MCU';camera.lens=65;}
 }

 if(canMove&&travel&&!intent.locks.includes('motion')&&(!direction||direction.lead&&direction.axis&&direction.coverage!=='establish-approved-interaction'))camera.movement='tracking';
 else if(canMove&&!wide&&s.energy==='high'&&intent.weights?.tracking)camera.movement='push-in';
 return camera;
}
function buildContext(packet,pilot,ocme,evidence,enhancedDirection,filmMemory){
 const {scenes,references,music,format,creativeBrief}=packet;
 const cameras=checkCameras(pilot,scenes);
 const bible=buildVisualBibles(scenes,references,pilot.canon);
 const blocking=planBlocking(scenes,pilot.layout);
 const genre=music.genreChosenByArtist??music.genreSuggestion??'';
 const intent=interpretIntent({brief:creativeBrief,genre,format});
 const sceneMemory=scenes.map(s=>{
  const task=s.singing?'performance':s.policy.extrasIds.length?'ensemble':s.policy.continuityMode==='continue'?'continuity':'narrative';
  const memory=getVisualMemory({ocme,engine:s.policy.generator,format,genre,task,shot:s,hasLayout:!!pilot.layout,hasCast:!!pilot.canon?.characters?.length});
  const modelRevision=ocme?.modelRevisionFor?.(s.policy.generator);
  let current=memory;
  if(modelRevision&&modelRevision!=='endpoint-label'&&evidence){
   const overlay=evidence.retrieve({engine:s.policy.generator,modelRevision,format,genre,task},
    {techniqueIds:memory.education.map(x=>x.id)});
   current={...memory,education:memory.education.filter(x=>!overlay.suppressedIds.includes(x.id)),evidenceOverlay:overlay};
  }
  return filmMemory?{...current,...scopedFilmCraft({filmMemory,genre:music.genreChosenByArtist,mode:packet.directionMode,
   context:current,locks:intent.locks??[],protectedShot:pilot.protectedShotIds?.includes(s.id)===true})}:current;
 });
 const protectedShotIds=pilot.protectedShotIds??[];
 const stage=enhancedDirection?enhancedBlocking(packet,pilot.layout,bible,blocking,cameras,protectedShotIds):null;
 return {bible,blocking,intent,cameras,sceneMemory,protectedShotIds,stage,...(enhancedDirection?{enhancedDirection:true,layout:pilot.layout}:{} )};
}
function filmDecisions(packet,context,s,i,nearest){
 const p=s.policy;
 const cue=nearest??Math.min(...[...packet.music.beatsMs,...packet.music.downbeatsMs,...packet.music.onsetsMs].map(t=>Math.abs(t-s.endMs)));
 return filmProductionDecisions({filmEvidence:context.sceneMemory[i]?.filmEvidence,locks:context.intent.locks??[],
  protectedShot:context.protectedShotIds.includes(s.id),continuing:p.continuityMode==='continue',leadSinging:s.singing,
  extrasIds:p.extrasIds,authorizedVocal:s.singing&&packet.music.vocalStatus==='analyzed-isolated-vocal',
  scoreCueDistanceMs:cue,scoreEnd:s.endMs===packet.music.durationMs,lockedCamera:!!context.cameras[s.id],
  referenceIds:p.referenceIds,approvedWardrobe:!!p.state?.wardrobe,approvedWorldGeometry:!!context.layout});
}
function propose(packet,context){
 const {scenes}=packet;
 return {scenes:scenes.map((s,i)=>{
  const p=s.policy,blocking=context.blocking.shots.find(x=>x.id===s.id),bible=context.bible.shots.find(x=>x.id===s.id);
  const direction=context.stage?.shots.get(s.id);
  const local={intent:context.intent,blocking,bible,direction}, carry=p.continuityMode==='continue', before=blocking?.opening.actors.some(a=>a.position), after=blocking?.closing.actors.some(a=>a.position);
  const cam=cameraFor(s,i,scenes.length,local,context.cameras[s.id]);
  // No plot, wardrobe, emotion or geography is manufactured when the brief or approved canon is not structured.
  // Exact creative requirements are carried in the validated prompt, verbatim.
  const emotions=bible?.cast?.find(x=>x.role==='lead')?.expression;
  const cue=s.boundary==='score-end'?'Preserve the end of the approved recording.':'Use the existing score cut; do not retime the recording.';
  const cleanGuidance=context.sceneMemory[i]?.education?.filter(x=>x.status==='proven'||x.status==='craft').map(x=>x.instruction).slice(0,1)??[];
  const cinematic=filmDecisions(packet,context,s,i);
  return {id:s.id,startMs:s.startMs,endMs:s.endMs,sectionId:s.sectionId,energy:s.energy,vocalActivity:s.vocalActivity, generator:p.generator,
   objective:s.singing?'Support the approved vocal phrase with unobstructed lead coverage.':i===0?'Establish the approved scene and subject before changing perspective.':carry?'Continue the established action without replaying it.':'Cover the next approved story beat without inventing a new action.',
   action:s.singing?'Perform only the approved phrase to the existing isolated vocal.':direction?.continuation==='approved-marks-across-cut'?
    'Continue the approved action from the incoming pose and phase; keep travel direction and eyeline. Do not reset or replay the movement.':
    direction?.interactions.length?'Stage only the approved interaction cues. Let each response follow its cue; hold existing actor and object marks.':before&&after?'Follow the approved opening and closing marks and action phase.':'Use only the action in the original artist brief; confirm floor marks before rendering.',
   expression:emotions?'Use the approved expression variation '+emotions+'.':'Retain the specified expression; do not infer emotion from genre.',
   camera:cam, lighting:'Preserve the established key side, motivated sources and approved light changes.',color:'Preserve the approved palette, reference skin tone and intended grade.',
   wardrobe:p.state.wardrobe??'Keep the approved wardrobe and accessories.', environment:p.state.environment??'Keep the established geography and approved setting.',
   extras:p.extrasIds.map(id=>({id,purpose:direction?.roles.find(r=>r.id===id)?.direction||
    'Use the approved role-specific action and independent timing. Do not repeat the lead or react to the camera.'})),
   entrance:direction?.continuation==='approved-marks-across-cut'?'Match the prior closing pose, axis and action phase at the approved mark.':before?'Begin at the approved opening marks.':carry?'Begin where the previous shot ended.':'Confirm the opening pose and mark.',
   exit:after?'Hold the approved closing marks and carry the pose.':'Prepare a closing pose; do not invent an exit.',
   edit:{transition:p.editTransition,durationMs:p.editDurationMs},
   continuity:{mode:p.continuityMode,fromSceneId:carry?scenes[i-1].id:null,referenceIds:p.referenceIds,note:'Hold approved identities, garment type and silhouette, screen direction, and persistent objects. One lead unless explicitly approved for this shot.'},
   lipSync:s.singing?'isolated-vocal':'none',singing:s.singing,
   executionNotes:[technicalNote[p.generator],cue,...cleanGuidance,
    ...(direction?.roles.length?['Keep approved background roles varied and independently paced. Do not add people, duplicate gestures or pose for camera.']:[]),
    ...(direction?.coverage==='continue-same-axis'?['Keep the same screen side and matched travel direction through this cut.']:[]),
    ...(direction?.interactions.length?['Keep footsteps grounded, allow a real reaction beat, and use contact only at the approved cue.',
     ...direction.interactions.slice(0,2).map(q=>cueNames[q.kind]+' for '+q.actorId+' and '+q.partnerId+
      ' at '+q.atMs+' ms; response '+q.responseMs+' ms.')]:[]),
    ...cinematic.decisions.map(d=>d.notes)].join(' ').slice(0,995)};
 })};
}
function qc(packet,plan,ctx,pilot,order){
 const issues=[...ctx.bible.issues,...ctx.blocking.issues,...(ctx.stage?.issues??[])], repair=[];
 const refs=new Map(packet.references.map(r=>[r.id,r.privateFingerprint]));
 issues.push(issue('visual-identity-and-fabric-not-measured',null));
 issues.push(issue('creative-interpretation-needs-semantic-review',null));
 const duration=packet.music.durationMs, total=plan.scenes.at(-1)?.endMs;
 if(total!==duration)issues.push(issue('visual-duration-mismatch',null,'block'));
 if(plan.creativeBrief!==packet.creativeBrief)issues.push(issue('creative-brief-changed',null,'block'));
 const distinct=new Set([...refs.values()].filter(Boolean));
 if(distinct.size<refs.size)issues.push(issue('duplicate-approved-image-content',null));
 if(pilot.protectedShotIds?.length&&pilot.protectedShotIds.some(id=>!packet.scenes.some(s=>s.id===id)))issues.push(issue('protected-shot-not-on-timeline',null,'block'));
 const timeline=plan.scenes.map((s,i)=>{
  const timing=packet.scenes[i], b=ctx.blocking.shots.find(x=>x.id===s.id)??frameDefaults, c=ctx.bible.shots.find(x=>x.id===s.id);
  const allowed=new Set([...timing.policy.extrasIds,...(c?.cast??[]).filter(x=>x.role!=='background').map(x=>x.characterId)]);
  for(const person of c?.cast??[])if(person.role==='background'&&!timing.policy.extrasIds.includes(person.characterId))issues.push(issue('unapproved-background-canon',s.id,'block'));
  for(const actor of b.opening.actors)if(!allowed.has(actor.actorId))issues.push(issue('blocking-actor-outside-shot-approval',s.id,'block'));
  const approvedStage=ctx.stage?.shots.get(s.id);
  for(const bg of s.extras){
   const cue=approvedStage?.roles.find(x=>x.id===bg.id);
   if(cue&&bg.purpose!==cue.direction)issues.push(issue('director-changed-approved-background-cue',s.id,'block'));
  }
  const locked=ctx.cameras[s.id], expectedCam=locked&&Object.keys(musicSceneContract.camera).every(k=>s.camera[k]===locked[k]);
  if(locked&&!expectedCam)issues.push(issue('director-disagrees-with-approved-camera',s.id,'block'));
  if(s.singing&&b.opening.actors.length>1)issues.push(issue('non-lead-visible-during-isolated-lip-sync',s.id,'block'));
  if(!s.enginePrompt.startsWith(packet.creativeBrief+'\n\n'))issues.push(issue('prompt-lost-original-brief',s.id,'block'));
  const nearest=Math.min(...[...packet.music.beatsMs,...packet.music.downbeatsMs,...packet.music.onsetsMs].map(t=>Math.abs(t-s.endMs)));
  const filmPolicy=filmDecisions(packet,ctx,timing,i,nearest);
  if(filmPolicy.decisions.some(d=>d.id==='score-cue-check'&&d.needsReview))issues.push(issue('film-score-cue-review',s.id));
  const sectionEdge=packet.music.sections.some(t=>t.endMs===s.endMs);
  if(s.endMs!==duration&&!sectionEdge&&Number.isFinite(nearest)&&nearest>200&&!timing.singing)
   issues.push(issue('cut-outside-music-cue-tolerance',s.id));
  // Safe repair: if the drafted storyboard cannot validate a moving camera across the axis,
  // annotate a proposed neutral bridge without altering the typed candidate, approved camera or song.
  if(ctx.blocking.issues.some(x=>x.shotId===s.id&&/axis|direction/.test(x.code))&&!locked&&!pilot.protectedShotIds?.includes(s.id))
   repair.push({shotId:s.id,kind:'suggest-bridge',proposedCamera:{size:'WS',angle:'eye-level',movement:'static',lens:35},requiresApproval:true});
  repair.push(...filmTargetedCorrections(filmPolicy,{shotId:s.id,issues,
   protectedShot:pilot.protectedShotIds?.includes(s.id)===true}));
  const marks={opening:b.opening,closing:b.closing};
  // Bind safe rerender scope to stable inputs instead of redoing the entire sequence.
  const boardState={id:s.id,startMs:s.startMs,endMs:s.endMs,section:s.musicalSection,energy:s.energy,boundary:timing.boundary,
   camera:s.camera,lighting:s.lighting,color:s.color,objective:s.objective,environmentId:b.environmentId??null,roomBounds:b.roomBounds??null,...marks,
   referenceIds:s.continuity.referenceIds,approvedOpeningFrameId:timing.firstFrameReferenceId??null,closingFrameStatus:'planned-not-pixel-verified',
   transition:{...s.edit},lipSync:s.lipSync,backgroundGuidance:b.backgroundGuidance??[],status:b.status??'unverified',
   ...(approvedStage?{blockingDirection:approvedStage}:{})};
  const anchors=ctx.bible.characters.filter(x=>c?.cast?.some(y=>y.characterId===x.id));
  const looks=ctx.bible.wardrobe.filter(x=>c?.cast?.some(y=>y.wardrobeId===x.id));
  const inputRevision=digest([boardState,s.enginePrompt,c,anchors,looks,s.continuity.referenceIds.map(id=>refs.get(id)),timing.firstFrameReferenceId?refs.get(timing.firstFrameReferenceId):null]);
  return {...boardState,inputRevision,dependsOnShotId:timing.policy.continuityMode==='continue'?packet.scenes[i-1]?.id??null:null,
   musicCueDistanceMs:Number.isFinite(nearest)?nearest:null,filmPolicy,reviewedMemory:ctx.sceneMemory[i],
   visualRouting:timing.visualRouteChoices??[],routeBasis:timing.routingBasis,protectedFromSuggestedChange:!!pilot.protectedShotIds?.includes(s.id)};
 });
 const cost=timeline.reduce((n,s)=>n+(s.visualRouting[0]?.estimatedUSD??NaN),0);
 if(!Number.isFinite(cost)||cost>order.renderBudgetUSD+1e-8)issues.push(issue('visual-estimate-not-within-approved-budget',null,'block'));
 return {board:timeline,review:{status:issues.some(i=>i.severity==='block')?'blocked':'owner-review-required',
  checks:'scoped-structural-checks-only',issues,repairSuggestions:repair,generationAllowed:false,paidImagesUsed:0}};
}
export function createVisualPreproduction({preview,ocme,evidence,enhancedDirection=false,filmMemory}){
 if(typeof preview!=='function')throw Error('Visual staging needs the existing music preview planner');
 return async({order,controls,visual={},candidate,...unknown}={})=>{
  if(Object.keys(unknown).length||!plain(visual)||Object.keys(visual).some(k=>!options.includes(k))||
    (visual.canon!==undefined&&!plain(visual.canon))||(visual.layout!==undefined&&!plain(visual.layout))||
    (visual.reviews!==undefined&&(!Array.isArray(visual.reviews)||visual.reviews.length>256)))
    throw Error('Invalid visual-only staging manifest');
  const result=await preview({order,controls,candidate,visualPilot:{reviews:visual.reviews,makeDraft:packet=>propose(packet,buildContext(packet,visual,ocme,evidence,enhancedDirection,filmMemory))}});
  if(!result.plan)return {...result,visual:{review:{status:'waiting-for-approved-vocal-window',generationAllowed:false},board:[]}};
  const ctx=buildContext(result.planningInput,visual,ocme,evidence,enhancedDirection,filmMemory);
  const visualPlan=qc(result.planningInput,result.plan,ctx,visual,order);
  return {...result,stage:'visual-preproduction-private-staging',visual:{...visualPlan,
   planningMode:candidate?'validated-imported-director-candidate':'local-draft-not-an-llm-call',
   bible:ctx.bible,blocking:ctx.blocking,reportContainsPrivateCustomerData:true}};
 };
}

/** Local review-only change set, not approval, cache, or dispatch. */
export function diffVisualBoards(previous,current){
 if(!Array.isArray(previous)||!Array.isArray(current)||previous.length>72||current.length>72)throw Error('Invalid board revision lists');
 const makeMap=rows=>{
  const keyed=new Map();
  for(const row of rows){
   if(!row||typeof row.id!=='string'||keyed.has(row.id)||!(/^[a-f0-9]{64}$/).test(row.inputRevision??''))
    throw Error('Invalid shot revision');
   keyed.set(row.id,row);
  }
  return keyed;
 };
 const before=makeMap(previous),after=makeMap(current),changed=new Set(),stillApproved=[];
 for(const [id,shot] of after){
  const earlier=before.get(id),parent=shot.dependsOnShotId;
  if(parent!=null&&(parent===id||(!changed.has(parent)&&!stillApproved.includes(parent))))throw Error('Invalid storyboard dependency');
  if(!earlier||earlier.inputRevision!==shot.inputRevision||earlier.dependsOnShotId!==parent||changed.has(parent))
   changed.add(id);
  else stillApproved.push(id);
 }
 return {reviewAgain:[...changed],unchanged:stillApproved,removed:[...before.keys()].filter(k=>!after.has(k)),
    protectedChanges:[...changed].filter(k=>after.get(k).protectedFromSuggestedChange),requiresHumanApproval:true};
}
