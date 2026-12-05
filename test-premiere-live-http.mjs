import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import path from 'node:path';

const root=await mkdtemp(path.join(tmpdir(),'premiere-live-'));
const socket=createServer().listen(0,'127.0.0.1');
await once(socket,'listening');
const port=socket.address().port;
await new Promise(r=>socket.close(r));
const base='http://127.0.0.1:'+port, output=path.join(root,'output');
const preload=path.join(root,'fake-provider.mjs');
await writeFile(preload,`
import assert from 'node:assert/strict';
let unit,captured=false;
globalThis.fetch=async (resource,opts={})=>{
 const u=new URL(resource.url||resource);
 assert.equal(u.origin,'https://api-m.paypal.com','No other provider network allowed');
 const key=opts.headers?.['PayPal-Request-Id'];
 if(u.pathname==='/v1/oauth2/token')return Response.json({access_token:'fixture',expires_in:600});
 if(u.pathname==='/v2/checkout/orders'&&opts.method==='POST'){
  const b=JSON.parse(opts.body);
  assert.equal(b.intent,'CAPTURE');assert.equal(b.purchase_units.length,1);
  unit=b.purchase_units[0];
  assert.equal(unit.payee.merchant_id,'LOCALTEST');assert.equal(unit.amount.value,'7.99');
  assert.equal(unit.custom_id,unit.reference_id);
  assert.ok(key);return Response.json({id:'FIXTURE-ORDER-01'});
 }
 if(u.pathname==='/v2/checkout/orders/FIXTURE-ORDER-01/capture'&&opts.method==='POST'){
  assert.ok(key);assert.ok(!captured,'repeat capture');captured=true;
  return Response.json({id:'FIXTURE-ORDER-01'});
 }
 if(u.pathname==='/v2/checkout/orders/FIXTURE-ORDER-01'&&opts.method==='GET')
  return Response.json({id:'FIXTURE-ORDER-01',intent:'CAPTURE',status:captured?'COMPLETED':'APPROVED',purchase_units:[{...unit,...(captured?{payments:{captures:[{id:'FIXTURE-CAPTURE-01',status:'COMPLETED',amount:unit.amount}]}}:{})}]});
 throw Error('Unexpected fixture request '+u.pathname);
};
`);
const env={PATH:process.env.PATH,HOME:root,PORT:String(port),OUTPUT_DIR:output,PAYPAL_ENV:'live',
 ENABLE_PAID_GENERATION:'true',CUTLOOPZ_LIVE_CHECKOUT_ENABLED:'true',
 PAYPAL_CLIENT_ID:'fake-public',PAYPAL_CLIENT_SECRET:'fixture-only',PAYPAL_MERCHANT_ID:'LOCALTEST',
 FAL_KEY:'fixture-only',CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_MINIMAX_5S_USD:'0.90',CUTLOOPZ_LTX_5S_USD:'0.90'};
