import {ocmeShotTask} from './intelligence/ocme.mjs';

// A single deployment owns the persistent ledger. Jobs may progress in
// parallel, but FFmpeg/vision assembly runs one job at a time on Render's CPU.
export function createCustomerWorker({orders,experience,coordinator,assemble,ocme,prepareContinuity,enabled=()=>false,jobWorkers=1,eligible=()=>true,workOptions=()=>undefined,filmResearchSignal}) {
 let busy=false,assemblyQueue=Promise.resolve();
 const variableReviewCooldown=new Map();
 function observe(o,j,clips,outcome,issues=[]){
  if(!ocme?.enabled||!j?.ocmeIntentMode||!Array.isArray(clips))return;
  for(const clip of clips){
   if(!clip?.engine||!clip.pilotId)continue;
   try{ocme.observe({tenant:o.userId,eventKey:[j.id,clip.number,clip.pilotId,outcome].join('/'),engine:clip.engine,
    modelRevision:clip.ocme?.modelRevision,format:j.format,genre:j.ocmeGenre,task:clip.ocme?.task??ocmeShotTask(clip),outcome,issues,
    recipeIds:clip.ocme?.recipeIds??[]});}catch{} // Memory never blocks delivery or changes retries.
  }
 }
 const assembleOne=(job,order)=>{
  const result=assemblyQueue.then(()=>assemble(job,order));
  assemblyQueue=result.catch(()=>{});
  return result;
 };
 async function processOrder(o){
  if(!enabled()||!eligible(o))return {state:'idle'};
  const user={id:o.userId};
  try{
   if(!o.jobId){await experience.dispatch(user,o.id);return {state:'dispatched'};}
   const j=await coordinator.read(o.jobId);
   if(j.status==='ready'){
    const gatedFootage=!!(j.oacaaVariable||j.strictOwnerFootage);
    if(gatedFootage){
     const now=Date.now();
     for(const [id,until] of variableReviewCooldown)if(until<=now)variableReviewCooldown.delete(id);
     if(variableReviewCooldown.has(j.id))return {state:'awaiting-footage-qualification'};
    }
    let artifact;
    try{artifact=await assembleOne(j,o);}catch(e){
     if(e?.code==='OBIN_VARIABLE_QA_WAITING'&&gatedFootage){
      variableReviewCooldown.set(j.id,Date.now()+30000);
      return {state:'awaiting-footage-qualification'};
     }
     if(e.scene&&Array.isArray(e.issues))observe(o,j,(j.clips||[]).filter(c=>c.number===e.scene),'visual_review',e.issues);
     // Same corrected shot must have failed quality review again. This
     // signal cannot alter existing retry authority or customer delivery.
     if(e.code==='OBIN_SCENE_REJECTED'&&j.clips?.some(c=>c.number===e.scene&&c.pilotId===e.pilotId&&c.retryHistory?.length>0)){
      try{filmResearchSignal?.({genre:j.ocmeGenre,trigger:'repeated-quality-failure',issues:['footage-continuity-failed']});}catch{}
     }
     if(e.code!=='OBIN_SCENE_REJECTED'||!enabled()||!eligible(o)||typeof coordinator.retryRejected!=='function')throw e;
     try{await coordinator.retryRejected(j.id,{scene:e.scene,pilotId:e.pilotId,issues:e.issues});}
     catch(retry){
      if(retry?.code==='OBIN_VARIABLE_QA_WAITING'&&gatedFootage){
       variableReviewCooldown.set(j.id,Date.now()+30000);
       return {state:'awaiting-correction-authorization'};
      }
      throw retry;
     }
     return {state:'regenerating'};
    }
    if(!artifact?.path||artifact.verified!==true)throw Error('Assembly verification required');
    orders.finish(o.id,artifact.path);observe(o,j,j.clips,'technical_pass');
    for(const item of (Array.isArray(artifact.ocmeSignals)?artifact.ocmeSignals:[]).slice(0,72))observe(o,j,(j.clips||[]).filter(c=>c.number===item.number),'technical_warning',item.issues);
    return {state:'complete'};
   }
   if(['failed','needs-review','dry-run'].includes(j.status)){if(j.status==='failed')observe(o,j,(j.clips||[]).filter(c=>c.status==='failed'),'provider_failed');orders.review(o.id,j.status==='failed'?'failed':'review');return {state:'needs-review'};}
   const next=coordinator.nextScene?.(j)??j.clips?.find(c=>c.status!=='ready');
   const index=j.clips?.indexOf(next)??-1;
   if(index>0&&next.status==='created'&&next.frameContinuation===true){
    if(typeof prepareContinuity!=='function')throw Error('Trusted continuity preparation required');
    await prepareContinuity({jobId:o.jobId,sceneIndex:index});
    if(!enabled()||!eligible(o))return {state:'idle'};
   }
   await experience.tick(user,o.id);return {state:'advanced'};
  }catch(e){
   if(e?.code==='OBIN_ENDING_FRAME_WAITING')return {state:'awaiting-ending-frame-approval'};
   if(e?.code==='OBIN_SINGING_PLAN_REQUIRED')console.warn('[OBIN] Visible singing plan unavailable; order held before video provider submission.');
   orders.review(o.id);return {state:'needs-review'};
  }
 }
 async function cycle(limit){
  if(!enabled()||busy)return [];
  busy=true;
  try{
   const selected=typeof orders.nextWorkBatch==='function'&&limit>1?orders.nextWorkBatch(limit,workOptions()):[orders.nextWork(workOptions())];
   // Drain every promise before unlocking, even if a database failure is raised.
   const results=await Promise.allSettled(selected.filter(Boolean).map(processOrder));
   const failure=results.find(r=>r.status==='rejected');
   if(failure)throw failure.reason;
   return results.map(r=>r.value);
  }finally{busy=false;}
 }
 return {async runOnce(){return (await cycle(1))[0]??{state:'idle'};},async runBatch(){return cycle(jobWorkers);}};
}
