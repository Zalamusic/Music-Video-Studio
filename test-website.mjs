import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mountCustomerWebsite} from './customer-website.mjs';
import {tmpdir} from 'node:os';
const routes=new Map();
const app={get:(p,...f)=>routes.set('GET '+p,f),post:(p,...f)=>routes.set('POST '+p,f)};
let enabled=false,created=0,worked=0;
const deps={
 authenticatedUser:async r=>r.session,
 orders:{findRequest:()=>null,create:(id,_plan,budget,priceCents)=>{assert.equal(id,'a');assert.equal(budget,10);assert.equal(priceCents,599);created++;return{id:'order',priceCents,plan:_plan}},delivered:()=>[]},
 checkout:{create:async()=> 'paypal'},experience:{history:async u=>[u.id],status:async()=>({}),capture:async()=>({})},
 worker:{runOnce:async()=>{worked++}},root:tmpdir(),prepareOrder:async()=>({plan:{durationSeconds:10},renderBudgetUSD:10}),enabled:()=>enabled
};
const svc=mountCustomerWebsite(app,deps);
for(const key of ['GET /api/customer/production/orders','GET /api/customer/pilot/orders','GET /api/customer/notifications','GET /api/customer/recent-videos','POST /api/customer/push/subscribe'])assert.ok(routes.has(key),key);
async function invoke(key,req){
 let code=200,body;const res={status(n){code=n;return this},json(x){body=x;return this},set(){return this}};
 const [a,b]=routes.get(key);let next=false;await a(req,res,()=>{next=true});if(next)await b(req,res);return {code,body};
}
const key='POST /api/customer/production/orders',session={id:'a'};
assert.equal((await invoke(key,{})).code,401);
assert.equal((await invoke(key,{session})).code,503);
assert.deepEqual((await invoke('GET /api/customer/pilot/orders',{session})).body,['a']);
enabled=true;
assert.equal((await invoke('POST /api/customer/pilot/orders',{session})).code,410);
assert.equal((await invoke(key,{session,is:()=>false})).code,400);
assert.equal((await invoke(key,{session,is:()=>true,body:{requestId:randomUUID(),durationSeconds:10}})).body.price,'5.99');
assert.equal(created,1);assert.deepEqual((await invoke('GET /api/customer/production/orders',{session})).body,['a']);
await svc.tick();assert.equal(worked,1);enabled=false;await svc.tick();assert.equal(worked,1);
console.log('Website route harness passed');
