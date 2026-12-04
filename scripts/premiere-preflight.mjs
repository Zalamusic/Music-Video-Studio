// Configuration-only smoke check. No HTTP calls, auth tokens or charges.
import {execFileSync} from 'node:child_process';
import {configuredProductionBudget} from '../customer-production-capabilities.mjs';
import {createOwnerProductionPolicy} from '../customer-owner-production.mjs';
import {productionConcurrency} from '../customer-production-concurrency.mjs';
const env=process.env;
const tool=(command,args=[])=>{
 try{execFileSync(command,args,{stdio:'ignore',timeout:3000});return true;}catch{return false;}
};
const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT||((env.OUTPUT_DIR||'/app/outputs')+'/customer-private');
const tools={flock:tool('flock',['--version']),getconf:tool('getconf',['CLK_TCK']),ffmpeg:tool('ffmpeg',['-version']),ffprobe:tool('ffprobe',['-version'])};
let providerRates=null,priceProblem=null,concurrency=null,concurrencyProblem=null;
try{providerRates=configuredProductionBudget(env).prices;}catch(e){priceProblem=e.message;}
try{concurrency=productionConcurrency(env);}catch(e){concurrencyProblem=e.message;}
const envName=env.PAYPAL_ENV||'sandbox';
const live=envName==='live';
const checkoutEnvironment=envName==='sandbox'||(live&&env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true');
const paypalConfig=checkoutEnvironment&&Boolean(
 (env.PAYPAL_CLIENT_ID||(live&&env.PAYPAL_LIVE_CLIENT_ID))&&
 (env.PAYPAL_CLIENT_SECRET||(live&&env.PAYPAL_LIVE_CLIENT_SECRET))&&
 (env.PAYPAL_MERCHANT_ID||(live&&env.PAYPAL_LIVE_MERCHANT_ID)));
const prerequisites=Boolean(Object.values(tools).every(Boolean)&&root.startsWith('/')&&env.FAL_KEY&&providerRates&&concurrency&&env.ENABLE_PAID_GENERATION==='true');
const owner=createOwnerProductionPolicy(env);
console.log(JSON.stringify({tools,privateRootAbsolute:root.startsWith('/'),fiveSecondConfiguredProviderRates:providerRates,priceProblem,concurrency,concurrencyProblem,
 hasFalKey:!!env.FAL_KEY,ownerConfigReady:prerequisites&&owner.enabled(),ownerEstimateCapUSD:owner.enabled()?owner.maxRenderUSD:null,
 paypalEnvironment:envName,customerCheckoutConfigReady:prerequisites&&paypalConfig,providersActuallyVerified:false,
 note:'Configuration only. Validate the mounted disk, provider account, merchant, and output separately.'},null,2));
