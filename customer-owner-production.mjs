import {customerDelivery} from './customer-assembly.mjs';
import {fileURLToPath} from 'node:url';
import {isSameCustomerOrigin} from './customer-request-origin.mjs';
import {micros,ownerRequestId} from './customer-owner-ledger.mjs';

const terms='real-production-cost-v1';
const page=fileURLToPath(new URL('./owner-real-production.html',import.meta.url));
export function createOwnerProductionPolicy(env=process.env){
 const configured=String(env.CUTLOOPZ_OWNER_USER_ID||env.CUTLOOPZ_NOTIFICATION_OWNER_ID||'').trim();
 const id=ownerRequestId(configured)?configured:null;
 const optionalEmail=String(env.CUTLOOPZ_OWNER_EMAIL||'').trim().toLowerCase();
 const rawCap=Number(env.CUTLOOPZ_OWNER_MAX_RENDER_USD);
 const maxRenderUSD=Number.isFinite(rawCap)&&rawCap>=0.01&&rawCap<=40?Math.floor(rawCap*1e6)/1e6:0;
 return {id,maxRenderUSD,
  enabled:()=>!!id&&maxRenderUSD>0&&env.CUTLOOPZ_OWNER_PRODUCTION_ENABLED==='true'&&env.ENABLE_PAID_GENERATION==='true',
  authorized:user=>!!id&&user?.id===id&&(!optionalEmail||String(user.email||'').trim().toLowerCase()===optionalEmail)
 };
}
const visibleQuote=q=>({quoteId:q.id,title:q.plan.title,durationSeconds:q.plan.durationSeconds,orientation:q.plan.format,
 maxEstimatedRenderUSD:q.renderBudgetMicros/1e6,approvalMicros:q.renderBudgetMicros,expiresAt:q.expiresAt,terms,currency:'USD',
 actualProviderCostUSD:null,actualCostStatus:'not-verified'});
