// Facts copied from a reviewed server-side visual plan. Never infer a waiver
// from captions, generated prompts, pixel colors or face resemblance.
import {sha256,supportedKeys} from './canonical.mjs';
const fields=['version','expectedLeadCount','wardrobeId','wardrobeTransition','shotSize','performance','supportInteraction'];
const sizes=['EWS','WS','MWS','MS','MCU','CU','ECU'];
const exact=(x,n)=>supportedKeys(x,n)&&Object.keys(x).length===n.length;
const slug=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-_.]{0,79}$/.test(x);
const tidy=(x,max)=>typeof x==='string'?(x.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max)||null):null;
const bounded=(x,n)=>x===null||(typeof x==='string'&&x.length<=n&&tidy(x,n)===x);
const oneLead=b=>b?.cast?.filter(x=>x.role==='lead')??[];
export function footageQualityPolicy(preview,index,shot){
 const board=preview?.visual?.board?.[index],scene=preview?.plan?.scenes?.[index];
 if(preview?.stage!=='visual-preproduction-private-staging'||board?.id!==shot.id||!sha256(board.inputRevision)||scene?.id!==shot.id)
  return undefined;
 const canon=preview.visual?.bible?.shots??[];
 const current=oneLead(canon.find(s=>s.id===shot.id)),priorId=preview.plan?.scenes?.[index-1]?.id;
 const prior=oneLead(canon.find(s=>s.id===priorId));
 const c=current.length===1?current[0]:null,p=prior.length===1?prior[0]:null;
 const wardrobeId=slug(c?.wardrobeId)?c.wardrobeId:null;
 const wardrobeTransition=(c?.characterId===p?.characterId&&slug(p?.wardrobeId)&&wardrobeId&&p.wardrobeId!==wardrobeId&&
   c.wardrobeContinuity==='authorized-change'&&tidy(c.wardrobeChangeReason,160))
   ?{from:p.wardrobeId,to:wardrobeId}:null;
 if(c?.characterId===p?.characterId&&slug(p?.wardrobeId)&&wardrobeId&&p.wardrobeId!==wardrobeId&&!wardrobeTransition)
  throw Error('Approved lead wardrobe cannot change without an exact typed transition');
 const support=Array.isArray(board.blockingDirection?.interactions)?board.blockingDirection.interactions.slice(0,2):[];
 return {version:1,expectedLeadCount:1,wardrobeId,wardrobeTransition,shotSize:sizes.includes(scene.camera?.size)?scene.camera.size:null,
  performance:tidy(scene.action??scene.objective,300),
  supportInteraction:tidy(support.map(x=>[x.actorId,x.kind,x.partnerId].join(' ')).join('; '),300)};
}
export function validFootageQualityPolicy(p,prior){
 const hasMultiplicity=Object.hasOwn(p??{},'leadMultiplicityApproval');
 return exact(p,hasMultiplicity?[...fields,'leadMultiplicityApproval']:fields)&&p.version===1&&
  (hasMultiplicity?([2,3].includes(p.expectedLeadCount)&&exact(p.leadMultiplicityApproval,['count','reason'])&&
    p.leadMultiplicityApproval.count===p.expectedLeadCount&&typeof p.leadMultiplicityApproval.reason==='string'&&bounded(p.leadMultiplicityApproval.reason,140)):
   p.expectedLeadCount===1)&&(p.wardrobeId===null||slug(p.wardrobeId))&&
  (p.wardrobeTransition===null||(exact(p.wardrobeTransition,['from','to'])&&slug(p.wardrobeTransition.from)&&p.wardrobeTransition.from!==p.wardrobeTransition.to&&
   p.wardrobeTransition.to===p.wardrobeId&&p.wardrobeTransition.from===prior?.wardrobeId))&&
  (p.shotSize===null||sizes.includes(p.shotSize))&&bounded(p.performance,300)&&bounded(p.supportInteraction,300);
}
export const footageDimensions=(policy,{adjacent=false}={})=>policy?
 ['lead-uniqueness',...(policy.performance?['performance-purpose']:[]),...(policy.shotSize?['shot-scale']:[]),
   ...(policy.supportInteraction?['planned-interaction']:[]),...(adjacent?['wardrobe-continuity','performance-variety']:[])]:[];

export const footageBoundaryAbsence=Object.freeze({
 'wardrobe-continuity':'same-physical-lead-wardrobe-not-comparable-in-exact-pair',
 'performance-variety':'lead-performance-not-comparable-in-exact-pair',
});
