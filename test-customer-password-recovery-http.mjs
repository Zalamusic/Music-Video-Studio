import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {once} from 'node:events';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {createCustomerAuthRouter} from './customer-auth.js';
test('password reset uses a single-use expiring token and invalidates old sessions over real HTTP without SMTP',async()=>{
 const storageDirectory=await mkdtemp(path.join(os.tmpdir(),'cutloopz-recovery-http-'));
 let server;
 try{
  let capture=[];
  const app=express();app.use(express.json());
  const auth=createCustomerAuthRouter({storageDirectory,deliverPasswordReset:async(email,name,token)=>capture.push({email,name,token})});
  app.use('/auth',auth);
  app.get('/alive',async(req,res)=>{const u=await auth.authenticatedUser(req);res.sendStatus(u?.id?200:401);});
  server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const post=(route,body)=>fetch(base+'/auth/'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const email='local-account@example.invalid', name='Local Recovery';
  const registration=await post('register',{email,name,password:'original-local-test-secret'});
  assert.equal(registration.status,201,await registration.clone().text());
  const cookie=registration.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base+'/alive',{headers:{cookie}})).status,200);
  const unknown=await post('forgot-password',{email:'missing-account@example.invalid'});
  assert.equal(unknown.status,200);
  const known=await post('forgot-password',{email});
  assert.equal(known.status,200);assert.deepEqual(await unknown.json(),await known.json());assert.equal(capture.length,1);
  const {token}=capture[0];assert.match(token,/^[a-f0-9]{64}$/);
  const options=['winner-a-test-password','winner-b-test-password'];
  const results=await Promise.all(options.map(password=>post('reset-password',{token,password})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
  assert.equal((await post('reset-password',{token,password:'reuse-test-password'})).status,400);
  assert.equal((await fetch(base+'/alive',{headers:{cookie}})).status,401);
  assert.equal((await post('login',{email,password:options[results.findIndex(r=>r.status===200)]})).status,200);
 }finally{if(server)await new Promise(r=>server.close(r));await rm(storageDirectory,{recursive:true,force:true});}
});
