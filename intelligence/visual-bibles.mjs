// Private, per-production reference ledger. Typed labels record a trusted
// operator's annotations, not a biometric or rendered-image quality verdict.
const views=['front','rear','left-side','right-side','side','three-quarter','left-three-quarter','right-three-quarter'];
const framing=['close-up','medium','full-body'];
const id=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const validId=x=>typeof x==='string'&&id.test(x);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const list=(x,max)=>Array.isArray(x)&&x.length<=max;
const clean=(x,n=240)=>typeof x==='string'&&x.trim()&&x.length<=n ? x.trim() : null;
const roleSet=['lead','supporting','background'];
const textFields=(source,keys)=>Object.fromEntries(keys.map(k=>[k,clean(source[k])]));
const viewFits=(a,b)=>a===b||(b==='three-quarter'&&a?.endsWith('-three-quarter'))||(b==='side'&&a?.endsWith('-side'));
const coverageView=v=>v?.endsWith('-side')?'side':v?.endsWith('-three-quarter')?'three-quarter':v;
const isIdIn=(map,key)=>validId(key)&&map.has(key);
const positiveTime=(n)=>Number.isSafeInteger(n)&&n>=0;
const acquisition=(characterId,view,frame,expression,shotId=null)=>({characterId,view,framing:frame,expression,shotId,
 purpose:shotId?'requested-shot-coverage':'make-look-repeatable',
 action:'Reuse and review a matching owned image, or request an approved same-person capture. Do not synthesize an unverified identity view.',
 lock:'Preserve reference face and proportions, hairstyle, makeup, accessories and approved wardrobe; change only the requested view, framing or expression.'});

