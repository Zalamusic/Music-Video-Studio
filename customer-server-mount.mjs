import {productionConcurrency} from './customer-production-concurrency.mjs';
import { startCustomerPilot } from './customer-startup.mjs';
import path from 'node:path';

export async function mountCustomerProductionOnServer({ app, authRouter, env = process.env, services, ownerPolicy, start = startCustomerPilot }) {
 const configured=env.PAYPAL_ENV;
 const environment=configured==='live'?'live':'sandbox';
 const validEnvironment=['sandbox','live'].includes(configured)&&(configured!=='live'||env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true');
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(!path.isAbsolute(root||''))throw Error('Private persistent root required');
 if(typeof authRouter?.authenticatedUser!=='function'||!services?.prepareOrder||!services?.prepare||
    !services?.coordinator?.advance||!services?.adapter?.download)throw Error('Trusted production services required');
 const hasCheckout=validEnvironment&&typeof services.request==='function'&&!!env.PAYPAL_MERCHANT_ID;
 if(!hasCheckout&&!ownerPolicy?.enabled())throw Error(validEnvironment?'PayPal checkout credentials or merchant ID not configured; owner test not enabled':'PayPal sandbox or authorized live checkout required; owner test not enabled');
 const enabled=()=>hasCheckout&&env.PAYPAL_ENV===environment&&env.ENABLE_PAID_GENERATION==='true'&&
  (environment==='sandbox'||env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true');
 const runtime = await start(app, { ...services,root,environment,workerEnv:env,ownerPolicy,request:hasCheckout?services.request:null,merchantId:hasCheckout?env.PAYPAL_MERCHANT_ID:null,
  jobWorkers: productionConcurrency(env).jobWorkers,
  registrationRecords: () => authRouter.registrationRecords?.() ?? [],
  authenticatedUser: req => authRouter.authenticatedUser(req), enabled });
 return { state: 'mounted', runtime, enabled };
}

// Compatibility for offline tools that still import the old mount name. The website
// uses the production mount above and does not read the customer pilot toggle.
export async function mountCustomerPilotOnServer(opts = {}) {
 if ((opts.env ?? process.env).CUTLOOPZ_CUSTOMER_PILOT_ENABLED !== 'true') return { state: 'disabled' };
 const env=opts.env??process.env;
 if(env.PAYPAL_ENV!=='sandbox'&&!(env.PAYPAL_ENV==='live'&&env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true'))throw Error('Explicit PayPal sandbox required');
 return mountCustomerProductionOnServer(opts);
}
