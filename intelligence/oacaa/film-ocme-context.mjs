// Only approved fixed craft can join OCME's existing shot context. A study,
// source reference, model statement or site listing never becomes prompt text.
import {filmTechniqueIds,normalizeFilmGenre} from './film-memory.mjs';
import {visualMemoryCards} from '../visual-memory.mjs';
import {filmDecisionLocks} from './film-production-decisions.mjs';

const cards=new Map(visualMemoryCards.map(c=>[c.id,c]));
const negative=new Set(['failed','deprecated']);
const verifiedLabels=new Set(['independently-validated','production-verified','independent-film-school-review']);
const qualifiedBeatDirection='Check the existing cut against measured score cues only when musically appropriate; preserve the approved recording, narrative and timing.';
export function scopedFilmCraft({filmMemory,genre,mode='obin',context={},locks=[],protectedShot=false}={}){
 const exact=normalizeFilmGenre(genre),existing=context.education??[];
 if(!exact||exact==='any'||mode==='vision'||!filmMemory||!Array.isArray(existing)||!Array.isArray(locks)||protectedShot!==false)return {education:existing,appliedFilmIds:[]};
 const supported=[...new Set(existing.map(e=>e.id))].filter(id=>filmTechniqueIds.includes(id)&&
  !filmDecisionLocks[id]?.some(key=>locks.includes(key))&&!(context.reviewedTechniques??[]).some(r=>r.id===id&&negative.has(r.status)));
 if(!supported.length)return {education:existing,appliedFilmIds:[]};
 try{
  const film=filmMemory.retrieve({genre:exact,techniqueIds:supported,eligibleProject:true});
  const veto=new Set([...(film?.reviewed??[]).filter(x=>negative.has(x.status)).map(x=>x.id),
   ...(film?.contradictions??[]).filter(x=>x.status!=='hold-conflicting-independent-measurements').map(x=>x.id)]);
  const found=new Set();
  const accepted=(film?.advice??[]).filter(x=>{
   const qualified=x?.evidenceClass??'independent-film-school-review';
   if(!verifiedLabels.has(qualified)||!supported.includes(x?.id)||veto.has(x.id)||x.status!=='validated'||
     x.instruction!==cards.get(x.id)?.instruction||found.has(x.id)||
     (qualified==='independently-validated'&&x.id!=='visual-rhythm-performance'))return false;
   found.add(x.id);
   return true;
  }).slice(0,9).map(x=>({...cards.get(x.id),status:x.evidenceClass==='independently-validated'?'craft':'proven',
    ...(x.evidenceClass==='independently-validated'?{instruction:qualifiedBeatDirection}:{}),
    qualification:x.evidenceClass??'independent-film-school-review'}));
  return {filmEvidence:accepted.map(({id,qualification})=>({id,qualification})),education:[...accepted,...existing.filter(x=>!veto.has(x.id)&&!accepted.some(a=>a.id===x.id))],appliedFilmIds:accepted.slice(0,1).map(c=>c.id)};
 }catch{return {education:existing,appliedFilmIds:[]};}
}
