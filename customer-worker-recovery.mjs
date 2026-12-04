// Caller holds the kernel worker guard. Never re-submit a paid side effect with
// an unknown outcome. Bound receipts remain in the job ledger for polling.
export async function reconcileInterruptedOrders({orders,coordinator,onError=()=>{}}){
 if(typeof orders.pendingRecovery!=='function')return {reviewed:0,resumable:0};
 let reviewed=0,resumable=0;
 for(const entry of orders.pendingRecovery()){
  if(entry.reviewRequired)continue;
  if(entry.claimed&&!entry.jobId){orders.review(entry.id);reviewed++;continue;}
  if(!entry.jobId)continue; // New paid/authorized order; no prior provider call.
  try{
   const job=await coordinator.read(entry.jobId);
   if(!Array.isArray(job.clips)||!job.clips.length||job.status==='submitting'||
      job.status==='needs-review'||job.clips.some(c=>c.status==='submitting'||c.status==='needs-review'||
        (['submitted','processing','ready'].includes(c.status)&&!c.pilotId))){
    orders.review(entry.id);reviewed++;
   }else if(job.status==='failed'||job.status==='dry-run'){orders.review(entry.id,job.status==='failed'?'failed':undefined);reviewed++;}
   else resumable++;
  }catch(error){
   onError(error);
   orders.review(entry.id);reviewed++;
  }
 }
 return {reviewed,resumable};
}
