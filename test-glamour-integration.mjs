import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,writeFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import express from 'express';
import {createGlamourMembershipStore,membershipActive} from './cutloopz-glamour-membership.js';
import {mountMembershipCheckout} from './customer-membership-checkout.mjs';
import {createGlamourWardrobe,mountGlamourWardrobe} from './customer-glamour-wardrobe.mjs';
import {openOrders} from './customer-orders-store.mjs';
import {notificationURL} from './customer-notification-policy.mjs';
import {composeCustomerRuntime} from './customer-runtime-composition.mjs';
import {buildGlamourReminders} from './customer-glamour-reminders.mjs';

const root=await realpath(await mkdtemp(path.join(tmpdir(),'cutloopz-glamour-test-')));
const directory=path.join(root,'glamour-memberships');
const store=createGlamourMembershipStore({directory});
const customers={alice:{id:'alice',email:'alice@example.test'},bob:{id:'bob',email:'bob@example.test'}};
const account=req=>customers[req.get('x-test-user')]||null;
const fake=new Map();let captureCalls=0,timeout=false;
const merchantId='TEST_MERCHANT';
const checkoutEnv={PAYPAL_ENV:'live',CUTLOOPZ_LIVE_CHECKOUT_ENABLED:'true',PAYPAL_CLIENT_ID:'testing',PAYPAL_CLIENT_SECRET:'testing',PAYPAL_MERCHANT_ID:merchantId,CUTLOOPZ_APP_URL:'https://studio.example.test'};
const request=async(method,route,body,idempotencyKey)=>{
 const id=route.split('/')[4];
 if(method==='GET')return structuredClone(fake.get(id));
 if(route==='/v2/checkout/orders'){
  assert.equal(body.intent,'CAPTURE');assert.equal(body.purchase_units[0].amount.value,'24.99');
  assert.match(body.payment_source.paypal.experience_context.return_url,/^https:\/\/studio\.example\.test\/glamour-dashboard\.html\?membershipOrder=/);
  assert.match(idempotencyKey,/^glamour-create-/);
  const unit=body.purchase_units[0],orderId='ORDER_'+unit.reference_id;
  fake.set(orderId,{id:orderId,intent:'CAPTURE',status:'CREATED',purchase_units:[{...unit,payee:{merchant_id:merchantId}}],links:[{rel:'approve',href:'https://www.paypal.com/checkoutnow?token='+orderId}]});
  return {id:orderId};
 }
 assert.match(route,/\/capture$/);assert.match(idempotencyKey,/glamour-capture-/);
 const order=fake.get(id);
 captureCalls++;
 order.status='COMPLETED';
 order.purchase_units[0].payments={captures:[{status:'COMPLETED',id:'CAPTURE_'+id,amount:order.purchase_units[0].amount,create_time:new Date().toISOString()}]};
 if(timeout)throw Error('Simulated lost response after capture');
 return {id};
};
const app=express();app.use(express.json());
assert.equal(mountMembershipCheckout({app,authenticatedUser:account,store,directory,env:checkoutEnv,requestOverride:request}),true);
const wardrobe=createGlamourWardrobe({root,outputDirectory:root,store});
mountGlamourWardrobe({app,authenticatedUser:account,wardrobe});
const server=app.listen(0,'127.0.0.1');
let appOrders;
try{
 await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
 const api=(route,{method='POST',user='alice',origin='https://studio.example.test',body}={})=>fetch(`http://127.0.0.1:${server.address().port}/api/glamour/${route}`,{method,headers:{Origin:origin,'x-test-user':user,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const build=(id='client-01',opts={})=>api('checkout/create',{body:{id,termId:'month1'},...opts});
 const capture=(id='client-01',opts={})=>api('checkout/capture',{body:{id},...opts});
 assert.equal((await build('client-01',{user:'unknown'})).status,401);
 assert.equal((await build('client-01',{origin:'https://invalid.example.test'})).status,403);
 const session=await build();assert.equal(session.status,200);
 assert.match((await session.json()).approval, /^https:\/\/www\.paypal\.com\//);
 assert.equal((await capture()).status,409);
 assert.equal((await capture('client-01',{user:'bob'})).status,404);
 assert.equal((await capture('client-01',{body:{id:'client-01',paypalId:'ORDER_other'}})).status,404);
 const paypal=fake.get('ORDER_client-01');
 paypal.status='APPROVED';
 paypal.purchase_units[0].amount.value='0.01';
 assert.equal((await capture()).status,503);
 assert.equal(captureCalls,0);
 paypal.purchase_units[0].amount.value='24.99';
 paypal.purchase_units[0].payee.merchant_id='DONT_PAY';
 assert.equal((await capture()).status,503);
 assert.equal(captureCalls,0);
 paypal.purchase_units[0].payee.merchant_id=merchantId;
 timeout=true;
 const good=await capture();assert.equal(good.status,200);assert.equal((await good.json()).duplicate,false);
 assert.equal(captureCalls,1);
 assert.equal((await (await capture()).json()).duplicate,true);
 assert.equal(captureCalls,1);
 const restored=createGlamourMembershipStore({directory});
 const member=await restored.get('alice');
 assert(membershipActive(member));
 assert.equal(await wardrobe.prepare('bob',{photoIds:['x','y'],durationSeconds:15}),null);
 await assert.rejects(wardrobe.prepare('bob',{photoIds:['x','y'],durationSeconds:15,wardrobeAssignments:[0,1,1]}),/active Glamour/);
 const photoRoot=path.join(root,'customer-assets','alice');
 const manifestRoot=path.join(root,'approved-manifests','assets','alice');
 await mkdir(photoRoot,{recursive:true});await mkdir(manifestRoot,{recursive:true});
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-filter_threads','1','-f','lavfi','-i','color=blue:s=512x512','-frames:v','1','-threads','1','-f','image2',path.join(photoRoot,'lookA.png')]);
 const photo=path.join(photoRoot,'lookA.png');
 await writeFile(path.join(manifestRoot,'lookA.json'),JSON.stringify({userId:'alice',kind:'image',path:photo}));
 // Actual registry assets intentionally have extensionless immutable names.
 const {rename}=await import('node:fs/promises');
 await rename(photo,path.join(photoRoot,'lookA'));
 await writeFile(path.join(manifestRoot,'lookA.json'),JSON.stringify({userId:'alice',kind:'image',path:path.join(photoRoot,'lookA')}));
 const looks=[{assetId:'lookA',label:'Cobalt jacket'}];
 const put=async(body,user='alice')=>api('wardrobe',{method:'PUT',user,body});
 assert.equal((await put({looks})).status,200);
 assert.equal((await put({looks},'bob')).status,400);
 assert.deepEqual((await (await api('wardrobe',{method:'GET'})).json()).looks,looks);
 assert.deepEqual((await (await api('wardrobe',{method:'GET',user:'bob'})).json()).looks,[]);
 const schedule=await wardrobe.prepare('alice',{photoIds:['studioLead','lookA'],durationSeconds:15,wardrobeAssignments:[0,1,1]});
 assert.deepEqual(schedule.map(x=>x.label),['Look 1','Cobalt jacket','Cobalt jacket']);
 await assert.rejects(wardrobe.prepare('alice',{photoIds:['studioLead','lookA'],durationSeconds:15,wardrobeAssignments:[0,1,2]}),/Unknown wardrobe look/);

 // The real public production quote validates the owned media and freezes the
 // wardrobe schedule. No provider (including PayPal) should be reached here.
 const lead=path.join(photoRoot,'lead.png'), audio=path.join(photoRoot,'song.wav');
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-filter_threads','1','-f','lavfi','-i','color=red:s=512x512','-frames:v','1','-threads','1','-f','image2',lead]);
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=16','-c:a','pcm_s16le',audio]);
 await writeFile(path.join(manifestRoot,'lead.json'),JSON.stringify({userId:'alice',kind:'image',path:lead}));
 await writeFile(path.join(manifestRoot,'song.json'),JSON.stringify({userId:'alice',kind:'audio',path:audio}));
 let providerCalls=0;
 const forbid=()=>{providerCalls++;throw Error('No external calls allowed in test');};
 const runtime=await composeCustomerRuntime({env:{
  ...checkoutEnv,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,OUTPUT_DIR:root,FAL_KEY:'fixture',CUTLOOPZ_PRICING_VERIFIED:'true',
  CUTLOOPZ_MINIMAX_5S_USD:'0.65',CUTLOOPZ_LTX_5S_USD:'0.70'
 },fal:{queue:{submit:forbid,status:forbid,result:forbid},storage:{upload:forbid}},fetchImpl:forbid});
 const body={songId:'song',photoIds:['lead','lookA'],audioRightsConfirmed:true,durationSeconds:15,wardrobeAssignments:[0,1,1]};
 const quote=await runtime.prepareOrder(customers.alice,body);
 assert.deepEqual(quote.plan.wardrobeLooks,schedule);
 assert.equal(quote.plan.photoPaths[1],path.join(photoRoot,'lookA'));
 const directed=await runtime.prepare({...quote,id:'fixture-job'});
 assert.deepEqual(directed.lookFramePaths,[lead,path.join(photoRoot,'lookA'),path.join(photoRoot,'lookA')]);
 assert.equal(directed.sceneIntelligence[1].blocking.wardrobe,'Cobalt jacket');
 assert.equal(directed.sceneIntelligence[1].blocking.changeLook,true);
 assert.equal(directed.sceneIntelligence[2].blocking.changeLook,false);
 assert.equal(providerCalls,0);
 await assert.rejects(runtime.prepareOrder(customers.bob,body),/active Glamour/);
 appOrders=openOrders(path.join(root,'accounts-push.sqlite'));
 const notes=[],emails=[];let now;
 function reminders(){return buildGlamourReminders({store:restored,outputDirectory:root,clock:()=>now,recordInApp:note=>{notes.push(note);return appOrders.recordMembershipReminder(note);},sendMail:item=>{emails.push(item);},listCustomers:async()=>Object.values(customers)});}
 const expiry=Date.parse(member.expiresAt);
 for(const [days,stage] of [[19,20],[9,10],[2,3],[-0.1,0]]){
  now=expiry-days*86400000;
  await reminders().tick();
  await reminders().tick(); // fresh controller verifies persisted dedupe
  assert.equal(notes.at(-1).kind,'glamour-expiry-'+stage);
 }
 const storedNotifications=appOrders.notifications('alice');
 assert.equal(storedNotifications.length,4);
 assert(storedNotifications.every(n=>notificationURL(n)==='/glamour-dashboard.html'));
 assert.equal(appOrders.notifications('bob',{owner:true}).length,0);
 assert.equal(notes.length,4);assert.equal(emails.length,4);assert(emails.every(item=>item.email===customers.alice.email));
 assert(!membershipActive(member,new Date(expiry)));
 console.log('PASS Glamour: HTTP auth + ownership, tampered amount/payee blocked before capture, post-timeout verification, replay/restart, owned image upload manifest, production quote and autonomous local director with frozen scene schedule and zero provider calls, expiration, durable in-app/email reminder dedupe');
}finally{await new Promise(resolve=>server.close(resolve));appOrders?.close();await rm(root,{recursive:true,force:true});}
