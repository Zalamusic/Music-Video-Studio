// QA-only bridge for newly opted-in fixed-grid private owner jobs. It never
// exposes a renderer snapshot or replaces the already-authorized plan.
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {normalizeContinuityIntent} from './intelligence/oacaa/continuity-state.mjs';
import {validFootageQualityPolicy} from './intelligence/oacaa/footage-quality-policy.mjs';
import {createAssembly} from './customer-assembly.mjs';
const slug=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x)?x:null;
const text=x=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,300)||null:null;
const shotSizes=['EWS','WS','MWS','MS','MCU','CU','ECU'];
export function fixedOwnerQualityScope(job,order){
 const a=job.strictOwnerFootage;
 if(!a||!order?.ownerAuthorization||order.id!==a.orderId||order.userId!==a.userId||order.jobId!==job.id||
  !Array.isArray(job.clips)||!job.clips.length||job.clips.length>72)
  throw Error('Private fixed-grid footage review boundary failed');
 const clips=[],shots=[];
 for(const [i,c] of job.clips.entries()){
  const id='owner-shot-'+(i+1),previousId='owner-shot-'+i,p=c.intelligence??{},b=p.blocking??{},d=p.directing??{};
  const changeMap=order.plan?.wardrobeLooks;
  const fixedMap=Array.isArray(changeMap)&&changeMap.length===job.clips.length&&c.durationSeconds===5;
  const assigned=fixedMap&&Number.isSafeInteger(changeMap[i]?.photoIndex)?'look-'+changeMap[i].photoIndex:null;
  const from=shots[i-1]?.footageQuality.wardrobeId;
  const wardrobeId=assigned??'lead-original';
  const changed=!!(assigned&&from&&from!==wardrobeId&&b.changeLook===true&&b.lookId===wardrobeId);
  const support=(Array.isArray(b.extras)?b.extras:[]).filter(x=>x&&typeof x==='object'&&x.activity&&x.reaction).slice(0,3).map(x=>x.activity+' / '+x.reaction).join('; ');
  const footageQuality={version:1,expectedLeadCount:1,wardrobeId,wardrobeTransition:changed&&wardrobeId&&from!==wardrobeId?{from,to:wardrobeId}:null,
   shotSize:shotSizes.includes(p.cinematography?.size??p.ocmeCamera?.size)?p.cinematography?.size??p.ocmeCamera?.size:null,
   performance:text(b.body??d.purpose),supportInteraction:text(support)};
  if(!validFootageQualityPolicy(footageQuality,shots[i-1]?.footageQuality))throw Error('Invalid fixed-grid footage expectations');
  const mode=i===0?'opening':c.continuation||c.frameContinuation||b.carryAction===true?'continue':changed?'approved-change':'cut';
  const continuity=normalizeContinuityIntent({mode,sceneId:id,...(i?{previousSceneId:previousId}:{}),
   environmentId:b.locationId,wardrobe:b.wardrobe,openingPose:b.start,closingPose:b.end,
   screenDirection:p.continuity?.screenDirection,cast:Array.isArray(b.extras)?b.extras.filter(x=>typeof x?.id==='string').slice(0,6).map(x=>({...x,role:'background'})):[]});
  const renderKey=fingerprint({jobId:job.id,orderId:order.id,shot:c.number,start:c.startSeconds,duration:c.durationSeconds,engine:c.engine,
   singing:p.singing===true,continuity,footageQuality});
  shots.push({id,renderKey,continuity,footageQuality});
  clips.push({...c,variableRenderKey:renderKey});
 }
 const body={kind:'obin-fixed-owner-footage-v1',shots};
 return {...job,clips,variableOrder:{id:order.id,userId:order.userId},oacaaVariable:{...body,reviewDigest:fingerprint(body)}};
}
export async function qualifyFixedOwnerFootage({job,order,quality,output}){
 const scoped=fixedOwnerQualityScope(job,order),bound=quality.prepare(scoped);
 return createAssembly({root:output,adapter:bound,reviewQuality:q=>bound.reviewQuality({...q,clip:scoped.clips[q.clip.number-1]})})(job);
}
