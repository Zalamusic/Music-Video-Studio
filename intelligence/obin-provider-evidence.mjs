// A small supervised routing prior. Neither self-scored outputs nor provider
// marketing count. Filter by exact endpoint revision label, shot task and aspect.
const engines=Object.freeze({
 minimax:'minimax/h3-max/reference-to-video',
 ltx:'fal-ai/ltx-2.3/audio-to-video',
 kling:'fal-ai/kling-video/v3/standard/image-to-video'
});
const metrics=['motion','identity','camera','interaction','environment','reliability'];
const taskWeights=Object.freeze({
 ensemble:[2,3,1,3,2,1],continuity:[2,3,2,1,1,2],narrative:[2,2,3,1,2,2]
});
export function compareProviderEvidence(reviews,candidates,{format,task}={}) {
 if(!Array.isArray(reviews)||!['vertical','landscape'].includes(format)
  ||!Object.hasOwn(taskWeights,task)||candidates.length<2)return null;
 const stats=new Map(candidates.map(x=>[x,{used:new Set(),scores:[]}]));
 for(const r of reviews.slice(0,256)) {
  const a=stats.get(r?.engine);
  if(!a||r.endpoint!==engines[r.engine]||r.format!==format||r.task!==task||r.verifiedBy!=='owner-review'
   ||typeof r.renderId!=='string'||!/^[a-zA-Z0-9_-]{4,100}$/.test(r.renderId)||a.used.has(r.renderId)
   ||metrics.some(key=>!Number.isInteger(r.scores?.[key])||r.scores[key]<1||r.scores[key]>5))continue;
  const w=taskWeights[task];
  a.scores.push(metrics.reduce((total,key,i)=>total+w[i]*r.scores[key],0)/w.reduce((x,y)=>x+y,0));
  a.used.add(r.renderId);
 }
 if([...stats.values()].some(x=>x.scores.length<3))return null;
 return Object.fromEntries([...stats].map(([engine,{scores}])=>[engine,{
  mean:scores.reduce((a,b)=>a+b,0)/scores.length,count:scores.length
 }]));
}
