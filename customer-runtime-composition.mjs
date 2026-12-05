import {SHORT_VIDEO_MAX_SECONDS,SHORT_VIDEO_RENDER_CAP_USD} from './customer-pilot-price.mjs';
import {productionConcurrency} from './customer-production-concurrency.mjs';
import {estimateDirection} from './intelligence/obin-budget.mjs';
import {configuredProductionBudget,affordableOrderBudget,productionMode} from './customer-production-capabilities.mjs';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import path from 'node:path';
import {realpath,readFile,stat} from 'node:fs/promises';
import {createMediaIntake} from './customer-media-intake.mjs';
import {createGlamourWardrobe} from './customer-glamour-wardrobe.mjs';
import {createCustomerRenderServices} from './customer-render-services.mjs';
import {minimaxAspectAllowed} from './cutloopz-minimax-adapter.mjs';
import {createPerformanceVocals,validatePerformanceAudio} from './customer-performance-vocals.mjs';
import {pilotVocalGrant} from './customer-pilot-vocal-approval.mjs';
import {createOcme} from './intelligence/ocme.mjs';
import {createVariableAuthority,createVariableCorrectionAuthority,attestVariableInputs,requireVariableRenderSnapshot} from './customer-variable-production.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {createTrustedCustomerServices} from './customer-trusted-services.mjs';
// Operator-owned manifests only. No client-supplied paths, prices, or approval flags.
export async function composeCustomerRuntime({env=process.env,fal,fetchImpl=fetch,obinPreparation}={}){
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(!path.isAbsolute(root||'')||await realpath(root)!==root)throw Error('Canonical private storage required');
 if(env.CUTLOOPZ_PRICING_VERIFIED!=='true'||!env.FAL_KEY)throw Error('Provider configuration and verified pricing required');
 const budget=configuredProductionBudget(env);
 const enginePrices=budget.prices;
 const authorizeVariable=createVariableAuthority({root,env});
 const authorizeVariableCorrection=createVariableCorrectionAuthority({root});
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
 const prepareOrder=async(user,body,{ownerQualification=false}={})=>{
  let obinReview;
  if(body.obinReview!==undefined){
   if(!obinPreparation)throw Object.assign(Error('Reopen Prepare My Video before checkout.'),{expose:true});
   obinReview=obinPreparation.verifyReview(user,body);
  }
  let wardrobeLooks;
  try{wardrobeLooks=await wardrobe.prepare(user.id,body);}
  catch(error){
   if(/^(Choose one to six artist|An active Glamour|Glamour allows|Invalid wardrobe timeline|Each segment must|Unknown wardrobe look)/.test(error.message))
    throw Object.assign(error,{expose:true});
   throw error;
  }
  const media=await intake(user,body);
  const mode=productionMode(body);
  if(obinReview?.snapshot){
   if(!ownerQualification)throw Object.assign(Error('Variable shots are restricted to explicitly approved owner qualification.'),{expose:true});
   if(wardrobeLooks?.length)throw Object.assign(Error('Re-approve wardrobe against the variable shot boundaries.'),{expose:true});
   const snap=requireVariableRenderSnapshot(obinReview.snapshot,{prices:enginePrices});
   if(snap.mediaProof.isolatedVocal){
    if(snap.vocalCandidateDigest&&(env.CUTLOOPZ_ISOLATED_STAGING!=='true'||env.CUTLOOPZ_LTX_VOCAL_STEM_ENABLED!=='true'||
      !await pilotVocalGrant({root,ownerId:user.id,preparationId:snap.preparationId,candidate:{candidateDigest:snap.vocalCandidateDigest},
       requireLeadIsolationReview:env.CUTLOOPZ_REQUIRE_PILOT_LEAD_EVIDENCE==='true'})))
     throw Object.assign(Error('The exact lead-vocal and starting-frame approval expired or changed. Reopen preparation before requesting a quote.'),{expose:true});
    const prepared=path.join(root,'customer-vocals',snap.preparationId,'vocals.wav');
    media.performanceAudioPath=await validatePerformanceAudio(prepared,{root,expectedSha256:snap.mediaProof.isolatedVocal,
     durationSeconds:media.durationSeconds,requireAligned:true,env});
   }
   if(fingerprint(await attestVariableInputs(root,media))!==fingerprint(snap.mediaProof))throw Error('Approved variable media changed');
   const approval=await authorizeVariable({ownerUserId:user.id,snapshot:snap});
   return {plan:{...media,...mode,productionVersion:2,title:String(body.title||'').slice(0,120),
     genre:String(body.genre||'').slice(0,100),oacaaVariable:snap},
    renderBudgetUSD:(approval.estimateMicros+approval.correctionReserveMicros)/1e6};
  }
  const sceneCount=media.durationSeconds/5;
  const maximumUSD=media.durationSeconds<=SHORT_VIDEO_MAX_SECONDS?Math.min(budget.maximumUSD,SHORT_VIDEO_RENDER_CAP_USD):budget.maximumUSD;
  const orderBudget=affordableOrderBudget(budget,media.durationSeconds,maximumUSD,mode.productionStyle);
  const prices=orderBudget.prices;
  const available=Object.keys(prices);
  const maxEngine=available.reduce((a,b)=>prices[a]>=prices[b]?a:b);
  let estimate;
  try{estimate=estimateDirection(Array(sceneCount).fill(maxEngine),orderBudget).estimatedUSD;}
  catch{throw Object.assign(Error('This duration exceeds the current production budget. Choose a shorter duration.'),{expose:true});}
  // Optional single QC retry is accounted for in the reservation. Never exceed the operator cap.
  const retryReserve=env.CUTLOOPZ_OBIN_RETRY_ENABLED==='true'?Math.ceil(prices[maxEngine]*1e6)/1e6:0;
  const renderBudgetUSD=estimate+retryReserve<=orderBudget.maximumUSD?estimate+retryReserve:estimate;
  const plan={...media,wardrobeLooks,...(obinReview?{obinReview}:{}),productionVersion:1,...mode,artistGenre:typeof body.genre==='string'?body.genre.trim().slice(0,100):'',enginePriceSnapshot:prices,title:String(body.title||'').slice(0,120),genre:[body.genre,body.subgenre].filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim()).join(' / ').slice(0,100),vibe:String(body.vibe||'').slice(0,120),lyrics:String(body.lyrics||'').slice(0,12000)};
  return {plan,renderBudgetUSD};
 };
 const preparePerformanceStem=env.CUTLOOPZ_LTX_VOCAL_STEM_ENABLED==='true'?createPerformanceVocals({root,env}):null;
 const ocme=createOcme({root,mode:env.CUTLOOPZ_OCME_MODE,modelRevisions:{minimax:env.CUTLOOPZ_OCME_MINIMAX_REVISION,kling:env.CUTLOOPZ_OCME_KLING_REVISION,ltx:env.CUTLOOPZ_OCME_LTX_REVISION}});
 const prepareDirect=createDirectProductionPlanner({root,env,fetchImpl,budget,ocme,preparePerformanceStem,onDirectorFallback:e=>console.warn('[OBIN] Using local creative direction:',e.message)});
 const production=createCustomerRenderServices({root,ocme,fal,fetchImpl,credentials:env.FAL_KEY,sceneWindow:productionConcurrency(env).sceneWindow,prepareOrder,prepare:async order=>order.plan.productionVersion===1?prepareDirect(order):order.plan,enginePrices,pricingVerified:true,authorizeVariable,authorizeVariableCorrection,retryEnabled:env.CUTLOOPZ_OBIN_RETRY_ENABLED==='true'});
 return {...createTrustedCustomerServices({env,production,fetchImpl,allowMissingCheckout:true}),
  filmResearchSignal:obinPreparation?.researchSignal};
}
