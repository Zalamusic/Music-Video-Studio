import {isObject,stageId} from './canonical.mjs';
const arr=(x,n)=>Array.isArray(x)?x.slice(0,n):[];
const coord=x=>Number.isFinite(x)&&Math.abs(x)<=10000;
const rect=x=>Array.isArray(x)&&x.length===4&&x.every(coord)&&x[0]<x[2]&&x[1]<x[3];
const contains=(x,y,b)=>x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3];
const text=x=>typeof x==='string'&&x.length<=200&&x.trim()&&!/[\x00-\x1f]/.test(x)&&!/(?:https?|file|data):|ignore.*(?:instructions|rules)|api[_ -]?key|system prompt/i.test(x)?x.trim():null;
/** Explicitly approved, bounded private layout. This is not a 3D inference or a signed-off render. */
export function buildEnvironmentBible(layout,reviewedBoard){
 const worlds=new Map(), duplicates=new Set(), board=arr(reviewedBoard,72);
 for(const room of arr(layout?.rooms,64)){
  if(!isObject(room)||!stageId(room.id)||!rect(room.bounds))continue;
  if(worlds.has(room.id))duplicates.add(room.id);
  const usedBy=board.filter(s=>s.environmentId===room.id&&JSON.stringify(s.roomBounds)===JSON.stringify(room.bounds));
  if(!usedBy.length)continue;
  const lights=new Set([text(room.lightKey),...usedBy.map(s=>text(s.opening?.lightKey))].filter(Boolean));
  const portals=arr(room.portals,40).filter(p=>stageId(p?.id)&&stageId(p.to)&&coord(p.x)&&coord(p.y)&&contains(p.x,p.y,room.bounds))
   .map(p=>({id:p.id,destinationId:p.to,position:[p.x,p.y]}));
  const objects=arr(room.objects,60).filter(x=>stageId(x?.id)&&rect(x.rect)&&contains(x.rect[0],x.rect[1],room.bounds)&&contains(x.rect[2],x.rect[3],room.bounds))
   .map(x=>({id:x.id,footprint:[...x.rect]}));
  worlds.set(room.id,{id:room.id,bounds:[...room.bounds],lightKeys:[...lights],portals,objects,shots:usedBy.map(s=>({id:s.id,
   cameraSide:s.opening?.cameraSide??null,layoutStatus:s.status}))});
 }
 for(const id of duplicates)worlds.delete(id);
 const result=[...worlds.values()].map(w=>({...w,portals:w.portals.map(p=>({...p,
  reciprocalApprovedLink:worlds.get(p.destinationId)?.portals.some(q=>q.destinationId===w.id)??false}))}));
 return {basis:'private-operator-floor-plan-and-visual-blocking',generationVerified:false,
  rooms:result,unplacedShots:board.filter(s=>!worlds.has(s.environmentId)).map(s=>s.id)};
}
export function getApprovedBackgroundCue(layout,shotId,actorId){
 const shots=arr(layout?.shots,72).filter(x=>x?.id===shotId),people=arr(layout?.cast,100).filter(p=>p?.id===actorId&&p.role==='background');
 const actors=arr(shots[0]?.actors,60).filter(x=>x?.id===actorId);
 if(shots.length!==1||people.length!==1||actors.length!==1)return null;
 const purpose=text(people[0].purpose),activity=text(actors[0].activity),eyes=text(actors[0].eyeline),phase=actors[0].phaseMs;
 if(!purpose||!activity||!Number.isSafeInteger(phase)||phase<0||phase>10000)return null;
 return 'Goal: '+purpose.slice(0,95)+'. Action: '+activity.slice(0,95)+'. '+(eyes?'Eyeline: '+eyes.slice(0,60)+'. ':'')+'Begin '+phase+' ms into this shot.';
}
