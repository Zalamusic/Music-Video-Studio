import {qualifyFixedOwnerFootage} from './customer-owner-footage-review.mjs';
import {recordVerifiedContinuityCorrection} from './intelligence/oacaa/continuity-state.mjs';
import {createWorkerVocalPreflight} from './customer-worker-vocals.mjs';
import {verifyFinalMux} from './intelligence/oacaa/final-mux-quality.mjs';
import {createVariableQuality} from './customer-variable-qa.mjs';
import {createQualityReviewer} from './intelligence/obin-quality.mjs';
import {recoverVocalScratch} from './customer-scratch-recovery.mjs';
import {reconcileInterruptedOrders} from './customer-worker-recovery.mjs';
import path from 'node:path';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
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
export async function startCustomerPilot(app,{root,authenticatedUser,registrationRecords,prepareOrder,prepare,coordinator,adapter,ocme,prepareContinuity,request,merchantId,environment='sandbox',enabled=()=>false,ownerPolicy,onError=()=>{},jobWorkers=1,filmResearchSignal,variableQualityInspectors=[],continuityOutcome,workerEnv=process.env}){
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
  const production=createCustomerProduction({orders,coordinator,prepare,ownerFootageQualityEnabled:workerEnv.CUTLOOPZ_OWNER_FOOTAGE_QA_ENABLED==='true',prepareWorkerVocal:createWorkerVocalPreflight({root,env:workerEnv}),enabled:workerEnabled,ownerAuthorized});
  const experience=createCustomerExperience({orders,checkout,production,coordinator,enabled,environment,ownerAuthorized});
  const output=path.join(root,'delivery');await mkdir(output,{recursive:true,mode:0o700});
  const assembleCustomer=createAssembly({root:output,adapter,reviewQuality:createQualityReviewer()});
  const assembleOwner=createAssembly({root:output,adapter});
  const fixedOwnerQuality=createVariableQuality({root,adapter,inspectors:variableQualityInspectors,qualityOnlySnapshot:true});
  const assembleFixedOwner=(job,order)=>qualifyFixedOwnerFootage({job,order,quality:fixedOwnerQuality,output});
  const variableQuality=createVariableQuality({root,adapter,inspectors:variableQualityInspectors});
  const assembleVariable=async job=>{
   const bound=variableQuality.prepare(job);
   const result=await createAssembly({root:output,adapter:bound,reviewQuality:bound.reviewQuality})(job);
   try{
    const checked=await verifyFinalMux({original:job.songPath,final:result.path,seconds:job.durationSeconds,timeline:job.clips});
    const report=JSON.parse(await readFile(result.reportPath,'utf8')),temp=result.reportPath+'.mux.tmp';
    await writeFile(temp,JSON.stringify({...report,additionalTechnicalEvidence:checked},null,2),{mode:0o600});
    await rename(temp,result.reportPath);
    // Optional trusted production evidence intake. Local observations are not
    // enough, and a memory outage must never consume or rerender footage.
    if(continuityOutcome&&typeof continuityOutcome.resolve==='function'){
     for(const clip of job.clips.filter(c=>c.variableCorrection?.code==='action-continuity')){
      try{
       const request=await continuityOutcome.resolve({job,clip,verifiedMux:checked,report});
       if(request)await recordVerifiedContinuityCorrection({...request,root,jobId:job.id,shotNumber:clip.number,
        evidence:continuityOutcome.evidence,inspectBoundReview:continuityOutcome.inspectBoundReview});
      }catch{ /* Qualified film delivery does not depend on optional learning. */ }
     }
    }
    return result;
   }catch(e){
    await rm(result.path,{force:true});
    throw e;
   }
  };
  const worker=createCustomerWorker({orders,experience,coordinator,ocme,prepareContinuity,jobWorkers,enabled:workerEnabled,filmResearchSignal,
   workOptions:()=>({customerEnabled:enabled(),ownerEnabled:!!ownerPolicy?.enabled(),ownerId:ownerPolicy?.id,ownerMaxUSD:ownerPolicy?.maxRenderUSD}),
   assemble:(job,order)=>job.oacaaVariable?assembleVariable(job):job.strictOwnerFootage?assembleFixedOwner(job,order):order?.ownerAuthorization?assembleOwner(job):assembleCustomer(job)});
  const bridge=mountCustomerWebsite(app,{authenticatedUser,registrationRecords,orders,checkout,experience,worker,root:output,
   privateRoot:root,prepareOrder,environment,enabled,workerEnabled,onError});
  if(ownerPolicy?.enabled())mountOwnerProduction(app,{authenticatedUser,orders,experience,prepareOrder,coordinator,policy:ownerPolicy,deliveryRoot:output,onError});
  bridge.start();
  return {stopScheduling:()=>bridge.stop(),async shutdown(){bridge.stop();await bridge.drain();try{orders.close();}finally{await release();}},orders,bridge};
 }catch(e){try{orders?.close();}finally{await release();}throw e;}
}
