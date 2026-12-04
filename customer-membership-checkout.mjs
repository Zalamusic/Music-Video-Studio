import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { quoteGlamourTerm } from './cutloopz-glamour-membership.js';
import { createLiveMembershipPayPalRequest } from './customer-membership-paypal-live.mjs';
import { createMembershipPaymentVerifier, verifiedMembershipOrder } from './customer-membership-payment.mjs';
const valid = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x);
const terms=new Set(['month1','month3','month6','year1']);

function membershipReturnUrl(env) {
 try {
  const u=new URL(env.CUTLOOPZ_MEMBERSHIP_RETURN_URL ||
    new URL('/glamour-dashboard.html',env.CUTLOOPZ_APP_URL || env.RENDER_EXTERNAL_URL || 'https://cutloopz.com'));
  if (u.protocol!=='https:' || u.username || u.password || u.search || u.hash || u.pathname!=='/glamour-dashboard.html')return null;
  return u;
 } catch {return null;}
}
function approvalUrl(links) {
 try{
  const u=new URL(links?.find(l=>l.rel==='approve'||l.rel==='payer-action')?.href);
  return u.protocol==='https:' && !u.username && !u.password && !u.port &&
   ['www.paypal.com','paypal.com'].includes(u.hostname)?u.href:null;
 }catch{return null;}
}
export function mountMembershipCheckout({app,authenticatedUser,store,directory,env=process.env,requestOverride,clock=Date.now}) {
 const returnUrl=membershipReturnUrl(env);
 const explicitLive=env.CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED==='true' ||
   (env.CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED!=='false' && env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true' && env.PAYPAL_ENV==='live');
 const clientId=env.PAYPAL_LIVE_CLIENT_ID || (env.PAYPAL_ENV==='live' && env.PAYPAL_CLIENT_ID);
 const secret=env.PAYPAL_LIVE_CLIENT_SECRET || (env.PAYPAL_ENV==='live' && (env.PAYPAL_CLIENT_SECRET || env.PAYPAL_SECRET));
 const merchantId=env.PAYPAL_LIVE_MERCHANT_ID || (env.PAYPAL_ENV==='live' && env.PAYPAL_MERCHANT_ID);
 const enabled=!!(returnUrl && explicitLive && clientId && secret && merchantId && typeof authenticatedUser==='function');
 const request=enabled?(requestOverride || createLiveMembershipPayPalRequest({enabled,clientId,secret,clock})):null;
 const verify=enabled?createMembershipPaymentVerifier({enabled,request,merchantId,store}):null;
 const root=path.join(directory,'checkout-orders'),locks=new Map();
 const file=id=>path.join(root,id+'.json');
 async function save(order){const tmp=file(order.id)+'.'+randomUUID();try{await fs.writeFile(tmp,JSON.stringify(order),{flag:'wx',mode:0o600});await fs.rename(tmp,file(order.id));}finally{await fs.rm(tmp,{force:true});}}
 async function find(id){try{return JSON.parse(await fs.readFile(file(id),'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
 function route(fn){return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!enabled)return res.sendStatus(503);
  const origin=req.get('origin');
  if(!req.is('application/json') || req.get('sec-fetch-site')==='cross-site' || (origin && origin!==returnUrl.origin))return res.sendStatus(403);
  try{
   const user=await authenticatedUser(req);if(!valid(user?.id))return res.sendStatus(401);
   await fs.mkdir(root,{recursive:true,mode:0o700});await fn(req,res,user);
  }catch{res.status(503).json({ok:false,error:'Checkout unavailable; retry using the same order ID.'});}
 };}
 async function locked(id,fn){
  const prior=locks.get(id)||Promise.resolve(), task=prior.catch(()=>{}).then(fn);
  locks.set(id,task);try{return await task;}finally{if(locks.get(id)===task)locks.delete(id);}
 }
 app.post('/api/glamour/checkout/create',route(async(req,res,user)=>{
  const {id,termId}=req.body||{};if(!valid(id)||id.length>36||!terms.has(termId))return res.sendStatus(400);
  await locked(id,async()=>{
   let order=await find(id);
   if(!order){order={id,termId,customerId:user.id,createdAt:clock()};await save(order);}
   if(order.customerId!==user.id||order.termId!==termId)return res.sendStatus(404);
   if(!order.paypalId){
    if(clock()-order.createdAt>5*3600000)return res.sendStatus(409);
    const q=quoteGlamourTerm(termId);
    const success=new URL(returnUrl),cancel=new URL(returnUrl);
    success.searchParams.set('membershipOrder',id);cancel.searchParams.set('membershipCancelled',id);
    const p=await request('POST','/v2/checkout/orders',{intent:'CAPTURE',payment_source:{paypal:{experience_context:{return_url:success.href,cancel_url:cancel.href,user_action:'PAY_NOW',shipping_preference:'NO_SHIPPING'}}},purchase_units:[{reference_id:id,custom_id:id,payee:{merchant_id:merchantId},description:'CutLoopz Glamour prepaid membership',amount:{currency_code:'USD',value:(q.amountCents/100).toFixed(2)}}]},'glamour-create-'+id);
    if(!valid(p.id))throw Error('Invalid order');order.paypalId=p.id;order.approval=approvalUrl(p.links);await save(order);
   }
   const current=await request('GET','/v2/checkout/orders/'+order.paypalId);
   verifiedMembershipOrder({response:current,order,merchantId,states:['CREATED','SAVED','PAYER_ACTION_REQUIRED','APPROVED','COMPLETED','VOIDED']});
   res.json({ok:true,id,paypalId:order.paypalId,status:current.status,approval:approvalUrl(current.links)||(!['APPROVED','COMPLETED','VOIDED'].includes(current.status)?approvalUrl([{rel:'approve',href:order.approval}]):null)});
  });
 }));
 app.post('/api/glamour/checkout/capture',route(async(req,res,user)=>{
  const id=req.body?.id,token=req.body?.paypalId;
  if(!valid(id)||(token!==undefined&&!valid(token)))return res.sendStatus(400);
  await locked(id,async()=>{
   const order=await find(id);
   if(order?.customerId!==user.id||!valid(order.paypalId)||(token&&token!==order.paypalId))return res.sendStatus(404);
   const p=await request('GET','/v2/checkout/orders/'+order.paypalId);
   if(!['APPROVED','COMPLETED'].includes(p?.status))return res.sendStatus(409);
   verifiedMembershipOrder({response:p,order,merchantId,states:['APPROVED','COMPLETED']});
   if(p.status==='APPROVED'){
    try{await request('POST','/v2/checkout/orders/'+order.paypalId+'/capture',{},'glamour-capture-'+id);}
    catch{
     // A timeout is not proof of failure. The verification GET below
     // reconciles a completed capture or leaves the same order retryable.
    }
   }
   const result=await verify({user,order});
   res.json({ok:true,duplicate:result.duplicate,expiresAt:result.membership.expiresAt});
  });
 }));
 return enabled;
}