export function buildVisualBibles(scenes,references,canon={}){
 const issues=[];
 const issue=(code,shotId=null,severity='review',subjectId=null)=>issues.push({code,shotId,severity,subjectId});
 const fail=code=>({characters:[],wardrobe:[],shots:[],issues:[{code,shotId:null,severity:'block',subjectId:null}],
  evidence:'operator-annotations-only',identityMeasurement:'not-run',assetPreparation:[]});
 if(!list(scenes,200)||!scenes.length||scenes.some(s=>!object(s)||!validId(s.id)||!positiveTime(s.startMs)||!positiveTime(s.endMs)||s.endMs<=s.startMs)||
  new Set(scenes.map(s=>s.id)).size!==scenes.length||scenes.some((s,i)=>i>0&&s.startMs<scenes[i-1].endMs)||!list(references,128)||!object(canon))return fail('INVALID_VISUAL_BIBLE_INPUT');
 for(const [key,max] of [['characters',32],['wardrobe',100],['shots',200]])if(canon[key]!==undefined&&!list(canon[key],max))return fail('INVALID_VISUAL_CANON');
 const owned=new Set();
 for(const r of references){
  const ref=typeof r==='string'?r:r?.id??r?.refId;
  if(validId(ref)&&r?.approved!==false&&r?.owned!==false)owned.add(ref);
 }
 const backlog=new Map();
 const need=(actor,view,frame,expression,shotId=null)=>{
  const key=JSON.stringify([actor,view,frame,expression]);
  if(!backlog.has(key)||shotId&&!backlog.get(key).shotId)backlog.set(key,acquisition(actor,view,frame,expression,shotId));
 };
 const castMap=new Map(),looks=new Map(),bindings=new Map(),lookBindings=new Map();
 function rows(data,ownerId,lookId=null){
  if(data===undefined)return [];
  if(!list(data,48)){issue('INVALID_REFERENCE_ANNOTATIONS',null,'block',ownerId);return [];}
  const found=new Map();
  for(const r of data){
   if(!object(r)||!owned.has(r.id)){issue('UNAPPROVED_REFERENCE',null,'block',ownerId);continue;}
   if((r.view!==undefined&&!views.includes(r.view))||(r.framing!==undefined&&!framing.includes(r.framing))
      ||(r.expression!==undefined&&!clean(r.expression,64))){
    issue('INVALID_REFERENCE_ANNOTATION',null,'block',ownerId);continue;
   }
   if(bindings.has(r.id)&&bindings.get(r.id)!==ownerId){
    // An entire group image cannot be independently anchored to two faces.
    issue('AMBIGUOUS_CHARACTER_REFERENCE',null,'block',ownerId);continue;
   }
   if(lookId&&lookBindings.has(r.id)&&lookBindings.get(r.id)!==lookId){
    issue('AMBIGUOUS_WARDROBE_REFERENCE',null,'block',ownerId);continue;
   }
   bindings.set(r.id,ownerId);if(lookId)lookBindings.set(r.id,lookId);
   if(found.has(r.id)){issue('DUPLICATE_REFERENCE_ANNOTATION',null,'block',ownerId);continue;}
   found.set(r.id,{id:r.id,view:r.view??null,framing:r.framing??null,expression:clean(r.expression,64),
    ...(lookId?{wardrobeId:lookId}:{}),evidence:'operator-labeled-approved-asset'});
  }
  return [...found.values()];
 }
 for(const c of canon.characters??[]){
  if(!object(c)||!validId(c.id)||castMap.has(c.id)||!roleSet.includes(c.role)){
   issue('INVALID_CHARACTER_CANON',null,'block');continue;
  }
  const refs=rows(c.references,c.id),viewCoverage=[...new Set(refs.map(r=>coverageView(r.view)).filter(Boolean))];
  const frameCoverage=[...new Set(refs.map(r=>r.framing).filter(Boolean))];
  const expressionCoverage=[...new Set(refs.map(r=>r.expression).filter(Boolean))];
  const missingViews=['front','rear','side','three-quarter'].filter(v=>!viewCoverage.includes(v));
  const missingFraming=['close-up','full-body'].filter(v=>!frameCoverage.includes(v));
  for(const v of missingViews)need(c.id,v,v==='front'?'close-up':'full-body',null);
  for(const f of missingFraming)need(c.id,'front',f,null);
  if(missingViews.length||missingFraming.length)issue('CHARACTER_REFERENCE_COVERAGE_INCOMPLETE',null,'review',c.id);
  castMap.set(c.id,{id:c.id,role:c.role,...textFields(c,['appearance','proportions','hair','makeup','jewelry','accessories']),
   references:refs,coverage:{views:viewCoverage,framing:frameCoverage,expressions:expressionCoverage,missingViews,missingFraming},
   geometryMeasurement:'not-run',identityMeasurement:'not-run'});
 }
 if(!canon.characters?.length){
  // Inventory is known, but ownership does not tell us who or what it depicts.
  issue('CHARACTER_CANON_UNREVIEWED');
 }
 for(const w of canon.wardrobe??[]){
  if(!object(w)||!validId(w.id)||looks.has(w.id)||!isIdIn(castMap,w.characterId)||!clean(w.clothing)){
   issue('INVALID_WARDROBE_CANON',null,'block');continue;
  }
  const refs=rows(w.references,w.characterId,w.id);
  looks.set(w.id,{id:w.id,characterId:w.characterId,...textFields(w,['clothing','footwear','accessories','fabric','movement']),
   references:refs,evidence:'operator-defined-look',fabricSimulation:'not-run'});
 }
 const sceneId=new Set(scenes.map(s=>s.id)),canonShots=new Map();
 for(const s of canon.shots??[]){
  if(!object(s)||!sceneId.has(s.id)||canonShots.has(s.id)||!list(s.cast,32)
   ||(s.approvedWardrobeChanges!==undefined&&!list(s.approvedWardrobeChanges,32))){
   issue('INVALID_SHOT_CANON',null,'block');continue;
  }
  canonShots.set(s.id,s);
 }
 const priorLooks=new Map();
 const shots=scenes.map((scene)=>{
  const spec=canonShots.get(scene.id);
  if(!spec){
   if(castMap.size)issue('SHOT_CAST_UNREVIEWED',scene.id);
   return {id:scene.id,cast:[],status:'unreviewed'};
  }
  const changeMap=new Map();
  for(const c of spec.approvedWardrobeChanges??[]){
   if(!object(c)||!isIdIn(castMap,c.characterId)||changeMap.has(c.characterId)||
    !isIdIn(looks,c.from)||!isIdIn(looks,c.to)||c.from===c.to||!clean(c.reason)||
    looks.get(c.from).characterId!==c.characterId||looks.get(c.to).characterId!==c.characterId){
    issue('INVALID_APPROVED_WARDROBE_CHANGE',scene.id,'block');continue;
   }
   changeMap.set(c.characterId,c);
  }
  const roster=[],seen=new Set(),usedChanges=new Set();
  for(const a of spec.cast){
   const actor=object(a)&&castMap.get(a.characterId);
   if(!actor||seen.has(a.characterId)){
    issue('UNKNOWN_OR_DUPLICATE_SHOT_CHARACTER',scene.id,'block');continue;
   }
   seen.add(actor.id);
   if((a.view!==undefined&&!views.includes(a.view))||(a.framing!==undefined&&!framing.includes(a.framing))
      ||(a.expression!==undefined&&!clean(a.expression,64))){
    issue('INVALID_SHOT_CHARACTER_DIRECTION',scene.id,'block',actor.id);continue;
   }
   const look=isIdIn(looks,a.wardrobeId)&&looks.get(a.wardrobeId);
   if(a.wardrobeId!==undefined&&(!look||look.characterId!==actor.id)){
    issue('WRONG_CHARACTER_WARDROBE',scene.id,'block',actor.id);continue;
   }
   const previous=priorLooks.get(actor.id)??null;
   const next=look?.id??previous;
   const change=changeMap.get(actor.id);
   let wardrobeContinuity=previous===null?'first-look':'carry';
   if(next===null)issue('SHOT_WARDROBE_UNREVIEWED',scene.id,'review',actor.id);
   if(previous!==null&&next!==previous){
    if(change?.from===previous&&change.to===next){
     wardrobeContinuity='authorized-change';
     usedChanges.add(actor.id);
    }else{
     wardrobeContinuity='unexpected-change';
     issue('UNAPPROVED_WARDROBE_DRIFT',scene.id,'block',actor.id);
    }
   }
   if(next!==null&&wardrobeContinuity!=='unexpected-change')priorLooks.set(actor.id,next);
   const sceneRefs=scene.policy?.referenceIds??scene.referenceIds;
   const allowedRef=r=>!Array.isArray(sceneRefs)||sceneRefs.includes(r.id);
   const activeLook=looks.get(next);
   const available=actor.references.filter(allowedRef);
   const exact=available.filter(r=>(!a.view||viewFits(r.view,a.view))&&(!a.framing||r.framing===a.framing));
   const expression=clean(a.expression,64);
   if(!exact.length){
    issue('MISSING_SHOT_IDENTITY_REFERENCE',scene.id,'review',actor.id);
    need(actor.id,a.view??'front',a.framing??'close-up',expression,scene.id);
   }
   const expressionReferences=exact.filter(r=>expression&&r.expression?.toLowerCase()===expression.toLowerCase());
   if(expression&&expressionReferences.length===0){
    issue('UNREFERENCED_EXPRESSION',scene.id,'review',actor.id);
    need(actor.id,a.view??'front',a.framing??'close-up',expression,scene.id);
   }
   const lookCoverage=(activeLook?.references??[]).filter(allowedRef).filter(r=>!a.view||viewFits(r.view,a.view));
   if(activeLook&&!lookCoverage.length)issue('MISSING_SHOT_WARDROBE_REFERENCE',scene.id,'review',actor.id);
   roster.push({characterId:actor.id,role:actor.role,wardrobeId:next,view:a.view??null,framing:a.framing??null,expression,
    wardrobeContinuity,wardrobeChangeReason:usedChanges.has(actor.id)?clean(change.reason):null,
    identityReferenceIds:exact.map(r=>r.id),fallbackIdentityReferenceIds:exact.length?[]:available.map(r=>r.id),
    expressionReferenceIds:expressionReferences.map(r=>r.id),wardrobeReferenceIds:lookCoverage.map(r=>r.id)});
  }
  for(const key of changeMap.keys())if(!usedChanges.has(key))issue('UNTETHERED_WARDROBE_CHANGE_APPROVAL',scene.id,'block',key);
  return {id:scene.id,cast:roster,status:issues.some(q=>q.shotId===scene.id&&q.severity==='block')?'blocked':'planned-from-canon'};
 });
 return {characters:[...castMap.values()],wardrobe:[...looks.values()],shots,issues,evidence:'operator-annotations-only',identityMeasurement:'not-run',
  assetPreparation:[...backlog.values()].sort((a,b)=>Number(Boolean(b.shotId))-Number(Boolean(a.shotId))||Number(Boolean(b.expression))-Number(Boolean(a.expression)))};
}
