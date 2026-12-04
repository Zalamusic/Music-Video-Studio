import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtemp,mkdir,writeFile,utimes,rm} from 'node:fs/promises';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {openOrders} from './customer-orders-store.mjs';
import {mountCustomerWebsite} from './customer-website.mjs';
import {createPushDelivery} from './customer-push.mjs';
const root=await mkdtemp(path.join(tmpdir(),'premiere-delivery-test-'));
const db=path.join(root,'db.sqlite'),orders=openOrders(db),app=express();
app.use(express.json());process.env.CUTLOOPZ_NOTIFICATION_OWNER_ID='owner';
const authenticate=async req=>['owner','artist','other'].includes(req.headers['x-fixture-user'])?{id:req.headers['x-fixture-user']}:null;
const website=mountCustomerWebsite(app,{authenticatedUser:authenticate,orders,root,prepareOrder:async()=>{},worker:{},
 experience:{status:async(_user,id)=>({id,state:orders.get(id).deliveryPath?'complete':'needs-review',message:'Fixture'})}});
const server=app.listen(0,'127.0.0.1');await once(server,'listening');
const request=(endpoint,user,init={})=>fetch('http://127.0.0.1:'+server.address().port+endpoint,{...init,headers:{...init.headers,'X-Fixture-User':user||''}});
try{
 assert.equal(orders.rewards('artist').qualifyingVideos,0);
 const endpoint=user=>'https://fcm.googleapis.com/fcm/send/'+user;
 for(const user of ['artist','owner','other'])orders.subscribePush(user,{endpoint:endpoint(user),keys:{}});
 const createdAt=new Date(Date.now()+1).toISOString();
 orders.recordSignup({id:'newArtist',createdAt});
 for(let i=0;i<2;i++)assert.equal(orders.recordMembershipReminder({userId:'artist',id:'membership-term-20',kind:'glamour-expiry-20',createdAt}),true);
 const {id,priceCents}=orders.create('artist',{title:'Fixture Premiere'},5);
 orders.bind(id,'mock-paypal');orders.record(id,'mock-paypal',{verified:true,status:'COMPLETED',currency:'USD',environment:'sandbox',captureId:'mock-capture',amountCents:priceCents});
 assert.equal(orders.claim(id,'mock-capture'),true);
 const jobId=randomUUID();orders.attach(id,jobId);await mkdir(path.join(root,jobId));
 const artifact=path.join(root,jobId,'final.mp4');await writeFile(artifact,'video-data');orders.finish(id,artifact);
 const failing=orders.create('artist',{title:'Fixture Failure'},5);orders.review(failing.id,'failed');
 const news=async user=>(await (await request('/api/customer/notifications',user)).json()).notifications;
 assert.equal((await request('/api/customer/notifications')).status,401);
 assert.deepEqual(new Set((await news('artist')).map(e=>e.kind)),new Set(['paid','complete','glamour-expiry-20','failed']));
 assert.deepEqual(new Set((await news('owner')).map(e=>e.kind)),new Set(['paid','complete','signup','failed']));
 assert.deepEqual(await news('other'),[]);
 assert.equal((await news('artist')).filter(e=>e.url==='/glamour-dashboard.html').length,1);
 assert.match((await news('owner')).find(e=>e.kind==='complete').url,/^\/cinema.html\?order=/);
 const outbound=[];
 const push=createPushDelivery({orders,env:{CUTLOOPZ_NOTIFICATION_OWNER_ID:'owner',CUTLOOPZ_VAPID_PUBLIC_KEY:'dummy',CUTLOOPZ_VAPID_PRIVATE_KEY:'dummy',CUTLOOPZ_VAPID_SUBJECT:'mailto:fixture@example.invalid'},
 load:async()=>({default:{sendNotification:async(sub,payload)=>outbound.push([sub.endpoint,JSON.parse(payload).kind])}})});
 await push.tick();await push.tick();assert.equal(outbound.filter(([url,kind])=>url===endpoint('artist')&&kind==='glamour-expiry-20').length,1);
 assert.equal(outbound.filter(([url,kind])=>url===endpoint('owner')&&kind==='signup').length,1);
 assert.ok(outbound.every(([url,kind])=>url!==endpoint('other')&&(url!==endpoint('owner')||!kind.startsWith('glamour-'))));
 const download='/api/customer/videos/'+id+'/download';
 assert.equal((await request(download,'other')).status,404);
 assert.equal((await request(download,'owner')).status,404);
 const status=async user=>await (await request('/api/customer/notification-result/'+id,user)).json();
 assert.equal((await status('artist')).canPlay,true);assert.equal((await status('owner')).canPlay,false);
 const head=await request(download,'artist',{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'10');
 const ranged=await request(download,'artist',{headers:{range:'bytes=0-4'}});assert.equal(ranged.status,206);assert.equal(await ranged.text(),'video');
 const wrongRange=await request(download,'artist',{headers:{range:'bytes=99-100'}});assert.equal(wrongRange.status,416);
 const videoList=await (await request('/api/customer/recent-videos','artist')).json();assert.equal(videoList.videos[0].title,'Fixture Premiere');
 const old=new Date(Date.now()-8*86400000);await utimes(artifact,old,old);
 assert.equal((await request(download,'artist')).status,404);assert.equal((await status('artist')).state,'unavailable');
 await website.productionTick(); // Cleanup remains enabled even with paid generation disabled.
 assert.deepEqual((await (await request('/api/customer/recent-videos','artist')).json()).videos,[]);
 const reopened=openOrders(db);try{assert.equal(reopened.notifications('artist').length,4);assert.equal(reopened.get(id).deliveryPath,artifact);}finally{reopened.close();}
 console.log('Premiere delivery and notifications: actual HTTP, SQLite, owner isolation, registered push fixture, reminders, ranged playback, expiration, and restart verified.');
}finally{await new Promise(r=>server.close(r));orders.close();await rm(root,{recursive:true,force:true});}
