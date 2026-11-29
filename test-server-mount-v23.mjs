import assert from 'node:assert/strict';import {mountCustomerPilotOnServer as mount} from './customer-server-mount.mjs';
assert.equal((await mount({env:{}})).state,'disabled');
const env={CUTLOOPZ_CUSTOMER_PILOT_ENABLED:'true',PAYPAL_ENV:'sandbox',CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:'/private/pilot',PAYPAL_MERCHANT_ID:'test'};
await assert.rejects(mount({env:{...env,PAYPAL_ENV:'live'}}),/sandbox/);
await assert.rejects(mount({env:{...env,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:'relative'}}),/root/);
await assert.rejects(mount({env}),/services/);
const services={prepareOrder(){},prepare(){},coordinator:{advance(){}},adapter:{download(){}},request(){}};const authRouter={authenticatedUser:async()=>({id:'test'})};let called=0;
const result=await mount({env,services,authRouter,app:{},start:async(app,opts)=>{called++;assert.equal(opts.enabled(),false);assert.equal((await opts.authenticatedUser({})).id,'test');env.ENABLE_PAID_GENERATION='true';assert.equal(opts.enabled(),true);env.PAYPAL_ENV='live';assert.equal(opts.enabled(),false);return {};}});assert.equal(result.state,'mounted');assert.equal(called,1);console.log('Server mount: 10 assertions passed');
