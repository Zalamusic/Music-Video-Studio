// Local staging only. These are blocking checks on approved floor-plan coordinates,
// not computer vision, real-world physics or a proof of collision-free generation.
const validId=x=>typeof x==='string'&&/^[\w-]{1,64}$/.test(x);
const word=x=>typeof x==='string'&&x.trim().length>0&&x.length<=200;
const point=x=>Array.isArray(x)&&x.length===2&&x.every(y=>Number.isFinite(y)&&Math.abs(y)<=1e4);
const box=x=>Array.isArray(x)&&x.length===4&&point(x.slice(0,2))&&point(x.slice(2))&&x[0]<x[2]&&x[1]<x[3];
const rows=(x,max)=>Array.isArray(x)?x.slice(0,max):[];
const norm=x=>typeof x==='string'?x.trim().toLowerCase().replace(/\s+/g,' '):'';
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const inside=(p,b)=>p[0]>=b[0]&&p[1]>=b[1]&&p[0]<=b[2]&&p[1]<=b[3];
function crosses(start,end,rect){
 let lo=0,hi=1;
 for(let j=0;j<2;j++){
  const v=end[j]-start[j];
  if(!v){if(start[j]<rect[j]||start[j]>rect[j+2])return false;continue;}
  const a=(rect[j]-start[j])/v,b=(rect[j+2]-start[j])/v;
  lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
  if(lo>hi)return false;
 }
 return true;
}
function nearDuring(a,b){
 const d=a.start.map((x,i)=>x-b.start[i]);
 const v=a.end.map((x,i)=>x-b.end[i]-d[i]);
 const len=v[0]**2+v[1]**2,t=len?Math.max(0,Math.min(1,-(d[0]*v[0]+d[1]*v[1])/len)):0;
 return Math.hypot(d[0]+t*v[0],d[1]+t*v[1])<0.45;
}
const clip=(a,key,p)=>({actorId:a.id,position:p?[...p]:null,actionId:validId(a.actionId)?a.actionId:null,
 progress:Number.isFinite(a[key])?a[key]:null});
