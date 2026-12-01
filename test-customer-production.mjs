import assert from 'node:assert/strict';
import {createCustomerProduction} from './customer-production.mjs';
let claimed=false,creates=0;const o={userId:'a',priceCents:6999,renderBudgetUSD:20,payment:{status:'COMPLETED',currency:'USD',amountCents:6999,captureId:'cap',verified:true}};
const svc=createCustomerProduction({enabled:()=>true,orders:{get:async()=>o,claim:async()=>{if(claimed)return false;claimed=true;return true},attach:async(_,id)=>o.jobId=id},prepare:async()=>({durationSeconds:120}),coordinator:{create:async p=>{creates++;assert.equal(p.maximumEstimatedUSD,20);return {id:'job'}},read:async()=>({status:'ready',clips:[{status:'ready'}]})}});
await assert.rejects(svc.start({id:'b'},'order'),/unavailable/);
o.payment.verified=false;await assert.rejects(svc.start({id:'a'},'order'),/payment/);o.payment.verified=true;
assert.equal((await svc.start({id:'a'},'order')).jobId,'job');assert.equal((await svc.start({id:'a'},'order')).jobId,'job');assert.equal(creates,1);assert.equal((await svc.status({id:'a'},'order')).status,'assembling');await assert.rejects(svc.status({id:'b'},'order'),/unavailable/);console.log('7 assertions passed');
