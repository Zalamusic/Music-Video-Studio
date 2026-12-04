import {productionConcurrency} from './customer-production-concurrency.mjs';
import { startCustomerPilot } from './customer-startup.mjs';
import path from 'node:path';

export async function mountCustomerProductionOnServer({ app, authRouter, env = process.env, services, start = startCustomerPilot }) {
 const environment = env.PAYPAL_ENV;
 if (!['sandbox','live'].includes(environment) || (environment === 'live' && env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED !== 'true')) {
  throw Error('Explicit PayPal sandbox or authorized live checkout required');
 }
 const root = env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if (!path.isAbsolute(root || '') || !env.PAYPAL_MERCHANT_ID) throw Error('Private persistent root and merchant required');
 if (typeof authRouter?.authenticatedUser !== 'function' || !services?.prepareOrder || !services?.prepare ||
     !services?.coordinator?.advance || !services?.adapter?.download || !services?.request) throw Error('Trusted production services required');
 const enabled = () => env.PAYPAL_ENV === environment && env.ENABLE_PAID_GENERATION === 'true' &&
  (environment === 'sandbox' || env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED === 'true');
 const runtime = await start(app, { ...services, root, environment, merchantId: env.PAYPAL_MERCHANT_ID,
  jobWorkers: productionConcurrency(env).jobWorkers,
  registrationRecords: () => authRouter.registrationRecords?.() ?? [],
  authenticatedUser: req => authRouter.authenticatedUser(req), enabled });
 return { state: 'mounted', runtime, enabled };
}

// Compatibility for offline tools that still import the old mount name. The website
// uses the production mount above and does not read the customer pilot toggle.
export async function mountCustomerPilotOnServer(opts = {}) {
 if ((opts.env ?? process.env).CUTLOOPZ_CUSTOMER_PILOT_ENABLED !== 'true') return { state: 'disabled' };
 return mountCustomerProductionOnServer(opts);
}
