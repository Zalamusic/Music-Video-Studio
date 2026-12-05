import {runSpecialist,selectSpecialists,specialists} from './specialists.mjs';
import {compileTimeline} from './timeline.mjs';
import {optimizePlan} from './constitution.mjs';
import {buildEnvironmentBible,getApprovedBackgroundCue} from './environment.mjs';
import {musicPlanSchema} from '../ocme-music-planning.mjs';
import {fingerprint,minorUSD,supportedKeys,isObject,stageId} from './canonical.mjs';

const MAX=16, AREA='cinematic-music-video', POLICY='oacaa-constitution-v1';
const planShotFields=Object.keys(musicPlanSchema.properties.scenes.items.properties);
const taskFor=s=>s.singing?'performance':s.policy?.extrasIds?.length?'ensemble':s.policy?.continuityMode==='continue'?'continuity':'narrative';
const known=key=>Object.hasOwn(specialists,key);
function currentEvidence(visual,adapter,ocme){
 const memo=new Map(), inputs=visual.planningInput;
 return visual.visual.board.map((row,i)=>{
  const shot=inputs.scenes[i],engine=shot.policy.generator,task=taskFor(shot);
  const modelRevision=ocme?.modelRevisionFor?.(engine)??null;
  const ids=(row.reviewedMemory?.education??[]).map(x=>x.id);
  const scope={engine,modelRevision,format:inputs.format,genre:inputs.music.genreChosenByArtist??inputs.music.genreSuggestion??'',task};
  const signature=fingerprint([scope,ids]);
  if(!memo.has(signature)){
   const enhanced=row.reviewedMemory?.evidenceOverlay??(modelRevision&&modelRevision!=='endpoint-label'&&adapter?adapter.retrieve(scope,{techniqueIds:ids}):null);
   memo.set(signature,enhanced??null);
  }
  return {shotId:shot.id,scope,baseline:row.reviewedMemory,reviewedOverlay:memo.get(signature)};
 });
}
function proposalPacket(visual,evidence){
 const candidate={scenes:visual.plan.scenes.map(s=>Object.fromEntries(planShotFields.map(k=>[k,k==='edit'?{transition:s.edit.transition,durationMs:s.edit.durationMs}:s[k]])))};
 // Local and test-only; do not include file paths, hashes, customer identifiers or project state.
 return {contract:'oacaa-typed-direction-v1',domain:AREA,creativeBrief:visual.plan.creativeBrief,
  draft:candidate,soundtrack:{durationMs:visual.planningInput.music.durationMs,sections:visual.planningInput.music.sections.map(x=>({id:x.id,startMs:x.startMs,endMs:x.endMs,label:x.label,energy:x.energy})),
   beats:visual.planningInput.music.beatsMs.slice(0,1400),downbeatCandidates:visual.planningInput.music.downbeatsMs.slice(0,800)},
  shotEvidence:evidence.map(x=>({shotId:x.shotId,prior:x.baseline?.reviewedTechniques??[],overlay:x.reviewedOverlay}))};
}
function findGraph(ctx,hints=[]){
 const activated=selectSpecialists(ctx);
 // Optional hints can reorder available tasks, never add privileges or skip required evaluation.
 activated.sort((a,b)=>Number(hints.includes(b))-Number(hints.includes(a)));
 if(!Array.isArray(activated)||activated.length>MAX||new Set(activated).size!==activated.length||!activated.every(known))
  throw Error('Specialist activation is outside the finite cinematic registry');
 return Object.fromEntries(activated.map(k=>[k,(specialists[k].dependsOn??[]).filter(dep=>activated.includes(dep))]));
}
async function runGraph(ctx,graph){
 const out=Object.create(null),waves=[];
 let remaining=Object.keys(graph);
 while(remaining.length){
  const ready=remaining.filter(id=>graph[id].every(dep=>Object.hasOwn(out,dep)));
  if(!ready.length)throw Error('Cinematic delegation dependency loop');
  const batch=ready.slice(0,4);waves.push(batch);
  const replies=await Promise.all(batch.map(async id=>{
   const prior=Object.fromEntries(graph[id].map(x=>[x,out[x]]));
   try{
    return await runSpecialist(id,{...ctx,prior});
   }catch{return {id,status:'unavailable',signals:[{code:'specialist-unavailable',shotId:null}],artifacts:{}};}
  }));
  batch.forEach((id,i)=>{
   const r=replies[i];
   if(!isObject(r)||r.id!==id||!['ready','review','unavailable'].includes(r.status))throw Error('Invalid specialist result');
   out[id]=r;
  });
  remaining=remaining.filter(id=>!batch.includes(id));
 }
 return {waves,results:out};
}

