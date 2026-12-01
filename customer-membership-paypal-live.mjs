// Dedicated live membership transport; explicitly enabled.
export function createLiveMembershipPayPalRequest({enabled=false,clientId,secret,fetchImpl=fetch,clock=Date.now}={}){
 if(enabled!==true||!clientId||!secret)throw Error('Live membership checkout disabled or credentials missing');
 const base='https://api-m.paypal.com';let token,expires=0;
 async function send(url,options){const r=await fetchImpl(base+url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(`PayPal HTTP ${r.status}`);return r.json();}
 return async function request(method,route,body,key){
 if(!['GET','POST'].includes(method)||!/^\/v2\/checkout\/orders(?:\/[A-Za-z0-9_-]+(?:\/capture)?)?$/.test(route))throw Error('Unsupported PayPal operation');
 if(method==='POST'&&(!key||key.length>108))throw Error('Idempotency key required');
 if(!token||clock()>=expires){const t=await send('/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(clientId+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials'});if(typeof t.access_token!=='string'||!t.access_token||!Number.isFinite(t.expires_in)||t.expires_in<=0)throw Error('Invalid OAuth response');token=t.access_token;expires=clock()+Math.max(0,t.expires_in-60)*1000;}
 return send(route,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(key?{'PayPal-Request-Id':key}:{})},...(method==='POST'?{body:JSON.stringify(body??{})}:{})});
 };
}
