import {createQualityReviewer} from './intelligence/obin-quality.mjs';
import {recoverVocalScratch} from './customer-scratch-recovery.mjs';
import {reconcileInterruptedOrders} from './customer-worker-recovery.mjs';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';
import {acquireStartupLock} from './customer-worker-lock.mjs';
export {acquireStartupLock} from './customer-worker-lock.mjs';
import {openOrders} from './customer-orders-store.mjs';
import {createCheckout} from './customer-paypal.mjs';
import {createCustomerProduction} from './customer-production.mjs';
import {createCustomerExperience} from './customer-experience.mjs';
import {createCustomerWorker} from './customer-worker.mjs';
import {createAssembly} from './customer-assembly.mjs';
import {mountCustomerWebsite} from './customer-website.mjs';
import {mountOwnerProduction} from './customer-owner-production.mjs';
export async function startCustomerPilot(app,{root,authenticatedUser,registrationRecords,prepareOrder,prepare,coordinator,adapter,prepareContinuity,request,merchantId,environment='sandbox',enabled=()=>false,ownerPolicy,onError=()=>{},jobWorkers=1}){
 if(!app||!authenticatedUser||!prepareOrder||!prepare||!coordinator?.advance||!adapter?.download)throw Error('Missing trusted startup dependencies');
 const release=await acquireStartupLock(root);
 let orders;
 try{
  await recoverVocalScratch(root);
  orders=openOrders(path.join(root,environment==='live'?'orders-live.sqlite':'orders.sqlite'));
  await reconcileInterruptedOrders({orders,coordinator,onError});
  const blocked=async()=>{throw Error('Customer PayPal checkout unavailable');};
  const checkout=request&&merchantId?createCheckout({orders,request,merchantId,environment}):{create:blocked,capture:blocked};
  const ownerAuthorized=(id,order)=>!!(ownerPolicy?.enabled()&&id===ownerPolicy.id&&order?.renderBudgetUSD<=ownerPolicy.maxRenderUSD);
  const workerEnabled=()=>enabled()||!!ownerPolicy?.enabled();
  const production=createCustomerProduction({orders,coordinator,prepare,enabled:workerEnabled,ownerAuthorized});
  const experience=createCustomerExperience({orders,checkout,production,coordinator,enabled,environment,ownerAuthorized});
  const output=path.join(root,'delivery');await mkdir(output,{recursive:true,mode:0o700});
  const assembleCustomer=createAssembly({root:output,adapter,reviewQuality:createQualityReviewer()});
  const assembleOwner=createAssembly({root:output,adapter});
  const worker=createCustomerWorker({orders,experience,coordinator,prepareContinuity,jobWorkers,enabled:workerEnabled,
   workOptions:()=>({customerEnabled:enabled(),ownerEnabled:!!ownerPolicy?.enabled(),ownerId:ownerPolicy?.id,ownerMaxUSD:ownerPolicy?.maxRenderUSD}),
   assemble:(job,order)=>order?.ownerAuthorization?assembleOwner(job):assembleCustomer(job)});
  const bridge=mountCustomerWebsite(app,{authenticatedUser,registrationRecords,orders,checkout,experience,worker,root:output,
   privateRoot:root,prepareOrder,environment,enabled,workerEnabled,onError});
  if(ownerPolicy?.enabled())mountOwnerProduction(app,{authenticatedUser,orders,experience,prepareOrder,coordinator,policy:ownerPolicy,deliveryRoot:output,onError});
  bridge.start();
  return {stopScheduling:()=>bridge.stop(),async shutdown(){bridge.stop();await bridge.drain();try{orders.close();}finally{await release();}},orders,bridge};
 }catch(e){try{orders?.close();}finally{await release();}throw e;}
}
