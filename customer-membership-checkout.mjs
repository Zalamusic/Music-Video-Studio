import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { quoteGlamourTerm } from './cutloopz-glamour-membership.js';
import { createLiveMembershipPayPalRequest } from './customer-membership-paypal-live.mjs';
import { createMembershipPaymentVerifier } from './customer-membership-payment.mjs';
const valid = x => typeof x === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(x);
export function mountMembershipCheckout({app,authenticatedUser,store,directory,env=process.env}) {
 const returnUrl=env.CUTLOOPZ_MEMBERSHIP_RETURN_URL;
 const enabled=returnUrl==='https://cutloopz.com/glamour-dashboard.html' && env.CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED==='true' && !!(env.PAYPAL_LIVE_CLIENT_ID && env.PAYPAL_LIVE_CLIENT_SECRET && env.PAYPAL_LIVE_MERCHANT_ID);
 const request=enabled?createLiveMembershipPayPalRequest({enabled,clientId:env.PAYPAL_LIVE_CLIENT_ID,secret:env.PAYPAL_LIVE_CLIENT_SECRET}):null;
 const verify=enabled?createMembershipPaymentVerifier({enabled,request,merchantId:env.PAYPAL_LIVE_MERCHANT_ID,store}):null;
 const root=path.join(directory,'checkout-orders');
 const file=id=>path.join(root,id+'.json');
 async function save(order){const tmp=file(order.id)+'.'+randomUUID();try{await fs.writeFile(tmp,JSON.stringify(order),{flag:'wx',mode:0o600});await fs.rename(tmp,file(order.id));}finally{await fs.rm(tmp,{force:true});}}
 function route(fn){return async(req,res)=>{res.set('Cache-Control','private, no-store');if(!enabled)return res.sendStatus(503);if(!req.is('application/json') || req.get('sec-fetch-site')==='cross-site')return res.sendStatus(403);try{const user=await authenticatedUser(req);if(!valid(user?.id))return res.sendStatus(401);await fs.mkdir(root,{recursive:true,mode:0o700});await fn(req,res,user);}catch{res.status(503).json({ok:false,error:'Checkout unavailable; retry using the same order ID.'});}};}
 async function locked(id,fn){const lock=file(id)+'.lock';await fs.mkdir(lock);try{return await fn();}finally{await fs.rmdir(lock);}}
 app.post('/api/glamour/checkout/create',route(async(req,res,user)=>{
 const {id,termId}=req.body||{};if(!valid(id)||id.length>36||!['month1','month3','month6','year1'].includes(termId))return res.sendStatus(400);
 await locked(id,async()=>{let order;try{order=JSON.parse(await fs.readFile(file(id),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;order={id,termId,customerId:user.id,createdAt:Date.now()};await save(order);}
 if(order.customerId!==user.id||order.termId!==termId)return res.sendStatus(404);
 if(!order.paypalId){if(Date.now()-order.createdAt>5*3600000)return res.sendStatus(409);const q=quoteGlamourTerm(termId);const p=await request('POST','/v2/checkout/orders',{intent:'CAPTURE',application_context:{return_url:returnUrl,cancel_url:returnUrl,user_action:'PAY_NOW'},purchase_units:[{reference_id:id,custom_id:id,amount:{currency_code:'USD',value:(q.amountCents/100).toFixed(2)}}]},'glamour-create-'+id);if(!valid(p.id))throw Error('Invalid order');order.paypalId=p.id;await save(order);}
 const current=await request('GET','/v2/checkout/orders/'+order.paypalId);
 const approval=current.links?.find(l=>l.rel==='approve'||l.rel==='payer-action')?.href;
 res.json({ok:true,id,paypalId:order.paypalId,status:current.status,approval});});
 }));
 app.post('/api/glamour/checkout/capture',route(async(req,res,user)=>{
 const id=req.body?.id;if(!valid(id))return res.sendStatus(400);
 await locked(id,async()=>{let order;try{order=JSON.parse(await fs.readFile(file(id),'utf8'));}catch(e){if(e.code==='ENOENT')return res.sendStatus(404);throw e;}if(order.customerId!==user.id||!valid(order.paypalId))return res.sendStatus(404);
 const p=await request('GET','/v2/checkout/orders/'+order.paypalId);if(p.status==='APPROVED')await request('POST','/v2/checkout/orders/'+order.paypalId+'/capture',{},'glamour-capture-'+id);else if(p.status!=='COMPLETED')return res.sendStatus(409);
 const result=await verify({user,order});res.json({ok:true,duplicate:result.duplicate,expiresAt:result.membership.expiresAt});});
 }));
 return enabled;
}
