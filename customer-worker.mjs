// Single worker per persistent deployment; no automatic retry of uncertain submissions.
export function createCustomerWorker({orders,experience,coordinator,assemble,prepareContinuity,enabled=()=>false}) {
 let busy=false;
 return {async runOnce(){if(!enabled()||busy)return {state:'idle'};busy=true;try{
 const o=orders.nextWork();if(!o)return {state:'idle'};
 const user={id:o.userId};
 try{
 if(!o.jobId){await experience.dispatch(user,o.id);return {state:'dispatched'};}
 const j=await coordinator.read(o.jobId);
 if(j.status==='ready'){
 const artifact=await assemble(j);
 if(!artifact?.path||artifact.verified!==true)throw Error('Assembly verification required');
 orders.finish(o.id,artifact.path);return {state:'complete'};
 }
 if(['failed','needs-review','dry-run'].includes(j.status)){orders.review(o.id,j.status==='failed'?'failed':'review');return {state:'needs-review'};}
 const index=j.clips?.findIndex(c=>c.status!=='ready')??-1;
 if(index>0&&j.clips[index].status==='created'&&j.clips[index].frameContinuation===true){
 if(typeof prepareContinuity!=='function')throw Error('Trusted continuity preparation required');
 await prepareContinuity({jobId:o.jobId,sceneIndex:index});
 if(!enabled())return {state:'idle'};
 }
 await experience.tick(user,o.id);return {state:'advanced'};
 }catch(e){orders.review(o.id);return {state:'needs-review'};}
 }finally{busy=false;}}};
}
