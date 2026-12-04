import {isSameCustomerOrigin} from './customer-request-origin.mjs';
import {notificationURL} from './customer-notification-policy.mjs';
import {cleanupCompletedIntermediates} from './customer-intermediate-retention.mjs';
import {customerDelivery} from './customer-assembly.mjs';
import {createPushDelivery,validateSubscription} from './customer-push.mjs';
import { customerVideoPriceCents } from './customer-pilot-price.mjs';
import {mountCustomerDelivery,cleanupExpiredVideos} from './customer-delivery-routes.mjs';
// Mount before the site's catch-all. All dependencies are trusted server-side services.
export function mountCustomerWebsite(app,{authenticatedUser,registrationRecords=async()=>[],orders,checkout,experience,worker,root,privateRoot,prepareOrder,environment='sandbox',enabled=()=>false,workerEnabled=enabled,onError=()=>{}}){
 if(!authenticatedUser||!prepareOrder||!worker)throw Error('Missing website dependencies');
 const auth=async(req,res,next)=>{try{const user=await authenticatedUser(req);if(!user?.id)return res.status(401).json({error:'Sign in required'});req.user=user;res.set('Cache-Control','private, no-store');next();}catch{return res.status(401).json({error:'Sign in required'});}};
 const route=(fn,requiresProduction=false)=>async(req,res)=>{
  try{if(requiresProduction&&!enabled())return res.status(503).json({error:'Video checkout is unavailable. Your draft is safe.'});res.json(await fn(req));}
  catch(e){onError(e);res.status(400).json({error:e?.expose===true?e.message:'Request could not be completed'});}
 };
 const publicError=message=>Object.assign(Error(message),{expose:true});
 const mutation=fn=>{
  const run=route(async req=>{if(!req.is('application/json'))throw publicError('A JSON request is required.');return fn(req);},true);
  return (req,res)=>isSameCustomerOrigin(req)?run(req,res):res.status(403).json({error:'Invalid request origin.'});
 };
 const orderRoot='/api/customer/production/orders';
 const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
 const quote=o=>({id:o.id,title:String(o.plan?.title||'Music video').slice(0,120),durationSeconds:o.plan?.durationSeconds??null,price:(o.priceCents/100).toFixed(2),currency:'USD',environment});
 app.post(orderRoot,auth,mutation(async req=>{
  const requestId=req.body?.requestId;
  if(!uuid(requestId))throw publicError('Missing checkout request reference.');
  const existing=orders.findRequest(req.user.id,requestId);
  if(existing)return quote(existing);
  const requestedPrice=customerVideoPriceCents(environment,req.body?.durationSeconds);
  let prepared;
  try{prepared=await prepareOrder(req.user,req.body);}
  catch(error){onError(error);throw publicError(error?.expose===true?error.message:'Check your audio, reference photo, and video length. The soundtrack must be at least as long as the selected video.');}
  const preparedPrice=customerVideoPriceCents(environment,prepared.plan.durationSeconds);
  if(prepared.plan.durationSeconds!==req.body.durationSeconds||preparedPrice!==requestedPrice)throw Error('Validated production duration and checkout duration disagree');
  const o=orders.create(req.user.id,prepared.plan,prepared.renderBudgetUSD,preparedPrice,requestId,environment);
  return quote(o);
 }));
 app.post(orderRoot+'/:id/checkout',auth,mutation(async req=>({paypalId:await checkout.create(req.user,req.params.id)})));
 app.post(orderRoot+'/:id/capture',auth,mutation(req=>{
  const approvedId=req.body?.paypalId;
  if(typeof approvedId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(approvedId))throw publicError('Missing PayPal order reference.');
  return experience.capture(req.user,req.params.id,approvedId);
 }));
 app.get(orderRoot,auth,route(req=>experience.history(req.user)));
 const orderStatus=async req=>{
  const result=await experience.status(req.user,req.params.id);
  if(result.state==='complete'){
   try{({expiresAt:result.expiresAt}=await customerDelivery({orders,user:req.user,id:req.params.id,root}));}
   catch{result.state='unavailable';result.message='This video is no longer available. Videos are retained for seven days.';}
  }
  return result;
 };
 app.get(orderRoot+'/:id',auth,route(orderStatus));
 // Read-only legacy aliases preserve previously saved links. New orders may
 // only be created through the direct customer contract above.
 for(const suffix of ['', '/:id/checkout', '/:id/capture'])app.post('/api/customer/pilot/orders'+suffix,auth,(_req,res)=>res.status(410).json({error:'Open My Studio to create and pay for a video.'}));
 app.get('/api/customer/pilot/orders',auth,route(req=>experience.history(req.user)));
 app.get('/api/customer/pilot/orders/:id',auth,route(orderStatus));
 const isNotificationOwner=user=>!!process.env.CUTLOOPZ_NOTIFICATION_OWNER_ID&&user.id===process.env.CUTLOOPZ_NOTIFICATION_OWNER_ID;
 app.get('/api/customer/owner/resolutions',auth,(req,res)=>{if(!isNotificationOwner(req.user))return res.sendStatus(403);try{res.json({orders:orders.resolutionQueue()});}catch(e){onError(e);res.sendStatus(503);}});
 app.post('/api/customer/owner/resolutions/:id',auth,(req,res)=>{if(!isNotificationOwner(req.user))return res.sendStatus(403);try{if(!req.is('application/json'))return res.sendStatus(415);orders.resolve(req.params.id,req.user.id,req.body?.state,req.body?.note);res.json({resolution:orders.resolution(req.params.id)});}catch(e){onError(e);res.sendStatus(400);}});
 app.get('/api/customer/recent-videos',auth,async(req,res)=>{try{const videos=[];for(const o of orders.list(req.user.id)){if(!o.deliveryPath)continue;try{await customerDelivery({orders,user:req.user,id:o.id,root});videos.push({id:o.id,title:String(o.plan?.title||o.plan?.songTitle||'Music video').slice(0,120)});}catch{}}res.json({videos});}catch(e){onError(e);res.status(503).json({error:'Videos unavailable'});}});
 app.get('/api/customer/notifications',auth,(req,res)=>{try{res.json({notifications:orders.notifications(req.user.id,{owner:isNotificationOwner(req.user)}).map(n=>({...n,url:notificationURL(n)}))});}catch(e){onError(e);res.status(503).json({error:'Notifications unavailable'});}});
 app.get('/api/customer/notification-result/:id',auth,async(req,res)=>{try{const o=orders.get(req.params.id);if(!o||(o.userId!==req.user.id&&!isNotificationOwner(req.user)))return res.status(404).json({error:'Order unavailable'});const result=await experience.status({id:o.userId},o.id);let canPlay=false,expiresAt=null;if(result.state==='complete'){try{({expiresAt}=await customerDelivery({orders,user:{id:o.userId},id:o.id,root}));canPlay=o.userId===req.user.id;if(!canPlay)result.message='This video was delivered to the artist. Playback is private to the artist.';}catch{result.state='unavailable';result.message='This video is no longer available. Videos are retained for seven days.';}}res.json({...result,resolution:orders.resolution(o.id),canPlay,expiresAt});}catch(e){onError(e);res.status(503).json({error:'Result unavailable'});}});

 const push=createPushDelivery({orders,onError});
 app.get('/api/customer/push/key',auth,(req,res)=>res.json({publicKey:push.publicKey}));
 app.post('/api/customer/push/subscribe',auth,route(req=>{if(!req.is('application/json'))throw Error('JSON required');if(!push.configured)throw Error('Push unavailable');orders.subscribePush(req.user.id,validateSubscription(req.body));return {subscribed:true};}));
 app.post('/api/customer/push/unsubscribe',auth,(req,res)=>{try{if(!req.is('application/json'))return res.sendStatus(415);orders.removePush(req.user.id,String(req.body?.endpoint||''));res.json({subscribed:false});}catch(e){onError(e);res.sendStatus(503);}});
 mountCustomerDelivery(app,{orders,root,authenticate:auth});
 let timer=null,notificationTimer=null,busy=false,notificationBusy=false,nextCleanup=0;
 async function productionTick(){if(busy)return;busy=true;try{
  if(Date.now()>=nextCleanup){
   nextCleanup=Date.now()+60_000;
   try{await cleanupExpiredVideos({orders,root});}catch(e){onError(e);}
   if(privateRoot){try{await cleanupCompletedIntermediates({orders,root:privateRoot});}catch(e){onError(e);}}
  }
  if(workerEnabled())await (worker.runBatch?worker.runBatch():worker.runOnce());
 }catch(e){onError(e);}finally{busy=false;}}
 async function notificationTick(){if(notificationBusy)return;notificationBusy=true;try{try{for(const user of await registrationRecords()){if(user?.id&&Number.isFinite(Date.parse(user.createdAt)))orders.recordSignup(user);}}catch(e){onError(e);}try{await push.tick();}catch(e){onError(e);}}finally{notificationBusy=false;}}
 async function tick(){await Promise.all([productionTick(),notificationTick()]);}
 return {tick,productionTick,notificationTick,async drain(){while(busy||notificationBusy)await new Promise(r=>setTimeout(r,100));},start(){if(!timer){timer=setInterval(productionTick,5000);timer.unref();notificationTimer=setInterval(notificationTick,60000);notificationTimer.unref();void notificationTick();}},stop(){clearInterval(timer);clearInterval(notificationTimer);timer=null;notificationTimer=null;}};
}
