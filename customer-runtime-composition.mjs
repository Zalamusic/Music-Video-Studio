import {SHORT_VIDEO_MAX_SECONDS,SHORT_VIDEO_RENDER_CAP_USD} from './customer-pilot-price.mjs';
import {productionConcurrency} from './customer-production-concurrency.mjs';
import {productionBudget,estimateDirection} from './intelligence/obin-budget.mjs';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import path from 'node:path';
import {realpath,readFile,stat} from 'node:fs/promises';
import {createMediaIntake} from './customer-media-intake.mjs';
import {createGlamourWardrobe} from './customer-glamour-wardrobe.mjs';
import {createCustomerRenderServices} from './customer-render-services.mjs';
import {LTX_FIVE_SECOND_FLOOR_USD} from './cutloopz-ltx-adapter.mjs';
import {MINIMAX_FIVE_SECOND_FLOOR_USD,minimaxAspectAllowed} from './cutloopz-minimax-adapter.mjs';
import {createTrustedCustomerServices} from './customer-trusted-services.mjs';
// Operator-owned manifests only. No client-supplied paths, prices, or approval flags.
export async function composeCustomerRuntime({env=process.env,fal,fetchImpl=fetch}={}){
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if((env.PAYPAL_ENV!=='sandbox' && !(env.PAYPAL_ENV==='live' && env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true'))||!path.isAbsolute(root||'')||await realpath(root)!==root)throw Error('Canonical private storage and verified payout environment required');
 if(env.CUTLOOPZ_PRICING_VERIFIED!=='true'||!env.FAL_KEY)throw Error('Provider configuration and verified pricing required');
 const budget=productionBudget(env);
 const enginePrices=budget.prices;
 if(enginePrices.minimax<MINIMAX_FIVE_SECOND_FLOOR_USD)throw Error('Verified H3 Max price must cover bounded reference surcharge');
 if(enginePrices.ltx<LTX_FIVE_SECOND_FLOOR_USD)throw Error('Verified LTX price must cover the five-second audio window');
 const key=x=>{if(typeof x!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(x))throw Error('Invalid manifest key');return x;};
 async function manifest(...parts){const p=path.join(root,'approved-manifests',...parts.map(key))+'.json';const f=await realpath(p);if(f!==p||!(await stat(f)).isFile())throw Error('Invalid manifest');return JSON.parse(await readFile(f,'utf8'));}
 const intake=createMediaIntake({root,resolveOwnedAsset:async(user,id)=>{
  const asset=await manifest('assets',user,id);
  if(typeof asset?.path!=='string'||path.dirname(asset.path)!==path.join(root,'customer-assets',key(user))||await realpath(asset.path)!==asset.path)throw Error('Invalid owned asset path');
  return asset;
 },checkPhoto:photo=>{
  if(!minimaxAspectAllowed(photo))throw Object.assign(Error('Photo shape is too wide or too tall. Use a portrait, square, or standard landscape photo.'),{expose:true});
 }});
 const wardrobe=createGlamourWardrobe({root,outputDirectory:env.OUTPUT_DIR||'/app/outputs'});
 const prepareOrder=async(user,body)=>{
  let wardrobeLooks;
  try{wardrobeLooks=await wardrobe.prepare(user.id,body);}
  catch(error){
   if(/^(Choose one to six artist|An active Glamour|Glamour allows|Invalid wardrobe timeline|Each segment must|Unknown wardrobe look)/.test(error.message))
    throw Object.assign(error,{expose:true});
   throw error;
  }
  const media=await intake(user,body);
  const performanceMode=['performance','story'].includes(body.performanceMode)?body.performanceMode:body.performanceMode==='auto'||!body.performanceMode?'auto':null;
  if(!performanceMode)throw Object.assign(Error('Choose an available performance mode.'),{expose:true});
  const sceneCount=media.durationSeconds/5;
  const available=performanceMode==='story'?['minimax']:Object.keys(enginePrices);
  const maxEngine=available.reduce((a,b)=>enginePrices[a]>=enginePrices[b]?a:b);
  const orderBudget=media.durationSeconds<=SHORT_VIDEO_MAX_SECONDS?{...budget,maximumUSD:Math.min(budget.maximumUSD,SHORT_VIDEO_RENDER_CAP_USD)}:budget;
  let estimate;
  try{estimate=estimateDirection(Array(sceneCount).fill(maxEngine),orderBudget).estimatedUSD;}
  catch{throw Object.assign(Error('This duration exceeds the current production budget. Choose a shorter duration.'),{expose:true});}
  // Optional single QC retry is accounted for in the reservation. Never exceed the operator cap.
  const retryReserve=env.CUTLOOPZ_OBIN_RETRY_ENABLED==='true'?Math.ceil(enginePrices[maxEngine]*1e6)/1e6:0;
  const renderBudgetUSD=estimate+retryReserve<=orderBudget.maximumUSD?estimate+retryReserve:estimate;
  const plan={...media,wardrobeLooks,productionVersion:1,performanceMode,title:String(body.title||'').slice(0,120),genre:String(body.genre||'').slice(0,100),vibe:String(body.vibe||'').slice(0,120),lyrics:String(body.lyrics||'').slice(0,12000)};
  return {plan,renderBudgetUSD};
 };
 const prepareDirect=createDirectProductionPlanner({root,env,fetchImpl,budget,onDirectorFallback:e=>console.warn('[OBIN] Using local creative direction:',e.message)});
 const production=createCustomerRenderServices({root,fal,fetchImpl,credentials:env.FAL_KEY,sceneWindow:productionConcurrency(env).sceneWindow,prepareOrder,prepare:async order=>order.plan.productionVersion===1?prepareDirect(order):order.plan,enginePrices,pricingVerified:true,retryEnabled:env.CUTLOOPZ_OBIN_RETRY_ENABLED==='true'});
 return createTrustedCustomerServices({env,production,fetchImpl});
}
