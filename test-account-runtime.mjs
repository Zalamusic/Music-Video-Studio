import assert from 'node:assert/strict';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {startCustomerAccountRuntime} from './customer-account-runtime.mjs';
const root=await realpath(await mkdtemp(path.join(tmpdir(),'cl-account-')));const routes=new Map();const app={get:(p,...f)=>routes.set('GET '+p,f),post:(p,...f)=>routes.set('POST '+p,f)};
const opts={authRouter:{authenticatedUser:async r=>r.user},env:{CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,PAYPAL_ENV:'sandbox'}};
let runtime;try{runtime=await startCustomerAccountRuntime(app,opts);await assert.rejects(startCustomerAccountRuntime(app,opts),{code:'ELOCKACTIVE'});runtime.orders.create('artist',{title:'Test'},5);
async function invoke(key,user){let code=200,body,next=false;const req={user,is:()=>true};const res={status(n){code=n;return this},json(x){body=x;return this},set(){return this}};const [a,b]=routes.get(key);await a(req,res,()=>next=true);if(next)await b(req,res);return {code,body};}
assert.equal((await invoke('GET /api/customer/pilot/orders')).code,401);assert.equal((await invoke('GET /api/customer/pilot/orders',{id:'artist'})).body.length,1);assert.equal((await invoke('GET /api/customer/pilot/orders',{id:'other'})).body.length,0);assert.equal((await invoke('POST /api/customer/pilot/orders',{id:'artist'})).code,410);assert.equal((await invoke('POST /api/customer/production/orders',{id:'artist'})).code,503);await runtime.shutdown();runtime=null;console.log('Account fallback: authentication, isolation, paid block and exclusive lock passed');}finally{if(runtime)await runtime.shutdown();await rm(root,{recursive:true,force:true});}
