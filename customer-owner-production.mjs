import {customerDelivery} from './customer-assembly.mjs';
import {constants} from 'node:fs';
import {open,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {isSameCustomerOrigin} from './customer-request-origin.mjs';
import {micros,ownerRequestId} from './customer-owner-ledger.mjs';
import {MINIMAX_MODEL,LEGACY_MINIMAX_MODEL} from './cutloopz-minimax-adapter.mjs';
import {LTX_MODEL} from './cutloopz-ltx-adapter.mjs';
import {KLING_MODEL} from './cutloopz-kling-adapter.mjs';

const terms='real-production-cost-v1';
const page=fileURLToPath(new URL('./owner-real-production.html',import.meta.url));
export function createOwnerProductionPolicy(env=process.env){
 const configured=String(env.CUTLOOPZ_OWNER_USER_ID||env.CUTLOOPZ_NOTIFICATION_OWNER_ID||'').trim();
 const id=ownerRequestId(configured)?configured:null;
 const optionalEmail=String(env.CUTLOOPZ_OWNER_EMAIL||'').trim().toLowerCase();
 const rawCap=Number(env.CUTLOOPZ_OWNER_MAX_RENDER_USD);
 const maxRenderUSD=Number.isFinite(rawCap)&&rawCap>=0.01&&rawCap<=40?Math.floor(rawCap*1e6)/1e6:0;
 return {id,maxRenderUSD,variablePreview:env.CUTLOOPZ_OACAA_VARIABLE_RENDERER_ENABLED==='true',
  enabled:()=>!!id&&maxRenderUSD>0&&env.CUTLOOPZ_OWNER_PRODUCTION_ENABLED==='true'&&env.ENABLE_PAID_GENERATION==='true',
  authorized:user=>!!id&&user?.id===id&&(!optionalEmail||String(user.email||'').trim().toLowerCase()===optionalEmail)
 };
}
const visibleQuote=q=>({quoteId:q.id,title:q.plan.title,durationSeconds:q.plan.durationSeconds,orientation:q.plan.format,
 maxEstimatedRenderUSD:q.renderBudgetMicros/1e6,approvalMicros:q.renderBudgetMicros,expiresAt:q.expiresAt,terms,currency:'USD',
 actualProviderCostUSD:null,actualCostStatus:'not-verified',
 ...(q.plan.oacaaVariable?{renderer:q.plan.oacaaVariable.kind,plannedShots:q.plan.oacaaVariable.shots.length}:{})});
function providerReceipts(job){
 const result=[];
 const add=(clip,id,attempt,current)=>{
  if(!Number.isInteger(clip?.number)||clip.number<1||clip.number>72||typeof id!=='string')return;
  const match=/^(minimax:(?:max:)?|ltx:|kling:)([A-Za-z0-9_-]{1,160})$/.exec(id);
  if(!match||result.some(x=>x.scene===clip.number&&x.requestId===match[2]))return;
  const endpoint=receiptEndpoints[match[1]];
  result.push({scene:clip.number,engine:match[1].split(':')[0],endpoint,attempt,
   current,requestId:match[2],pipelineStatus:current&&['created','submitted','processing','ready','failed'].includes(clip.status)?clip.status:null});
 };
 for(const clip of job?.clips??[]){
  for(const [i,retry] of (clip.retryHistory??[]).entries())add(clip,retry?.pilotId,i+1,false);
  add(clip,clip.pilotId,(clip.retryHistory?.length??0)+1,true);
 }
 return result;
}
const endpointByEngine={minimax:MINIMAX_MODEL,ltx:LTX_MODEL,kling:KLING_MODEL};
const receiptEndpoints={'minimax:max:':MINIMAX_MODEL,'minimax:':LEGACY_MINIMAX_MODEL,'ltx:':LTX_MODEL,'kling:':KLING_MODEL};
function auditPlan(job,quality,receipts=[]){
 if(!Array.isArray(job?.clips))return null;
 const start=Date.parse(job.createdAt),finish=Date.parse(quality?.completedAt);
 const {vocalPlanning}=job.clips[0]?.intelligence?.directing??{};
 const planned=job.clips.filter(c=>c.engine==='ltx'&&c.intelligence?.singing===true).length;
 const eligibleDiagnostic=!job.oacaaVariable&&vocalPlanning?.plannedSingingShots===planned&&
  ['auto','performance','story','hybrid','short-film'].includes(vocalPlanning.style)&&
  ['measured','none-detected','unknown'].includes(vocalPlanning.activity)&&
  ['picture-only-style','audio-driven-shots-planned','no-verified-audio-driven-route','audio-route-outside-reserved-budget',
   'no-local-vocal-activity-evidence','no-local-vocal-activity-detected','no-singing-shot-fit'].includes(vocalPlanning.reason);
 const text=(x,n)=>typeof x==='string'?x.replace(/[\x00-\x1f]/g,' ').slice(0,n):null;
 return {method:text(job.directionMethod,40),...(eligibleDiagnostic?{vocalPlanning:{style:vocalPlanning.style,activity:vocalPlanning.activity,
  reason:vocalPlanning.reason,plannedSingingShots:planned}}:{}),elapsedSeconds:Number.isFinite(start)&&Number.isFinite(finish)&&finish>=start?Math.round((finish-start)/1000):null,
  shots:job.clips.slice(0,72).filter(c=>Object.hasOwn(endpointByEngine,c?.engine)&&Number.isFinite(c.startSeconds)&&Number.isFinite(c.durationSeconds)).map(c=>({
   number:c.number,startSeconds:c.startSeconds,endSeconds:c.startSeconds+c.durationSeconds,
   endpoint:endpointByEngine[c.engine],recordedEndpoint:receipts.find(r=>r.scene===c.number&&r.current)?.endpoint??null,
   purpose:text(c.intelligence?.directing?.purpose,160),phase:text(c.intelligence?.directing?.phase,32),singing:c.intelligence?.singing===true,
   vocals:c.intelligence?.singing===true&&c.engine==='ltx'?(job.performanceAudioPath?'isolated-vocal-stem':'original-mix'):null,
   look:text(c.intelligence?.directing?.lookId,60),location:text(c.intelligence?.directing?.locationId,60)
  }))};
}
// Owner-only audit summary; do not send local paths, prompts or raw review text.
async function readQuality(delivered) {
 let file;
 try {
  file=await open(path.join(path.dirname(delivered.path),'production-quality.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const st=await file.stat();
  if(!st.isFile()||st.size>512*1024)return null;
  const bytes=Buffer.alloc(st.size+1);
  const r=await file.read(bytes,0,bytes.length,0);
  if(r.bytesRead!==st.size)return null;
  const q=JSON.parse(bytes.subarray(0,r.bytesRead).toString('utf8')),t=q.technical;
  if(q.version!==1||t?.status!=='verified'||t.fullDecode!==true||!Number.isInteger(t.width)||!Number.isInteger(t.height)||t.fps!==24)return null;
  const visualSamples=q.creative?.visualSamples==='reviewed';
  return {technical:'verified',width:t.width,height:t.height,fps:t.fps,
   visualSamples,lipSyncAccuracy:'not-measured',naturalMotion:'not-measured',editorialQuality:'not-assessed'};
 } catch {return null;} finally {await file?.close().catch(()=>{});}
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
 app.get(root+'/config',guard,(_req,res)=>res.json({enabled:policy.enabled(),maxEstimatedRenderUSD:policy.maxRenderUSD,terms,currency:'USD',variablePreview:policy.variablePreview===true}));
 const mutation=handler=>async(req,res)=>{
  if(!isSameCustomerOrigin(req)||req.get('X-CutLoopz-Owner-Production')!==terms)return res.sendStatus(403);
  if(!req.is('application/json'))return res.sendStatus(415);
  if(!policy.enabled())return res.status(503).json({error:'Owner production is not enabled and no render was submitted.'});
  try{return res.json(await handler(req));}
  catch(e){onError(e);return res.status(400).json({error:e?.expose===true?e.message:'Owner production request could not be completed. Check the saved inputs and try again.'});}
 };
 app.post(root+'/quotes',guard,mutation(async req=>{
  const body=req.body||{};
  const prepared=await prepareOrder(req.ownerArtist,{...body,title:typeof body.title==='string'?body.title.trim().slice(0,120)||'Owner Production Test':'Owner Production Test'},{ownerQualification:true});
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
  let quality=null,job=null,completedAt=null;
  if(status.state==='complete'&&deliveryRoot){
   try{const delivered=await customerDelivery({orders,user,id:o.id,root:deliveryRoot});if(includeReceipts){quality=await readQuality(delivered);completedAt=(await stat(delivered.path)).mtime.toISOString();}}catch{status.state='unavailable';status.message='The video has expired or is no longer available.';}
  }
  let receipts=[];
  if(includeReceipts&&o.jobId&&typeof coordinator?.read==='function'){
   try{const record=await coordinator.read(o.jobId);if(record?.id===o.jobId){job=record;receipts=providerReceipts(job);}}
   catch(e){onError(e);}
  }
  return {...status,...(includeReceipts?{providerRequests:receipts,quality,productionPlan:auditPlan(job,{completedAt},receipts)}:{}),title:String(o.plan.title||'Owner Production Test').slice(0,120),durationSeconds:o.plan.durationSeconds,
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
