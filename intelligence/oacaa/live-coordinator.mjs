import {createLiveProviders,estimateLiveInputTokens,LIVE_PROVIDER_MODELS} from './live-providers.mjs';
import {fingerprint,stageId,sha256,supportedKeys} from './canonical.mjs';
import {providerKeys} from './live-budget.mjs';

const secretFields={gemini:['GEMINI_API_KEY','GOOGLE_API_KEY'],anthropic:['ANTHROPIC_API_KEY'],openai:['OPENAI_API_KEY']};
const baseline={gemini:'gemini-3.5-flash-lite',anthropic:'claude-haiku-5-5',openai:'gpt-5.4-mini'};
function rate(x){const number=Number(x);return Number.isFinite(number)&&number>0&&number<=1000?number:null;}
export function liveReasoningConfig(env=process.env){
 const enabled=env.CUTLOOPZ_OACAA_REASONING_ENABLED==='true';
 const order=String(env.OBIN_OACAA_PROVIDER_ORDER??'gemini,anthropic,openai').split(',').map(x=>x.trim());
 if(!order.length||new Set(order).size!==order.length||!order.every(x=>providerKeys.includes(x)))throw Error('Invalid reasoning provider order');
 const models={};
 for(const key of order){
  const p='OBIN_OACAA_'+key.toUpperCase()+'_';
  models[key]={model:env[p+'MODEL']??baseline[key],input:rate(env[p+'INPUT_USD_PER_MTOK']),output:rate(env[p+'OUTPUT_USD_PER_MTOK']),
   secretConfigured:secretFields[key].some(s=>typeof env[s]==='string'&&env[s].trim().length>0)};
 }
 const digest=fingerprint({order,models:Object.fromEntries(order.map(k=>[k,{model:models[k].model,input:models[k].input,output:models[k].output}]))});
 return {enabled,order,models,configDigest:digest};
}
export const publicReasoningStatus=config=>({enabled:config.enabled,configured:config.order.filter(x=>config.models[x].secretConfigured&&config.models[x].input&&config.models[x].output),
 missing:config.order.flatMap(x=>[...(!config.models[x].secretConfigured?[{provider:x,requireOneOf:secretFields[x]}]:[]),
   ...(!config.models[x].input||!config.models[x].output?[{provider:x,required:'verified input and output rates'}]:[])]),
 noGeneration:true,connectivity:'not-probed'});
export function createLiveCoordinator({env=process.env,fetchImpl=fetch,ledger,adapters}={}){
 const config=liveReasoningConfig(env);
 const vendors=adapters??createLiveProviders({env,fetchImpl});
 async function call({scope,approvalId,approvedDigest,callId,input,schema,images=[],maxOutputTokens=1200,validate}){
  if(!config.enabled||!ledger||!stageId(callId)||!sha256(approvedDigest))throw Error('Reasoning is not armed for this staging job');
  const authority=ledger.use(scope,approvalId,approvedDigest,config.configDigest);
  if(!authority.allowText||images.length>2||images.some(x=>!authority.imageIds.includes(x.id)))throw Error('Requested data disclosure was not approved');
  const selected=config.order.filter(x=>authority.providers.includes(x)&&config.models[x].secretConfigured&&
    config.models[x].input&&config.models[x].output&&LIVE_PROVIDER_MODELS[x]?.includes(config.models[x].model)&&vendors[x]?.run);
  if(!selected.length)return {status:'no-configured-approved-provider'};
  for(const provider of selected){
   const entry=config.models[provider];
   let maxInput;
   try{maxInput=estimateLiveInputTokens({input,schema,images});}catch{return {status:'approved-packet-refused-by-local-validation'};}
   if(!Number.isSafeInteger(maxInput)||maxInput>55_000)return {status:'approved-packet-too-large'};
   const worst=Math.max(1,Math.ceil(maxInput*entry.input+maxOutputTokens*entry.output));
   const hold=ledger.reserve(scope,approvalId,approvedDigest,config.configDigest,{callId,provider,micros:worst});
   if(!hold.allowed)return {status:hold.code};
   let response;
   try{response=await vendors[provider].run({model:entry.model,input,schema,images:images.map(({id,...x})=>x),maxOutputTokens});}
   catch(e){
    const usage=e?.observedUsage;
    if(Number.isSafeInteger(usage?.inputTokens)&&usage.inputTokens>=0&&Number.isSafeInteger(usage?.outputTokens)&&usage.outputTokens>=0){
     const settled=Math.ceil(usage.inputTokens*entry.input+usage.outputTokens*entry.output);
     ledger.finish(scope,approvalId,hold.k,{state:'observed',costMicros:settled});
     if(settled>worst)return {status:'estimate-exceeded-held',provider,observedCostMicros:settled};
     continue;
    }
    ledger.finish(scope,approvalId,hold.k,{state:'uncertain'});
    // No guessing whether an accepted metered request was billed. No automatic fallback across this boundary.
    return {status:'provider-outcome-held',provider};
   }
   const a=response?.usage?.inputTokens,b=response?.usage?.outputTokens;
   if(!Number.isSafeInteger(a)||a<0||!Number.isSafeInteger(b)||b<0){
    ledger.finish(scope,approvalId,hold.k,{state:'uncertain'});
    return {status:'missing-usage-held',provider};
   }
   const observedCostMicros=Math.ceil(a*entry.input+b*entry.output);
   ledger.finish(scope,approvalId,hold.k,{state:'observed',costMicros:observedCostMicros});
   if(observedCostMicros>worst)return {status:'estimate-exceeded-held',provider,observedCostMicros};
   try{return {status:'accepted',provider,model:entry.model,observedCostMicros,advice:validate?validate(response.value):response.value};}
   catch{ /* This response was accounted; next provider must also be specifically consented and separately reserved. */ }
  }
  return {status:'all-settled-responses-failed-validation'};
 }
 return Object.freeze({config,call,status:()=>publicReasoningStatus(config)});
}
