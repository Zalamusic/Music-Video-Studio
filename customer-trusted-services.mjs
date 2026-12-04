import {createLiveMembershipPayPalRequest} from './customer-membership-paypal-live.mjs';
import {createSandboxPayPalRequest} from './customer-paypal-http.mjs';
// Explicit dependency injection; never fabricate media or enable a partial runtime.
export function createTrustedCustomerServices({env=process.env,production,fetchImpl=fetch}={}) {
 if(env.PAYPAL_ENV!=='sandbox' && !(env.PAYPAL_ENV==='live' && env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED==='true')) throw Error('Explicit PayPal sandbox required');
 if(!production || typeof production.prepareOrder!=='function' || typeof production.prepare!=='function' || typeof production.coordinator?.advance!=='function' || typeof production.adapter?.download!=='function') throw Error('Real production dependencies required; customer pilot cannot start');
 const request=(env.PAYPAL_ENV==='live'?opts=>createLiveMembershipPayPalRequest({...opts,enabled:true}):createSandboxPayPalRequest)({clientId:env.PAYPAL_CLIENT_ID,secret:env.PAYPAL_CLIENT_SECRET,fetchImpl});
 return {prepareOrder:production.prepareOrder,prepare:production.prepare,coordinator:production.coordinator,adapter:production.adapter,prepareContinuity:production.prepareContinuity,request};
}
