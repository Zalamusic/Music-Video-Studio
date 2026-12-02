import {readFileSync,statSync} from 'node:fs';
// Trusted, operator-managed knowledge export. Never load artist uploads here.
export function loadApprovedKnowledge(path=process.env.CUTLOOPZ_KNOWLEDGE_PATH){
 if(!path)return [];
 try{
  if(!statSync(path).isFile()||statSync(path).size>4*1024*1024)return [];
  const data=JSON.parse(readFileSync(path,'utf8'));
  if(data.version!==1||!Array.isArray(data.records))return [];
  return data.records.slice(0,5000).filter(r=>r&&r.approved===true&&r.commercialUse===true&&typeof r.source==='string'&&r.source.trim()&&typeof r.id==='string'&&typeof r.advice==='string'&&r.advice.length<=240&&Array.isArray(r.tags)&&r.tags.length<=20&&r.tags.every(t=>typeof t==='string'&&t.length<=60));
 }catch{return [];}
}
export function searchApprovedKnowledge(records,scene={},concept=''){
 const words=v=>new Set(String(v||'').toLowerCase().match(/[a-z0-9]+/g)||[]);
 const action=words(scene.action),context=words([scene.location,scene.shot,concept].join(' '));
 return records.map(r=>({r,score:r.tags.reduce((s,t)=>{const tokens=[...words(t)];return s+(tokens.length&&tokens.every(w=>action.has(w))?3:tokens.length&&tokens.every(w=>context.has(w))?1:0)},0)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.r.id.localeCompare(b.r.id)).slice(0,2).map(({r})=>({id:r.id,advice:r.advice,source:r.source,rendererControl:false}));
}
