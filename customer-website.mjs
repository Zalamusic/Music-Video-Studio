import {cleanupCompletedIntermediates} from './customer-intermediate-retention.mjs';
import {customerDelivery} from './customer-assembly.mjs';
import {createPushDelivery,validateSubscription} from './customer-push.mjs';
import { PILOT_PRICE_USD } from './customer-pilot-price.mjs';
import {mountCustomerDelivery,cleanupExpiredVideos} from './customer-delivery-routes.mjs';
// Mount before the site's catch-all. All dependencies are trusted server-side services.
export function mountCustomerWebsite(app,{authenticatedUser,registrationRecords=async()=>[],orders,checkout,experience,worker,root,privateRoot,prepareOrder,enabled=()=>false,onError=()=>{}}){
 if(!authenticatedUser||!prepareOrder||!worker)throw Error('Missing website dependencies');
 const auth=async(req,res,next)=>{try{const user=await authenticatedUser(req);if(!user?.id)return res.status(401).json({error:'Sign in required'});req.user=user;res.set('Cache-Control','private, no-store');next();}catch{return res.status(401).json({error:'Sign in required'});}};
 const route=fn=>async(req,res)=>{try{if(!enabled())return res.status(503).json({error:'Customer pilot unavailable'});res.json(await fn(req));}catch(e){onError(e);res.status(400).json({error:'Request could not be completed'});}};
 const mutation=fn=>route(async req=>{if(!req.is('application/json'))throw Error('JSON required');return fn(req);});
 app.post('/api/customer/pilot/orders',auth,mutation(async req=>{const prepared=await prepareOrder(req.user,req.body);const o=orders.create(req.user.id,prepared.plan,prepared.renderBudgetUSD);return {id:o.id,price:PILOT_PRICE_USD,currency:'USD'};}));
 app.post('/api/customer/pilot/orders/:id/checkout',auth,mutation(async req=>({paypalId:await checkout.create(req.user,req.params.id)})));
 app.post('/api/customer/pilot/orders/:id/capture',auth,mutation(req=>experience.capture(req.user,req.params.id)));
 app.get('/api/customer/pilot/orders',auth,route(req=>experience.history(req.user)));
 app.get('/api/customer/pilot/orders/:id',auth,route(req=>experience.status(req.user,req.params.id)));
 const isNotificationOwner=user=>!!process.env.CUTLOOPZ_NOTIFICATION_OWNER_ID&&user.id===process.env.CUTLOOPZ_NOTIFICATION_OWNER_ID;
 app.get('/api/customer/owner/resolutions',auth,(req,res)=>{if(!isNotificationOwner(req.user))return res.sendStatus(403);try{res.json({orders:orders.resolutionQueue()});}catch(e){onError(e);res.sendStatus(503);}});
 app.post('/api/customer/owner/resolutions/:id',auth,(req,res)=>{if(!isNotificationOwner(req.user))return res.sendStatus(403);try{if(!req.is('application/json'))return res.sendStatus(415);orders.resolve(req.params.id,req.user.id,req.body?.state,req.body?.note);res.json({resolution:orders.resolution(req.params.id)});}catch(e){onError(e);res.sendStatus(400);}});
 app.get('/api/customer/recent-videos',auth,async(req,res)=>{try{const videos=[];for(const o of orders.list(req.user.id)){if(!o.deliveryPath)continue;try{await customerDelivery({orders,user:req.user,id:o.id,root});videos.push({id:o.id,title:String(o.plan?.title||o.plan?.songTitle||'Music video').slice(0,120)});}catch{}}res.json({videos});}catch(e){onError(e);res.status(503).json({error:'Videos unavailable'});}});
 app.get('/api/customer/notifications',auth,(req,res)=>{try{res.json({notifications:orders.notifications(req.user.id,{owner:isNotificationOwner(req.user)}).map(n=>({...n,url:n.kind==='signup'?'/account.html':'/cinema.html?order='+encodeURIComponent(n.orderId)}))});}catch(e){onError(e);res.status(503).json({error:'Notifications unavailable'});}});
 app.get('/api/customer/notification-result/:id',auth,async(req,res)=>{try{const o=orders.get(req.params.id);if(!o||(o.userId!==req.user.id&&!isNotificationOwner(req.user)))return res.status(404).json({error:'Order unavailable'});const result=await experience.status({id:o.userId},o.id);let canPlay=false;if(o.userId===req.user.id&&result.state==='complete'){try{await customerDelivery({orders,user:req.user,id:o.id,root});canPlay=true;}catch{result.state='unavailable';result.message='This video is no longer available. Videos are retained for seven days.';}}res.json({...result,resolution:orders.resolution(o.id),canPlay});}catch(e){onError(e);res.status(503).json({error:'Result unavailable'});}});

 const push=createPushDelivery({orders,onError});
 app.get('/api/customer/push/key',auth,(req,res)=>res.json({publicKey:push.publicKey}));
 app.post('/api/customer/push/subscribe',auth,mutation(req=>{if(!push.configured)throw Error('Push unavailable');orders.subscribePush(req.user.id,validateSubscription(req.body));return {subscribed:true};}));
 app.post('/api/customer/push/unsubscribe',auth,(req,res)=>{try{if(!req.is('application/json'))return res.sendStatus(415);orders.removePush(req.user.id,String(req.body?.endpoint||''));res.json({subscribed:false});}catch(e){onError(e);res.sendStatus(503);}});
 mountCustomerDelivery(app,{orders,root,authenticate:auth});
 let timer=null,notificationTimer=null,busy=false,notificationBusy=false;
 async function productionTick(){if(busy)return;busy=true;try{try{await cleanupExpiredVideos({orders,root});}catch(e){onError(e);}if(privateRoot){try{await cleanupCompletedIntermediates({orders,root:privateRoot});}catch(e){onError(e);}}if(enabled())await worker.runOnce();}catch(e){onError(e);}finally{busy=false;}}
 async function notificationTick(){if(notificationBusy)return;notificationBusy=true;try{try{for(const user of await registrationRecords()){if(user?.id&&Number.isFinite(Date.parse(user.createdAt)))orders.recordSignup(user);}}catch(e){onError(e);}try{await push.tick();}catch(e){onError(e);}}finally{notificationBusy=false;}}
 async function tick(){await Promise.all([productionTick(),notificationTick()]);}
 return {tick,productionTick,notificationTick,start(){if(!timer){timer=setInterval(productionTick,15000);timer.unref();notificationTimer=setInterval(notificationTick,60000);notificationTimer.unref();void notificationTick();}},stop(){clearInterval(timer);clearInterval(notificationTimer);timer=null;notificationTimer=null;}};
}