export function createOacaaExecutive({visualPreview,ocme,evidence,reasoning}={}){
 if(typeof visualPreview!=='function')throw Error('An existing visual preview planner is required');
 // Provider-neutral injection point: only an offline/mock or local server-owned implementation.
 // No live LLM vendor dispatch, credentials, URLs, external config or tool discovery are accepted here.
 if(reasoning&&(!supportedKeys(reasoning,['kind','propose'])||!['mock-local','offline-local'].includes(reasoning.kind)||typeof reasoning.propose!=='function'))
  throw Error('OACAA only accepts a trusted offline reasoning adapter');
 return async(input={})=>{
  if(!supportedKeys(input,['order','controls','visual','candidate','inserts','sourceByShot'])||
   (input.order?.id!==undefined&&!stageId(input.order.id)))throw Error('Unsupported executive input');
  const {order,controls,visual,candidate,inserts,sourceByShot}=input;
  let draft=await visualPreview({order,controls,visual,candidate});
  const disabled={stagingOnly:true,dispatchAllowed:false,providerNetworkCalls:0,policyVersion:POLICY};
  if(!draft.plan)return {...disabled,status:'held-for-required-evidence',reason:'No validated scene plan yet.',preview:draft};
  let memory=currentEvidence(draft,evidence,ocme),reasoningMode=candidate?'bound-imported-plan':'built-in-local';
  const notes=[];let hints=[];
  if(reasoning&&!candidate){
   try{
    // One bounded proposal, schema validation and full original visual revalidation. A candidate never calls tools.
    let timer;
    let answer;
    try{answer=await Promise.race([reasoning.propose(structuredClone(proposalPacket(draft,memory))),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Offline reasoning deadline exceeded')),5000);})]);}
    finally{clearTimeout(timer);}
    if(!supportedKeys(answer,['candidate','specialistHints'])||!isObject(answer.candidate)||
      (answer.specialistHints!==undefined&&(!Array.isArray(answer.specialistHints)||answer.specialistHints.length>MAX||!answer.specialistHints.every(known)))||Buffer.byteLength(JSON.stringify(answer))>360000)throw Error('Invalid bounded proposal');
    const next=await visualPreview({order,controls,visual,candidate:answer.candidate});
    if(next.visual.review.status==='blocked'&&draft.visual.review.status!=='blocked')throw Error('Proposal introduced a hard visual violation');
    const protectedShots=new Map(draft.visual.board.filter(s=>s.protectedFromSuggestedChange).map(s=>[s.id,s.inputRevision]));
    if(next.visual.board.some(s=>protectedShots.has(s.id)&&protectedShots.get(s.id)!==s.inputRevision))throw Error('Proposal changed protected shot');
    draft=next;
    memory=currentEvidence(draft,evidence,ocme);
    reasoningMode=reasoning.kind+'-validated';hints=answer.specialistHints??[];
   }catch{notes.push('offline-proposal-rejected-existing-validated-draft-kept');}
  }
  let timeline, recoveredClock=false;
  try{timeline=compileTimeline(draft,{inserts,sourceByShot});}
  catch{
   // Bootstrap the strict compiler only from two independently pinned clock views.
   // The constitution still evaluates the ORIGINAL draft and must accept the
   // mechanical correction without affecting protected story or camera data.
   try{
    const draftClock=structuredClone(draft);
    let derivedRepairs=0;
    for(const [i,s] of draftClock.plan.scenes.entries()){
     const locked=draft.planningInput.scenes[i],b=draft.visual.board[i];
     if(!s.edit||s.edit.atMs===locked.startMs||b.protectedFromSuggestedChange||visual?.protectedShotIds?.includes(s.id)||
      locked.id!==s.id||b.id!==s.id||b.transition?.atMs!==locked.startMs||s.startMs!==locked.startMs||
      s.endMs!==locked.endMs||s.edit.transition!==locked.policy.editTransition||s.edit.durationMs!==locked.policy.editDurationMs)continue;
     s.edit.atMs=locked.startMs;derivedRepairs++;
    }
    if(!derivedRepairs)throw Error('No mechanically repairable edit markers');
    timeline=compileTimeline(draftClock,{inserts,sourceByShot});
    recoveredClock=true;
   }catch{return {...disabled,status:'blocked-timeline-contract',reasoningMode,notes,preview:draft,
    issues:[{code:'timeline-contract-refused',severity:'block',shotId:null}]};}
  }
  const optimized=optimizePlan(draft,timeline,{creativeBrief:order.plan.creativeDirection,cameraByShot:visual?.cameraByShot,
    protectedShotIds:visual?.protectedShotIds});
  if(recoveredClock&&!optimized.passes)return {...disabled,status:'blocked-timeline-contract',reasoningMode,notes,preview:draft,
    issues:[{code:'unreconciled-derived-clock',severity:'block',shotId:null}]};
  const review=optimized.review;
  const context={visualResult:optimized.result??draft,timeline:optimized.timeline??timeline,evaluation:review,memory};
  const restored=context.visualResult,contract=context.timeline;
  const environmentBible=buildEnvironmentBible(visual?.layout,restored.visual.board);
  for(const s of restored.plan.scenes){
   if(s.extras.some(p=>!getApprovedBackgroundCue(visual?.layout,s.id,p.id))){
    review.issues.push({code:'background-role-lacks-approved-independent-direction',severity:'block',shotId:s.id,source:'constitution'});
    review.status='blocked';review.score.block++;
   }
  }
  const ceilingMinor=minorUSD(order?.renderBudgetUSD);
  // The legacy variable preview priced editorial spans. Re-price approved longer
  // source handles at the same verified quote units; never hide the extra cost.
  const costByShot={};
  for(const shot of contract.shots){
   const b=restored.visual.board.find(s=>s.id===shot.id),q=b?.visualRouting?.find(x=>x.engine===shot.engine);
   costByShot[shot.id]=minorUSD(q?.estimatedUSD/Math.ceil((shot.endMs-shot.startMs)/5000)*Math.ceil(shot.sourceMs/5000));
  }
  const costs=Object.values(costByShot);
  const estimateMinor=costs.includes(null)?null:costs.reduce((a,b)=>a+b,0);
  if(estimateMinor===null||estimateMinor>ceilingMinor){
   review.issues.push({code:'source-spans-exceed-verified-mock-budget',severity:'block',shotId:null,source:'constitution'});
   review.status='blocked';review.score.block++;
  }
  const graph=findGraph({...context,environmentBible},hints),tasks=await runGraph({...context,environmentBible},graph);
  const identityFingerprint=fingerprint({policy:POLICY,contract,board:restored.visual.board.map(s=>s.inputRevision),
   approvedFilm:restored.planningInput.music.privateMediaDigest??null,orderId:order?.id??null,environmentBible,ceilingMinor,costByShot});
  return {...disabled,status:review.status,mode:reasoningMode,notes,
   contract,review,environmentBible,corrections:{history:optimized.history,passes:optimized.passes},preview:restored,
   delegation:{selected:Object.keys(graph),waves:tasks.waves,results:tasks.results},
   checkpoint:{revisionDigest:identityFingerprint,ceilingMinor,estimateMinor,costByShot,currency:'USD',reviewState:review.status}};
 };
}
