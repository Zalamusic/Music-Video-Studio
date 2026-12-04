import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:net';
import path from 'node:path';

const root=await mkdtemp(path.join(tmpdir(),'premiere-server-'));
const socket=createServer().listen(0,'127.0.0.1');
await once(socket,'listening');
const port=socket.address().port;
await new Promise(r=>socket.close(r));
const base='http://127.0.0.1:'+port;
let app,log='',cookie;
async function boot(){
 log='';
 app=spawn(process.execPath,['server.js'],{env:{PATH:process.env.PATH,HOME:root,OUTPUT_DIR:path.join(root,'outputs'),
  PORT:String(port),PAYPAL_ENV:'sandbox',ENABLE_PAID_GENERATION:'false',CUTLOOPZ_APP_URL:base},stdio:['ignore','pipe','pipe']});
 for(const stream of [app.stdout,app.stderr])stream.on('data',d=>{log+=String(d)});
 for(let i=0;i<100;i++){
  if(app.exitCode!==null)break;
  try{const r=await fetch(base+'/healthz');if(r.ok){assert.deepEqual(await r.json(),{status:'ok'});return;}}catch{}
  await new Promise(r=>setTimeout(r,75));
 }
 throw Error('Local HTTP server failed: '+log);
}
async function stop(){
 if(app?.exitCode===null){
  app.kill('SIGTERM');
  const result=await once(app,'exit',{signal:AbortSignal.timeout(10000)});
  assert.deepEqual(result,[0,null],log);
 }
 app=null;
}
function request(resource,{method='GET',body,auth=false}={}){
 return fetch(base+resource,{method,redirect:'manual',headers:{...(body?{'content-type':'application/json'}:{}),...(auth?{cookie}:{})},
  ...(body?{body:JSON.stringify(body)}:{})});
}
try{
 await boot();
 const pages=['/my-studio.html','/artist.html','/cinema.html','/creator-directory.html','/hit-maker-rewards.html','/glamour-dashboard.html'];
 for(const page of pages)assert.equal((await request(page)).status,200,page);
 for(const endpoint of ['/api/paypal/create-order','/api/paypal/capture-order'])assert.equal((await request(endpoint,{method:'POST',body:{}})).status,410);
 assert.equal((await request('/api/customer/production/availability')).status,401);
 const registered=await request('/api/customer-auth/register',{method:'POST',body:{name:'Premiere Test Artist',email:'premiere@example.invalid',password:'local-fixture-6180-only'}});
 assert.equal(registered.status,201,await registered.clone().text());
 cookie=registered.headers.get('set-cookie').split(';')[0];
 const account=(await registered.json()).user;
 assert.equal((await request('/api/customer/production/availability',{auth:true})).status,503);
 const draft=await request('/api/customer-auth/studio/draft',{method:'PUT',auth:true,body:{draft:{artistName:'Persistent Artist',title:'Persistent Song',direction:'A fictional stage',obinGenre:'R&B',obinVibe:'Surreal'}}});
 assert.equal(draft.status,200,await draft.clone().text());
 assert.equal((await request('/api/customer/recent-videos',{auth:true})).status,200);
 assert.equal((await request('/api/customer/notifications',{auth:true})).status,200);
 assert.equal((await request('/api/customer/pilot/orders',{method:'POST',auth:true,body:{}})).status,410);
 assert.equal((await request('/api/customer/production/orders',{method:'POST',auth:true,body:{}})).status,503);
 await stop();
 await assert.rejects(lstat(path.join(root,'outputs','customer-private','customer-worker.lock')),{code:'ENOENT'});
 await boot();
 const me=await request('/api/customer-auth/me',{auth:true});assert.equal(me.status,200,await me.clone().text());assert.equal((await me.json()).user.id,account.id);
 const read=await request('/api/customer-auth/studio/draft',{auth:true});assert.equal(read.status,200);
 const restored=(await read.json()).draft;assert.equal(restored.artistName,'Persistent Artist');assert.equal(restored.obinGenre,'R&B');assert.equal(restored.obinVibe,'Surreal');
 await stop();
 console.log('Premiere HTTP: real startup and restart, auth and draft persistence, protected routes and paid-off behavior passed.');
}finally{try{await stop();}finally{await rm(root,{recursive:true,force:true});}}
