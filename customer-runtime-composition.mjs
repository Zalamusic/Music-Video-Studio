import {applyReviewedPrompts} from './customer-reviewed-prompts.mjs';
import path from 'node:path';
import {realpath,readFile,stat} from 'node:fs/promises';
import {createMediaIntake} from './customer-media-intake.mjs';
import {planCustomerScenes} from './customer-scene-planner.mjs';
import {validateScenePreparation} from './customer-scene-preparation.mjs';
import {createCustomerRenderServices} from './customer-render-services.mjs';
import {createTrustedCustomerServices} from './customer-trusted-services.mjs';
// Operator-owned manifests only. No customer-supplied paths or approval flags.
export async function composeCustomerRuntime({env=process.env,fal,fetchImpl=fetch}={}){
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(env.PAYPAL_ENV!=='sandbox'||!path.isAbsolute(root||'')||await realpath(root)!==root)throw Error('Canonical sandbox storage required');
 if(env.CUTLOOPZ_PRICING_VERIFIED!=='true'||!env.FAL_KEY)throw Error('Provider configuration and verified pricing required');
 const enginePrices={minimax:Number(env.CUTLOOPZ_MINIMAX_5S_USD),ltx:Number(env.CUTLOOPZ_LTX_5S_USD)};
 const key=x=>{if(typeof x!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(x))throw Error('Invalid manifest key');return x;};
 async function manifest(...parts){const p=path.join(root,'approved-manifests',...parts.map(key))+'.json';const f=await realpath(p);if(f!==p||!(await stat(f)).isFile())throw Error('Invalid manifest');return JSON.parse(await readFile(f,'utf8'));}
 const intake=createMediaIntake({root,resolveOwnedAsset:(user,id)=>manifest('assets',user,id)});
 const prepareOrder=async(user,body)=>{
  const media=await intake(user,body);
  const m=await manifest('plans',user.id,body.planId);
  if(m.approved!==true||m.userId!==user.id||m.songId!==body.songId||JSON.stringify(m.photoIds)!==JSON.stringify(body.photoIds)||m.durationSeconds!==media.durationSeconds||m.format!==media.format||m.creativeDirection!==media.creativeDirection)throw Error('Approved matching plan required');
  const plan=await validateScenePreparation({...applyReviewedPrompts(planCustomerScenes(media,m.beats),m.reviewedScenes),sceneFrames:m.sceneFrames},{root});
  const renderBudgetUSD=plan.sceneEngines.reduce((sum,e)=>sum+enginePrices[e],0);
  if(!Number.isFinite(renderBudgetUSD)||renderBudgetUSD<=0||renderBudgetUSD>40)throw Error('Render budget exceeded');
  return {plan,renderBudgetUSD};
 };
 const production=createCustomerRenderServices({root,fal,prepareOrder,prepare:async order=>order.plan,enginePrices,pricingVerified:true});
 return createTrustedCustomerServices({env,production,fetchImpl});
}
