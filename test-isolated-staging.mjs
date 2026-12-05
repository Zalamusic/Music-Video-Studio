import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {createIsolatedStagingGuard} from './customer-isolated-staging.mjs';

test('staging requires its separate perimeter before login and file routes; health exposes status only',async()=>{
 const secret=randomBytes(32).toString('base64url');
 const env={CUTLOOPZ_ISOLATED_STAGING:'true',CUTLOOPZ_STAGE_HTTP_TOKEN:secret,PAYPAL_ENV:'sandbox'};
 const app=express();app.use(createIsolatedStagingGuard({env}));
 app.get('/healthz',(_q,r)=>r.json({status:'ok'}));
 app.get('/my-studio.html',(_q,r)=>r.sendStatus(204));
 app.post('/api/customer/production/assets/audio',(_q,r)=>r.sendStatus(204));
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 try{
  assert.deepEqual(await(await fetch(base+'/healthz')).json(),{status:'ok'});
  const denied=await fetch(base+'/my-studio.html');assert.equal(denied.status,401);
  assert.match(denied.headers.get('cache-control'),/no-store/);
  assert.match(denied.headers.get('www-authenticate'),/Basic realm/);
  const good={authorization:'Basic '+Buffer.from('staging:'+secret).toString('base64')};
  assert.equal((await fetch(base+'/my-studio.html',{headers:good})).status,204);
  assert.equal((await fetch(base+'/api/customer/production/assets/audio',{method:'POST'})).status,401);
  assert.equal((await fetch(base+'/api/customer/production/assets/audio',{method:'POST',headers:good})).status,204);
 }finally{await new Promise(r=>server.close(r));}
 for(const bad of [{...env,CUTLOOPZ_STAGE_HTTP_TOKEN:''},{...env,CUTLOOPZ_LIVE_CHECKOUT_ENABLED:'true'},{...env,PAYPAL_ENV:'live'}]){
  const res={set(){return this;},status(x){this.code=x;return this;},json(){}};
  createIsolatedStagingGuard({env:bad})({method:'GET',path:'/healthz'},res,()=>assert.fail('must fail closed'));assert.equal(res.code,503);
 }
});
