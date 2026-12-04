// A single deployment owns the persistent ledger. Jobs may progress in
// parallel, but FFmpeg/vision assembly runs one job at a time on Render's CPU.
export function createCustomerWorker({orders,experience,coordinator,assemble,prepareContinuity,enabled=()=>false,jobWorkers=1,eligible=()=>true,workOptions=()=>undefined}) {
 let busy=false,assemblyQueue=Promise.resolve();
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
    let artifact;
    try{artifact=await assembleOne(j,o);}catch(e){
     if(e.code!=='OBIN_SCENE_REJECTED'||!enabled()||!eligible(o)||typeof coordinator.retryRejected!=='function')throw e;
     await coordinator.retryRejected(j.id,{scene:e.scene,pilotId:e.pilotId,issues:e.issues});
     return {state:'regenerating'};
    }
    if(!artifact?.path||artifact.verified!==true)throw Error('Assembly verification required');
    orders.finish(o.id,artifact.path);return {state:'complete'};
   }
   if(['failed','needs-review','dry-run'].includes(j.status)){orders.review(o.id,j.status==='failed'?'failed':'review');return {state:'needs-review'};}
   const next=coordinator.nextScene?.(j)??j.clips?.find(c=>c.status!=='ready');
   const index=j.clips?.indexOf(next)??-1;
   if(index>0&&next.status==='created'&&next.frameContinuation===true){
    if(typeof prepareContinuity!=='function')throw Error('Trusted continuity preparation required');
    await prepareContinuity({jobId:o.jobId,sceneIndex:index});
    if(!enabled()||!eligible(o))return {state:'idle'};
   }
   await experience.tick(user,o.id);return {state:'advanced'};
  }catch(e){orders.review(o.id);return {state:'needs-review'};}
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