const index=(list,cap)=>{
 const map=new Map(),duplicates=new Set();
 for(const row of rows(list,cap)){
  if(!validId(row?.id))continue;
  if(map.has(row.id))duplicates.add(row.id);
  map.set(row.id,row);
 }
 for(const k of duplicates)map.delete(k);
 return {map,duplicates};
};
const backgroundTips=[
 'Give each existing person a separate goal and an eyeline tied to that goal, not to the camera.',
 'Stagger independently motivated entrances, reactions and rhythmic accents; reserve synchronized movement for intentional choreography.',
 'Keep a clear travel lane for the lead and account for positions between consecutive shots.',
];
export function planBlocking(scenes,layout){
 const result={shots:[],issues:[]};
 const rooms=index(layout?.rooms,64), cast=index(layout?.cast,100), cues=index(layout?.shots,300);
 const sceneIds=new Set(rows(scenes,300).map(s=>s?.id));
 const validSide=x=>['left','right','neutral'].includes(x);
 const epsilon=0.6;
 let prev=null;
 for(const [i,s] of rows(scenes,300).entries()){
  const id=validId(s?.id)?s.id:`shot-${i+1}`, current=cues.map.get(id);
  const add=(code,severity,details={})=>result.issues.push({code,shotId:id,severity,...details});
  const startIssues=result.issues.length;
  const locked=validId(s?.environmentId)?s.environmentId:null;
  const environmentId=locked??(validId(current?.environmentId)?current.environmentId:null);
  const room=rooms.map.get(environmentId);
  const cameraSide=validSide(current?.cameraSide)?current.cameraSide:null;
  const opening=[], closing=[], guidance=[];
  const out={id,environmentId,opening:{actors:opening,lightKey:null,cameraSide},closing:{actors:closing,lightKey:null,cameraSide},
   backgroundGuidance:guidance,roomBounds:null,status:'unverified'};
  result.shots.push(out);
  if(i===0){
   for(const duplicate of [...rooms.duplicates,...cast.duplicates,...cues.duplicates])
    add('duplicate-layout-id','block',{entityId:duplicate});
   for(const shotId of cues.map.keys())if(!sceneIds.has(shotId))add('unmatched-layout-shot','review',{entityId:shotId});
  }
  const bounded=room&&box(room.bounds);
  const active=index(current?.actors,60);
  const actors=[...active.map.values()];
  if(locked&&validId(current?.environmentId)&&current.environmentId!==locked)add('locked-environment-mismatch','block');
  if(!bounded||!current){
   add('blocking-layout-missing','review');
   if(s?.policy?.extrasIds?.length||actors.some(a=>cast.map.get(a.id)?.role==='background'))guidance.push(...backgroundTips);
   if(result.issues.slice(startIssues).some(x=>x.severity==='block'))out.status='blocked';
   prev=null;continue;
  }
  out.roomBounds=[...room.bounds];
  if(!cameraSide)add('camera-axis-unverified','review');
  const roomLight=word(room.lightKey)?room.lightKey:null;
  const lightKey=word(current.lightKey)?current.lightKey:roomLight;
  out.opening.lightKey=lightKey;out.closing.lightKey=lightKey;
  if(!lightKey)add('lighting-unverified','review');
  if(!actors.length)add('blocking-cast-missing','review');
  if(s?.policy?.extrasIds?.length&&!actors.some(a=>cast.map.get(a.id)?.role==='background'))add('approved-background-blocking-missing','review');
  for(const actorId of active.duplicates)add('duplicate-actor','block',{actorId});
  const portals=index(room.portals,40).map;
  const priorPortals=index(prev?.room?.portals,40).map;
  const sameRoom=prev?.room.id===room.id;
  // A reason for intentionally discontinuous time/position must come from trusted controls.
  const approvedEllipsis=s?.policy?.continuityMode==='approved-change'&&word(current.ellipsisReason);
  if(sameRoom&&!approvedEllipsis){
   if(prev.side&&cameraSide&&prev.side!=='neutral'&&cameraSide!=='neutral'&&prev.side!==cameraSide&&!word(current.cameraReset))
    add('screen-direction-axis-crossing','block');
   if(prev.lightKey&&lightKey&&prev.lightKey!==lightKey&&!word(current.lightChangeReason))
    add('lighting-jump','block');
  }
  const posed=[];
  for(const a of actors){
   const actorId=a.id, person=cast.map.get(actorId), old=prev?.actors.get(actorId);
   if(!person)add('unregistered-actor','block',{actorId});
   const start=point(a.start)?a.start:null,end=point(a.end)?a.end:null;
   opening.push(clip(a,'startProgress',start));closing.push(clip(a,'endProgress',end));
   if(person?.role==='background'){
    if(!word(person.purpose)||!word(a.activity))add('background-purpose-missing','block',{actorId});
    if(!word(person.appearance))add('background-appearance-unverified','review',{actorId});
    if(!Number.isFinite(a.phaseMs)||a.phaseMs<0||a.phaseMs>=s.endMs-s.startMs)add('background-timing-unverified','review',{actorId});
    const detail=[actorId,person.purpose,a.activity,word(a.eyeline)?'eyeline: '+a.eyeline:null,
     Number.isFinite(a.phaseMs)?'cue at '+a.phaseMs+' ms':null].filter(Boolean).join(' | ');
    guidance.push(detail);
    if(norm(a.eyeline)==='camera'&&!word(a.toCameraReason))add('unmotivated-camera-stare','review',{actorId});
   }
   if(!start||!end){add('actor-path-unverified','review',{actorId});continue;}
   posed.push(a);
   if(!inside(start,room.bounds)||!inside(end,room.bounds))add('path-outside-room','block',{actorId});
   for(const obj of index(room.objects,90).map.values()){
    if(box(obj.rect)&&crosses(start,end,obj.rect)&&!rows(a.approvedObjectContacts,20).includes(obj.id))
     add('object-path-intersection','block',{actorId,entityId:obj.id});
   }
   const at=(portal,p)=>portal&&point([portal.x,portal.y])&&distance(p,[portal.x,portal.y])<=epsilon;
   if(a.enter&&!at(portals.get(a.enter),start))add('invalid-entry-portal','block',{actorId});
   if(a.exit&&!at(portals.get(a.exit),end))add('invalid-exit-portal','block',{actorId});
   if(a.actionId&&(!validId(a.actionId)||!Number.isFinite(a.startProgress)||!Number.isFinite(a.endProgress)||
     a.startProgress<0||a.endProgress>1||a.endProgress<a.startProgress))
    add('invalid-action-progress','block',{actorId});
   if(!old||approvedEllipsis)continue;
   if(sameRoom&&point(old.end)&&distance(old.end,start)>epsilon)
    add('position-reset-between-shots','block',{actorId});
   if(!sameRoom){
    const entry=portals.get(a.enter), exit=priorPortals.get(old.exit);
    if(!entry||!exit||entry.to!==prev.room.id||exit.to!==room.id)
     add('unlinked-room-transition','block',{actorId});
   }
   if(a.actionId&&old.actionId===a.actionId&&Number.isFinite(old.endProgress)&&Number.isFinite(a.startProgress)&&a.startProgress<old.endProgress-0.03)
    add('action-restarted','block',{actorId});
   if(s?.policy?.continuityMode==='continue'&&a.actionId&&old.actionId===a.actionId&&Number.isFinite(old.endProgress)&&Number.isFinite(a.startProgress)&&a.startProgress>old.endProgress+0.08)
    add('action-progress-skipped','block',{actorId});
  }
  for(const [j,a] of posed.entries()){
   for(const b of posed.slice(j+1)){
    const actorIds=[a.id,b.id];
    const contact=rows(a.approvedActorContacts,20).includes(b.id)&&rows(b.approvedActorContacts,20).includes(a.id);
    if(!contact&&nearDuring(a,b))add('actor-path-collision','block',{actorIds});
    if(cast.map.get(a.id)?.role==='background'&&cast.map.get(b.id)?.role==='background'){
     if(norm(cast.map.get(a.id).appearance)&&norm(cast.map.get(a.id).appearance)===norm(cast.map.get(b.id).appearance))
      add('lookalike-background-appearance','review',{actorIds});
     const cueMatch=Number.isFinite(a.phaseMs)&&Number.isFinite(b.phaseMs)&&Math.abs(a.phaseMs-b.phaseMs)<150;
     if(norm(a.activity)&&norm(a.activity)===norm(b.activity)&&cueMatch&&!word(current.approvedSynchronizationReason))
      add('synchronized-background-loop','review',{actorIds});
    }
   }
  }
  if(prev&&!approvedEllipsis&&s?.policy?.continuityMode==='continue'){
   for(const [actorId,old] of prev.actors){
    if(cast.map.get(actorId)?.role==='lead'&&!active.map.has(actorId)&&!old.exit)
     add('lead-disappears-in-continuous-action','block',{actorId});
   }
  }
  if(guidance.length||s?.policy?.extrasIds?.length)guidance.push(...backgroundTips);
  const issues=result.issues.slice(startIssues);
  out.status=issues.some(x=>x.severity==='block')?'blocked':issues.length?'review':'blocking-checked';
  prev={room,actors:active.map,side:cameraSide,lightKey};
 }
 return result;
}