const app=spawn(process.execPath,['--import',preload,'server.js'],{env,stdio:['ignore','pipe','pipe']});
let log='';for(const s of [app.stdout,app.stderr])s.on('data',b=>log+=b);
const req=(p,{cookie,data,form}={})=>fetch(base+p,{method:data||form?'POST':'GET',headers:{...(cookie?{cookie}:{}),...(data?{'content-type':'application/json'}:{})},body:form||(data?JSON.stringify(data):undefined)});
async function reg(name){
 const r=await req('/api/customer-auth/register',{data:{name,email:name+'@example.invalid',password:'test-person-only-12345'}});
 assert.equal(r.status,201,await r.clone().text());
 return r.headers.get('set-cookie').split(';')[0];
}
async function upload(cookie,kind,blob,file){
 const form=new FormData();form.append('file',blob,file);
 const r=await req('/api/customer/production/assets/'+kind,{cookie,form});
 assert.equal(r.status,200,await r.clone().text());
 return (await r.json()).id;
}
try{
 for(let i=0;i<100;i++){
  if(app.exitCode!==null)throw Error(log);
  try{if((await req('/healthz')).ok)break;}catch{}
  await new Promise(r=>setTimeout(r,80));
 }
 const artist=await reg('Fixtureartist'), stranger=await reg('Fixturestranger');
 const availability=await req('/api/customer/production/availability',{cookie:artist});
 assert.equal(availability.status,200,log);
 assert.equal((await availability.json()).environment,'live');
 const wav=Buffer.alloc(44+32000*16);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);
 wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
 const audio=await upload(artist,'audio',new Blob([wav],{type:'audio/wav'}),'sample.wav');
 const fixtureImage=await readFile('public/a_sleek_cinematic_logo_on_a_black_background_a_g.png');
 const photo=await upload(artist,'image',new Blob([fixtureImage],{type:'image/png'}),'sample.png');
 const orders='/api/customer/production/orders';
 const data={requestId:randomUUID(),songId:audio,photoIds:[photo],durationSeconds:15,format:'vertical',artistName:'Fixtureartist',
 title:'Fixture Only',genre:'R&B',vibe:'Club',creativeDirection:'Use a blue stage.',audioRightsConfirmed:true,price:'0.01'};
 assert.equal((await req(orders,{cookie:stranger,data})).status,400); 
 const obinInput={...data,requestId:randomUUID(),subgenre:'Alternative R&B'};
 delete obinInput.price;
 const reviewed=await req('/api/customer/production/preparation',{cookie:artist,data:obinInput});
 assert.equal(reviewed.status,200,await reviewed.clone().text());
 const reviewPayload=await reviewed.json();
 assert.equal(reviewPayload.providerCalls,0);assert.equal(reviewPayload.variableDispatch,false);
 const obinReview={id:reviewPayload.preparationId,renderer:'existing-fixed-production'};
 assert.equal((await req(orders,{cookie:artist,data:{...obinInput,obinReview,subgenre:'changed'}})).status,400);
 const reviewedCheckout=await req(orders,{cookie:artist,data:{...obinInput,obinReview}});
 assert.equal(reviewedCheckout.status,200,await reviewedCheckout.clone().text());
 assert.equal((await reviewedCheckout.json()).price,'7.99');

 const created=await req(orders,{cookie:artist,data});
 assert.equal(created.status,200,await created.clone().text());
 const order=await created.json();assert.equal(order.price,'7.99');
 assert.equal((await (await req(orders,{cookie:artist,data})).json()).id,order.id);
 const url=orders+'/'+order.id;
 assert.equal((await req(url,{cookie:stranger})).status,400);
 const opened=await req(url+'/checkout',{cookie:artist,data:{}});
 assert.equal(opened.status,200,await opened.clone().text());
 const {paypalId}=await opened.json();assert.equal(paypalId,'FIXTURE-ORDER-01');
 assert.equal((await req(url+'/capture',{cookie:artist,data:{paypalId:'WRONG'}})).status,400);
 for(let i=0;i<2;i++){
  const capture=await req(url+'/capture',{cookie:artist,data:{paypalId}});
  assert.equal(capture.status,200,await capture.clone().text());
  const status=await capture.json();assert.equal(status.paid,true);assert.equal(status.state,'queued');
 }
 const filmPage=await req('/my-studio.html',{cookie:artist});
 assert.match(await filmPage.text(),/value="short-film"/);
 const filmOrder=await req(orders,{cookie:artist,data:{...data,requestId:randomUUID(),productionStyle:'short-film'}});
 assert.equal(filmOrder.status,200,await filmOrder.clone().text());
 assert.equal((await filmOrder.json()).price,'7.99');
 const boundary=await req(orders,{cookie:artist,data:{...data,requestId:randomUUID(),durationSeconds:60}});
 // The 16-second uploaded fixture cannot be bought for a longer-duration quote.
 assert.equal(boundary.status,400);
 const notification=await (await req('/api/customer/notifications',{cookie:artist})).json();
 assert.ok(notification.notifications.some(n=>n.kind==='paid'&&n.orderId===order.id));
 const rewards=await req('/api/customer-order-history',{cookie:artist});
 assert.equal(rewards.status,200,await rewards.clone().text());
 const history=await rewards.json();
 assert.ok(history.orders.some(record=>record.id===order.id&&record.paymentStatus==='completed'&&record.videoStatus==='queued'));
 assert.equal(history.loyalty.qualifyingVideos,0);
 console.log('Premiere live HTTP fixture: real server, uploads, owner isolation, protected price, fake PayPal capture/replay, queue, purchase notification. No network provider called.');
}finally{
 if(app.exitCode===null){app.kill('SIGTERM');await once(app,'exit',{signal:AbortSignal.timeout(10000)});}
 await rm(root,{recursive:true,force:true});
}
