import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import express from 'express';
import {openOrders} from './customer-orders-store.mjs';
import {createCheckout} from './customer-paypal.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {mountCustomerWebsite} from './customer-website.mjs';

const dir=await mkdtemp(join(tmpdir(),'premiere-checkout-'));
const app=express();
const orders=openOrders(join(dir,'test.sqlite'));
const mock=new Map();
let providerCreates=0,providerCaptures=0,workRequests=0,merchant='configured-merchant',value='79.99',enabled=true;
const environment='live';
const checkout=createCheckout({orders,merchantId:'configured-merchant',environment,request:async(method,path,body,key)=>{
 if(method==='POST'&&path==='/v2/checkout/orders'){
  assert.match(key,/^create-/);assert.equal(body.purchase_units[0].payee.merchant_id,'configured-merchant');
  assert.equal(body.purchase_units[0].amount.value,value);
  const paypalId='test-pp-'+(++providerCreates);
  mock.set(paypalId,{id:paypalId,status:'APPROVED',intent:body.intent,unit:body.purchase_units[0]});
  return {id:paypalId};
 }
 const paypalId=path.split('/')[4],p=mock.get(paypalId);
 assert.ok(p);
 if(method==='GET')return {id:p.id,status:p.status,intent:p.intent,purchase_units:[{...p.unit,
  payee:{merchant_id:merchant},amount:{currency_code:'USD',value},...(p.status==='COMPLETED'?{
   payments:{captures:[{id:'capture-'+paypalId,status:'COMPLETED',amount:{currency_code:'USD',value}}]}
  }:{})}]};
 assert.match(key,/^capture-/);assert.ok(path.endsWith('/capture'));providerCaptures++;p.status='COMPLETED';
 // Payment was captured, but the provider response was lost. The server must
 // reconcile via GET and persist only the authoritative result.
 throw Error('Mock transport reset after capture');
}});
const experience=createCustomerExperience({orders,checkout,production:{status:async()=>({status:'processing',completedScenes:1,totalScenes:3})},environment});
app.use(express.json());
mountCustomerWebsite(app,{orders,checkout,experience,environment,authenticatedUser:req=>req.get('x-test-user')?{id:req.get('x-test-user')}:null,
 worker:{runOnce:async()=>{workRequests++;}},root:dir,enabled:()=>enabled,
 prepareOrder:async(user,body)=>{
  assert.equal(user.id,'alice');assert.equal(body.planId,undefined);assert.equal(body.audioRightsConfirmed,true);
  return {plan:{artistName:'Test Artist',title:'No external calls',durationSeconds:body.durationSeconds},renderBudgetUSD:14};
 }});
const server=app.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const path='/api/customer/production/orders';
const call=async(route,{user='alice',body,requestOrigin}={})=>{
 const res=await fetch(origin+route,{headers:{...(requestOrigin?{origin:requestOrigin}:{}),...(user?{'x-test-user':user}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},...(body!==undefined?{method:'POST',body:JSON.stringify(body)}:{})});
 return {code:res.status,value:await res.json()};
};
try{
 const requestId=randomUUID(),body={audioRightsConfirmed:true,durationSeconds:120,requestId};
 assert.equal((await call(path,{user:null,body})).code,401);
 assert.equal((await call(path,{body,requestOrigin:'https://wrong.example'})).code,403);
 enabled=false;assert.equal((await call(path,{body})).code,503);enabled=true;
 assert.equal((await call(path,{body:{}})).code,400);
 assert.equal((await call(path,{body:{...body,durationSeconds:35}})).code,400);
 assert.equal((await call('/api/customer/pilot/orders',{body})).code,410);
 const order=(await call(path,{body,requestOrigin:origin})).value;
 assert.equal(order.title,'No external calls');assert.equal(order.durationSeconds,120);
 assert.equal(order.price,'79.99');assert.equal(order.currency,'USD');assert.equal(order.environment,'live');
 assert.equal((await call(path,{body})).value.id,order.id);assert.equal(orders.list('alice').length,1);
 assert.equal((await call(path+'/'+order.id,{user:'bob'})).code,400);
 assert.equal((await call(path+'/'+order.id+'/checkout',{user:'bob',body:{}})).code,400);
 assert.equal(providerCreates,0);
 const bound=(await call(path+'/'+order.id+'/checkout',{body:{}})).value;
 assert.equal((await call(path+'/'+order.id+'/checkout',{body:{}})).value.paypalId,bound.paypalId);
 assert.equal(providerCreates,1);
 const capturePath=path+'/'+order.id+'/capture',approve={body:{paypalId:bound.paypalId}};
 assert.equal((await call(capturePath,{body:{paypalId:'alien-pp'}})).code,400);
 merchant='wrong';assert.equal((await call(capturePath,approve)).code,400);merchant='configured-merchant';
 value='0.01';assert.equal((await call(capturePath,approve)).code,400);value='79.99';
 assert.equal(providerCaptures,0);assert.equal(orders.nextWork(),null);
 const paid=(await call(capturePath,approve)).value;
 assert.equal(paid.paid,true);assert.equal(paid.state,'queued');assert.equal(providerCaptures,1);
 assert.equal((await call(capturePath,approve)).value.paid,true);assert.equal(providerCaptures,1);
 assert.equal(orders.nextWork().id,order.id);assert.equal(workRequests,0);
 assert.equal(orders.notifications('alice').filter(n=>n.kind==='paid').length,1);
 orders.claim(order.id,orders.get(order.id).captureId);
 assert.equal((await call(path+'/'+order.id)).value.state,'preparing');
 orders.attach(order.id,randomUUID());orders.finish(order.id,'mock-delivery-file'); // first completed purchase
 for(let i=1;i<6;i++){
  const earned=orders.create('alice',{},5,7999,randomUUID(),'live'), pp='loyalty-pp-'+i, cc='loyalty-cap-'+i;
  orders.bind(earned.id,pp);orders.record(earned.id,pp,{captureId:cc,environment:'live',verified:true,status:'COMPLETED',currency:'USD',amountCents:7999});
  orders.claim(earned.id,cc);orders.attach(earned.id,randomUUID());orders.finish(earned.id,'mock-delivery-file');
 }
 const discounted=(await call(path,{body:{...body,requestId:randomUUID()}})).value;
 assert.equal(discounted.price,'63.99');
 assert.equal((await call(path,{body:{...body,requestId:randomUUID()}})).value.price,'79.99');
 value='63.99';
 const discountedPayPal=(await call(path+'/'+discounted.id+'/checkout',{body:{}})).value;
 assert.equal((await call(path+'/'+discounted.id+'/capture',{body:{paypalId:discountedPayPal.paypalId}})).value.paid,true);
 assert.equal(orders.rewards('alice',{liveEnabled:true}).rewardStatus,'redeemed');
 for(const [durationSeconds,price] of [[10,'5.99'],[15,'7.99'],[20,'9.99'],[30,'14.99'],[60,'24.99'],[360,'79.99']]){
  const quote=(await call(path,{body:{audioRightsConfirmed:true,durationSeconds,requestId:randomUUID(),priceCents:1}})).value;
  assert.equal(quote.price,price);
  assert.equal(quote.durationSeconds,durationSeconds);
  assert.equal(orders.get(quote.id).priceCents,Math.round(Number(price)*100));
 }
 console.log('Direct HTTP checkout, authorization, idempotency, pre-capture validation, post-capture reconciliation, and live reward quote/redemption passed (PayPal simulated).');
}finally{await new Promise(resolve=>server.close(resolve));orders.close();await rm(dir,{recursive:true,force:true});}
