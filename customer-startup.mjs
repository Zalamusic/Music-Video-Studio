import {createQualityReviewer} from './intelligence/obin-quality.mjs';
import {recoverVocalScratch} from './customer-scratch-recovery.mjs';
import path from 'node:path';
import {mkdir,open,unlink,realpath} from 'node:fs/promises';
import {openOrders} from './customer-orders-store.mjs';
import {createCheckout} from './customer-paypal.mjs';
import {createCustomerProduction} from './customer-production.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {createAssembly} from './customer-assembly.mjs';
import {mountCustomerWebsite} from './customer-website.mjs';
// Exclusive persistent lock: after a crash, require operator reconciliation, never auto-steal.
export async function acquireStartupLock(root){
 if(!path.isAbsolute(root||''))throw Error('Absolute persistent root required');
 await mkdir(root,{recursive:true,mode:0o700});
 if(await realpath(root)!==root)throw Error('Canonical root required');
 const file=path.join(root,'customer-worker.lock');const handle=await open(file,'wx',0o600);
 try{await handle.writeFile(JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));await handle.sync();}catch(e){await handle.close();throw e;}
 let released=false;return async()=>{if(released)return;released=true;await handle.close();await unlink(file);};
}
export async function startCustomerPilot(app,{root,authenticatedUser,registrationRecords,prepareOrder,prepare,coordinator,adapter,prepareContinuity,request,merchantId,environment='sandbox',enabled=()=>false,onError=()=>{},jobWorkers=1}){
 if(!app||!authenticatedUser||!prepareOrder||!prepare||!coordinator?.advance||!adapter?.download)throw Error('Missing trusted startup dependencies');
 const release=await acquireStartupLock(root);let orders;
 try{await recoverVocalScratch(root);orders=openOrders(path.join(root,environment==='live'?'orders-live.sqlite':'orders.sqlite'));const checkout=createCheckout({orders,request,merchantId,environment});
 const production=createCustomerProduction({orders,coordinator,prepare,enabled});
 const experience=createCustomerExperience({orders,checkout,production,coordinator,enabled,environment});
 const output=path.join(root,'delivery');await mkdir(output,{recursive:true,mode:0o700});
 const worker=createCustomerWorker({orders,experience,coordinator,prepareContinuity,assemble:createAssembly({root:output,adapter,reviewQuality:createQualityReviewer()}),enabled,jobWorkers});
 const bridge=mountCustomerWebsite(app,{authenticatedUser,registrationRecords,orders,checkout,experience,worker,root:output,privateRoot:root,prepareOrder,environment,enabled,onError});bridge.start();
 // No automatic lock release: stop scheduling, drain in-flight requests externally, then exit and reconcile lock.
 return {stopScheduling:()=>bridge.stop(),async shutdown(){bridge.stop();await bridge.drain();orders.close();await release();},orders,bridge};
 }catch(e){orders?.close();await release();throw e;}
}
