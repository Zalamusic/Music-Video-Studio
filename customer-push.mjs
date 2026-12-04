// Optional Web Push transport. No network calls until explicitly configured.
export function validateSubscription(s){
 const u=new URL(s?.endpoint);const h=u.hostname;
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(h))throw Error('Unsupported push endpoint');
 for(const [k,n] of [['p256dh',65],['auth',16]]){const v=s.keys?.[k];if(typeof v!=='string'||!/^[A-Za-z0-9_-]+$/.test(v)||Buffer.from(v,'base64url').length!==n)throw Error('Invalid push key');}
 return {endpoint:u.href,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}};
}
export function createPushDelivery({orders,env=process.env,onError=()=>{},load=()=>import('web-push')}){
 const configured=!!(env.CUTLOOPZ_VAPID_PUBLIC_KEY&&env.CUTLOOPZ_VAPID_PRIVATE_KEY&&env.CUTLOOPZ_VAPID_SUBJECT);
 let transport;
 return {configured,publicKey:configured?env.CUTLOOPZ_VAPID_PUBLIC_KEY:null,async tick(){if(!configured)return;
 transport??=(await load()).default;
 for(const r of orders.pendingPush(env.CUTLOOPZ_NOTIFICATION_OWNER_ID||'')){
 try{await transport.sendNotification(JSON.parse(r.subscription),JSON.stringify({kind:r.kind,orderId:r.orderId,eventId:r.id}),{TTL:86400,timeout:10000,vapidDetails:{subject:env.CUTLOOPZ_VAPID_SUBJECT,publicKey:env.CUTLOOPZ_VAPID_PUBLIC_KEY,privateKey:env.CUTLOOPZ_VAPID_PRIVATE_KEY}});orders.pushSent(r.endpoint,r.id);}
 catch(e){if([404,410].includes(e.statusCode))orders.removePush(r.userId,r.endpoint);else{orders.pushRetry(r.endpoint,r.id);onError(Error('Push delivery failed'));}}
 }
 }};
}