function providerReceipts(job){
 const result=[];
 const add=(clip,id,attempt)=>{
  if(!Number.isInteger(clip?.number)||clip.number<1||clip.number>72||typeof id!=='string')return;
  const match=/^(minimax:(?:max:)?|ltx:|kling:)([A-Za-z0-9_-]{1,160})$/.exec(id);
  if(!match||result.some(x=>x.requestId===match[2]))return;
  result.push({scene:clip.number,engine:match[1].split(':')[0],attempt,requestId:match[2]});
 };
 for(const clip of job?.clips??[]){
  for(const [i,retry] of (clip.retryHistory??[]).entries())add(clip,retry?.pilotId,i+1);
  add(clip,clip.pilotId,(clip.retryHistory?.length??0)+1);
 }
 return result;
}
export function mountOwnerProduction(app,{authenticatedUser,orders,experience,prepareOrder,policy,deliveryRoot,coordinator,onError=()=>{}}){
 if(!policy||typeof authenticatedUser!=='function'||!orders?.ownerLifecycle||!experience?.status||typeof prepareOrder!=='function')
  throw Error('Trusted owner production dependencies required');
 const root='/api/customer/owner/production';
 const guard=async(req,res,next)=>{
  res.set('Cache-Control','private, no-store').set('X-Robots-Tag','noindex, nofollow, noarchive');
  try{
   const user=await authenticatedUser(req);
   if(!user?.id){
    return req.path==='/owner-real-production.html'?res.redirect(303,'/account.html?return=owner-production'):res.sendStatus(401);
   }
   if(!policy.authorized(user))return res.sendStatus(404);
   req.ownerArtist=user;next();
  }catch{return res.sendStatus(503);}
 };
 app.get('/owner-real-production.html',guard,(_req,res)=>res.sendFile(page));
 app.get(root+'/config',guard,(_req,res)=>res.json({enabled:policy.enabled(),maxEstimatedRenderUSD:policy.maxRenderUSD,terms,currency:'USD'}));
 const mutation=handler=>async(req,res)=>{
  if(!isSameCustomerOrigin(req)||req.get('X-CutLoopz-Owner-Production')!==terms)return res.sendStatus(403);
  if(!req.is('application/json'))return res.sendStatus(415);
  if(!policy.enabled())return res.status(503).json({error:'Owner production is not enabled and no render was submitted.'});
  try{return res.json(await handler(req));}
  catch(e){onError(e);return res.status(400).json({error:e?.expose===true?e.message:'Owner production request could not be completed. Check the saved inputs and try again.'});}
 };
 app.post(root+'/quotes',guard,mutation(async req=>{
  const body=req.body||{};
  const prepared=await prepareOrder(req.ownerArtist,{...body,title:typeof body.title==='string'?body.title.trim().slice(0,120)||'Owner Production Test':'Owner Production Test'});
  if(!policy.enabled())throw Error('Owner production disabled');
  const budgetMicros=micros(prepared.renderBudgetUSD);
  if(!Number.isSafeInteger(budgetMicros)||budgetMicros<1||budgetMicros>micros(policy.maxRenderUSD))
   throw Object.assign(Error('The selected production exceeds the operator cap. Choose a shorter duration.'),{expose:true});
  return visibleQuote(orders.ownerLifecycle.quote(req.ownerArtist.id,prepared.plan,budgetMicros));
 }));
 app.post(root+'/quotes/:id/approve',guard,mutation(async req=>{
  const {approvalMicros,approvalTerms,approvePaidRender}=req.body||{};
  if(!ownerRequestId(req.params.id)||approvePaidRender!==true||approvalTerms!==terms||!Number.isSafeInteger(approvalMicros)||approvalMicros<1)
   throw Object.assign(Error('Explicit confirmation of the real provider render and exact quote is required.'),{expose:true});
  const o=orders.ownerLifecycle.approve(req.ownerArtist.id,req.params.id,approvalMicros,micros(policy.maxRenderUSD));
  return {id:o.id,statusUrl:root+'/orders/'+encodeURIComponent(o.id)};
 }));
 const responseFor=async(user,o,{includeReceipts=false}={})=>{
  const status=await experience.status(user,o.id);
  if(status.state==='complete'&&deliveryRoot){
   try{await customerDelivery({orders,user,id:o.id,root:deliveryRoot});}catch{status.state='unavailable';status.message='The video has expired or is no longer available.';}
  }
  let receipts=[];
  if(includeReceipts&&o.jobId&&typeof coordinator?.read==='function'){
   try{const job=await coordinator.read(o.jobId);if(job?.id===o.jobId)receipts=providerReceipts(job);}
   catch(e){onError(e);}
  }
  return {...status,...(includeReceipts?{providerRequests:receipts}:{}),title:String(o.plan.title||'Owner Production Test').slice(0,120),durationSeconds:o.plan.durationSeconds,
   authorizationType:'owner-test',paid:false,maxEstimatedRenderUSD:o.ownerAuthorization.renderBudgetMicros/1e6,
   actualProviderCostUSD:null,actualCostStatus:'not-verified',approvedAt:o.ownerAuthorization.approvedAt,
   resultUrl:status.state==='complete'?'/cinema.html?order='+encodeURIComponent(o.id):null};
 };
 app.get(root+'/orders',guard,async(req,res)=>{
  try{
   const ordersOut=orders.list(req.ownerArtist.id).filter(o=>o.ownerAuthorization).slice(0,10);
   return res.json({orders:await Promise.all(ordersOut.map(o=>responseFor(req.ownerArtist,o)))});
  }catch(e){onError(e);return res.sendStatus(503);}
 });
 app.get(root+'/orders/:id',guard,async(req,res)=>{
  try{
   if(!ownerRequestId(req.params.id))return res.sendStatus(404);
   const o=orders.get(req.params.id);
   if(o?.userId!==req.ownerArtist.id||!o.ownerAuthorization)return res.sendStatus(404);
   return res.json(await responseFor(req.ownerArtist,o,{includeReceipts:true}));
  }catch(e){onError(e);return res.sendStatus(503);}
 });
}
