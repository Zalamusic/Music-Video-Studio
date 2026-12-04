import path from 'node:path';
import {mkdir,realpath} from 'node:fs/promises';
import {acquireStartupLock} from './customer-startup.mjs';
import {openOrders} from './customer-orders-store.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {mountCustomerWebsite} from './customer-website.mjs';
// Same persistent store and exclusive lock as production; never bypass recovery locks.
export async function startCustomerAccountRuntime(app,{authRouter,env=process.env,onError=()=>{}}){
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT,environment=env.PAYPAL_ENV;
 if(!path.isAbsolute(root||'')||await realpath(root)!==root||!['sandbox','live'].includes(environment))throw Error('Explicit canonical storage and payment environment required');
 const release=await acquireStartupLock(root);let orders;
 try{
  orders=openOrders(path.join(root,environment==='live'?'orders-live.sqlite':'orders.sqlite'));
  const output=path.join(root,'delivery');await mkdir(output,{recursive:true,mode:0o700});
  const blocked=async()=>{throw Error('Production unavailable');};
  const experience=createCustomerExperience({orders,checkout:{capture:blocked},production:{status:async()=>({status:'needs-review',completedScenes:0,totalScenes:0}),start:blocked},enabled:()=>false,environment});
  const bridge=mountCustomerWebsite(app,{authenticatedUser:req=>authRouter.authenticatedUser(req),registrationRecords:()=>authRouter.registrationRecords?.()??[],orders,checkout:{create:blocked},experience,worker:{runOnce:blocked},root:output,prepareOrder:blocked,enabled:()=>false,onError});
  bridge.start();return {orders,stopScheduling:()=>bridge.stop(),async shutdown(){bridge.stop();await bridge.drain();orders.close();await release();}};
 }catch(e){orders?.close();await release();throw e;}
}
