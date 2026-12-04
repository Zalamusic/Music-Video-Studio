// Server-side bridge. Only trusted order storage and verified payment adapters may supply inputs.
export function createCustomerProduction({orders,coordinator,prepare,enabled=()=>false,ownerAuthorized=()=>false}) {
 if(!orders?.get||!orders?.claim||!orders?.attach||!coordinator?.create||!coordinator?.read||!prepare) throw Error('Missing customer production dependencies');
 async function owned(user,id){const o=await orders.get(id);if(!user?.id||!o||o.userId!==user.id)throw Error('Order unavailable');return o;}
 async function start(user,id){
  if(!enabled())throw Error('Customer production disabled');
  const o=await owned(user,id);
  const authorization=o.ownerAuthorization;
  if(authorization&&(!ownerAuthorized(user.id,o)||authorization.userId!==user.id||authorization.orderId!==o.id||authorization.approvalVersion!=='real-production-cost-v1'||authorization.renderBudgetMicros!==Math.round(o.renderBudgetUSD*1e6)||o.payment||o.captureId||o.paypalId))throw Error('Valid owner approval required');
  if(!authorization&&(o.payment?.status!=='COMPLETED'||o.payment.currency!=='USD'||!Number.isSafeInteger(o.priceCents)||o.priceCents<=0||o.payment.amountCents!==o.priceCents||!o.payment.captureId||o.payment.verified!==true))throw Error('Verified payment required');
  if(o.jobId)return {jobId:o.jobId};
  // claim must be durable and atomic across workers; uncertain claims require reconciliation.
  if(!await (authorization?orders.ownerLifecycle.claim(id,user.id):orders.claim(id,o.payment.captureId)))throw Error('Order already claimed; reconciliation required');
  const plan=await prepare(o);
  if(!enabled()||(authorization&&!ownerAuthorized(user.id,o)))throw Error('Production authorization changed');
  if(!Number.isFinite(o.renderBudgetUSD)||o.renderBudgetUSD<=0||o.renderBudgetUSD>40)throw Error('Invalid server-approved render budget');
  const job=await coordinator.create({...plan,approved:true,maximumEstimatedUSD:o.renderBudgetUSD});
  await orders.attach(id,job.id);
  return {jobId:job.id};
 }
 async function status(user,id){const o=await owned(user,id);if(!o.jobId)return {status:'awaiting-production'};const j=await coordinator.read(o.jobId);return {status:j.status==='ready'?'assembling':j.status,completedScenes:j.clips.filter(c=>c.status==='ready').length,totalScenes:j.clips.length};}
 return {start,status};
}
