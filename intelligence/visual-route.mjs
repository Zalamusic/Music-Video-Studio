import {modelProfile} from './ocme-v2/director.mjs';
export const visualMetrics=Object.freeze(['identity','face','motion','camera','interaction','environment','reference','physics']);
const weights=Object.freeze({narrative:[2,2,2,3,1,2,2,2],continuity:[3,2,2,2,1,3,3,2],ensemble:[3,2,2,1,3,2,2,3],performance:[3,3,2,2,1,1,3,2]});
const dollar=n=>Number.isFinite(n)&&n>0&&n<=40;
const key=/^[A-Za-z0-9_.-]{4,120}$/;

/** Only private operator-supplied, matched, same-format/shot-task, exact revision reviews.
 * Scores influence compatible routes only, never override a hard lock or enable a provider.
 * Providers need identical independently reviewed benchmark case IDs; never compare unequal cases.
 */
export function rankVisualRoutes({prices,format,task,reviews=[],ocme,preferred,lengthMs,genre,evidence}){
 if(!Object.hasOwn(weights,task)||!Array.isArray(reviews)||reviews.length>256)throw Error('Invalid visual routing scope or review count');
 const models=Object.keys(prices).filter(e=>dollar(prices[e])&&modelProfile(e));
 const cohorts=new Map(models.map(e=>[e,new Map()]));
 for(const r of reviews){
  const pool=cohorts.get(r?.engine),revision=pool&&ocme?.modelRevisionFor?.(r.engine);
  if(!pool||!revision||revision==='endpoint-label'||r.revision!==revision||r.endpoint!==modelProfile(r.engine)?.endpoint||
    r.format!==format||r.task!==task||r.verifiedBy!=='owner-review'||typeof r.caseId!=='string'||!key.test(r.caseId)||
    visualMetrics.some(k=>!Number.isInteger(r.scores?.[k])||r.scores[k]<1||r.scores[k]>5))continue;
  // Ambiguous duplicate scores are excluded, rather than selectively keeping either.
  pool.set(r.caseId,pool.has(r.caseId)?null:r.scores);
 }
 const matching=models.length>1?[...cohorts.get(models[0]).keys()].filter(id=>models.every(e=>cohorts.get(e).get(id))):[];
 const have=matching.length>=3;
 const w=weights[task],den=w.reduce((a,b)=>a+b,0);
 return models.map(engine=>{
  const matchedScore=have?matching.reduce((n,id)=>n+visualMetrics.reduce((q,k,i)=>q+w[i]*cohorts.get(engine).get(id)[k],0)/den,0)/matching.length:null;
  const estimatedUSD=Number((Math.ceil(lengthMs/5000)*prices[engine]).toFixed(6));
  // The current contract choice has a small advantage under measured near-ties.
  let qualified=false;
  const revision=ocme?.modelRevisionFor?.(engine);
  if(evidence&&typeof evidence.retrieve==='function'&&typeof revision==='string'&&revision!=='endpoint-label'&&
     typeof genre==='string'&&genre.trim()){
   try{
    const proof=evidence.retrieve({engine,modelRevision:revision,format,genre,task},{techniqueIds:['visual-comparable-route']});
    qualified=proof?.mode==='apply'&&proof.validatedIds?.includes('visual-comparable-route')&&
     proof.records?.some(r=>r.id==='visual-comparable-route'&&r.state==='validated'&&r.sources?.includes('oacaa-production-outcome-verified'));
   }catch{/* No current valid evidence: preserve contract routing. */}
  }
  const rank=(have?matchedScore+(engine===preferred?.15:0)-.10*estimatedUSD:(engine===preferred?1:0))+(qualified?.18:0);
  return {engine,rank,estimatedUSD,...(qualified?{exactProductionEvidence:true}:{}),matchedCases:have?matching.length:0,matchedScore:have?Math.round(matchedScore*100)/100:null};
 }).sort((a,b)=>b.rank-a.rank||a.estimatedUSD-b.estimatedUSD||a.engine.localeCompare(b.engine)).map(({rank,...r})=>r);
}
