import { PILOT_PRICE_USD } from './customer-pilot-price.mjs';
import {mountCustomerDelivery,cleanupExpiredVideos} from './customer-delivery-routes.mjs';
// Mount before the site's catch-all. All dependencies are trusted server-side services.
export function mountCustomerWebsite(app,{authenticatedUser,orders,checkout,experience,worker,root,prepareOrder,enabled=()=>false,onError=()=>{}}){
 if(!authenticatedUser||!prepareOrder||!worker)throw Error('Missing website dependencies');
 const auth=async(req,res,next)=>{try{const user=await authenticatedUser(req);if(!user?.id)return res.status(401).json({error:'Sign in required'});req.user=user;res.set('Cache-Control','private, no-store');next();}catch{return res.status(401).json({error:'Sign in required'});}};
 const route=fn=>async(req,res)=>{try{if(!enabled())return res.status(503).json({error:'Customer pilot unavailable'});res.json(await fn(req));}catch(e){onError(e);res.status(400).json({error:'Request could not be completed'});}};
 const mutation=fn=>route(async req=>{if(!req.is('application/json'))throw Error('JSON required');return fn(req);});
 app.post('/api/customer/pilot/orders',auth,mutation(async req=>{const prepared=await prepareOrder(req.user,req.body);const o=orders.create(req.user.id,prepared.plan,prepared.renderBudgetUSD);return {id:o.id,price:PILOT_PRICE_USD,currency:'USD'};}));
 app.post('/api/customer/pilot/orders/:id/checkout',auth,mutation(async req=>({paypalId:await checkout.create(req.user,req.params.id)})));
 app.post('/api/customer/pilot/orders/:id/capture',auth,mutation(req=>experience.capture(req.user,req.params.id)));
 app.get('/api/customer/pilot/orders',auth,route(req=>experience.history(req.user)));
 app.get('/api/customer/pilot/orders/:id',auth,route(req=>experience.status(req.user,req.params.id)));
 mountCustomerDelivery(app,{orders,root,authenticate:auth});
 let timer=null,busy=false;
 async function tick(){if(busy)return;busy=true;try{try{await cleanupExpiredVideos({orders,root});}catch(e){onError(e);}if(enabled())await worker.runOnce();}catch(e){onError(e);}finally{busy=false;}}
 return {tick,start(){if(!timer){timer=setInterval(tick,15000);timer.unref();}},stop(){clearInterval(timer);timer=null;}};
}
