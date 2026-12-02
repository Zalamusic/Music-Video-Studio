import {startCustomerPilot} from './customer-startup.mjs';
import path from 'node:path';
// Explicit opt-in; no provider calls or routes when disabled. Dependencies must be supplied by trusted server code.
export async function mountCustomerPilotOnServer({app,authRouter,env=process.env,services, start=startCustomerPilot}){
 if(env.CUTLOOPZ_CUSTOMER_PILOT_ENABLED!=='true')return {state:'disabled'};
 if(env.PAYPAL_ENV!=='sandbox')throw Error('Explicit PayPal sandbox required');
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(!path.isAbsolute(root||'')||!env.PAYPAL_MERCHANT_ID)throw Error('Private persistent root and merchant required');
 if(typeof authRouter?.authenticatedUser!=='function'||!services?.prepareOrder||!services?.prepare||!services?.coordinator?.advance||!services?.adapter?.download||!services?.request)throw Error('Trusted production services required');
 const runtime=await start(app,{...services,root,merchantId:env.PAYPAL_MERCHANT_ID,registrationRecords:()=>authRouter.registrationRecords?.() ?? [],authenticatedUser:req=>authRouter.authenticatedUser(req),enabled:()=>env.CUTLOOPZ_CUSTOMER_PILOT_ENABLED==='true'&&env.PAYPAL_ENV==='sandbox'&&env.ENABLE_PAID_GENERATION==='true'});
 return {state:'mounted',runtime};
}
