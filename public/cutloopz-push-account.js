'use strict';
(()=>{
 let request=0;
 const list=document.getElementById('accountNotifications');
 const refresh=document.getElementById('refreshNotifications');
 const labels={signup:'A new artist joined CutLoopz',paid:'Purchase confirmed',complete:'Video ready to watch',failed:'Video production failed','needs-review':'Video needs attention','glamour-expiry-20':'Glamour expires in 20 days','glamour-expiry-10':'Glamour expires in 10 days','glamour-expiry-3':'Glamour expires in 3 days','glamour-expiry-0':'Glamour membership expired','glamour-expiry-7':'Glamour expires in 7 days','glamour-expiry-1':'Glamour expires soon','glamour-expired':'Glamour membership expired'};
 window.cutloopzClearNotifications=()=>{request++;list?.replaceChildren();if(refresh)refresh.disabled=false;};
 window.cutloopzLoadNotifications=async()=>{
  if(!list)return;const token=++request;
  if(refresh)refresh.disabled=true;
  try{
   const res=await fetch('/api/customer/notifications',{credentials:'same-origin',cache:'no-store'});
   if(!res.ok)throw Error('Notifications are temporarily unavailable.');
   const {notifications}=await res.json();if(token!==request)return;
   list.replaceChildren();
   const items=Array.isArray(notifications)?notifications:[];
   for(const item of items){
    if(!Object.hasOwn(labels,item.kind)||!/^(?:\/account\.html|\/glamour-dashboard\.html|\/cinema\.html\?order=[a-f0-9-]{36})$/i.test(item.url||''))continue;
    const row=document.createElement('p');
    const link=document.createElement('a');link.href=item.url;link.textContent=labels[item.kind];row.append(link);
    const date=new Date(item.createdAt);
    if(Number.isFinite(date.getTime())){const time=document.createElement('time');time.dateTime=date.toISOString();time.textContent=' · '+date.toLocaleString();row.append(time);}
    list.append(row);
   }
   if(!list.childElementCount)list.textContent='No notifications yet.';
  }catch(e){if(token===request)list.textContent=e.message;}
  finally{if(token===request&&refresh)refresh.disabled=false;}
 };
 refresh?.addEventListener('click',()=>{void window.cutloopzLoadNotifications();});
 const supported=()=>isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
 async function api(path,body){const r=await fetch('/api/customer/push/'+path,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('Notification service unavailable');return r.json();}
 async function disable(){if(!supported())return;const reg=await navigator.serviceWorker.getRegistration('/');const sub=await reg?.pushManager.getSubscription();if(!sub)return;try{await api('unsubscribe',{endpoint:sub.endpoint});}finally{if(!await sub.unsubscribe())throw Error('Could not disable device notifications');}}
 window.cutloopzDisablePush=disable;
 async function enable(){if(!supported())throw Error('Notifications are not supported on this device');const {publicKey}=await api('key');if(!publicKey)throw Error('Notifications are not configured yet');if(await Notification.requestPermission()!=='granted')throw Error('Notification permission was not granted');const reg=await navigator.serviceWorker.register('/cutloopz-notification-worker.js',{scope:'/'});await navigator.serviceWorker.ready;const old=await reg.pushManager.getSubscription();if(old){await disable();}const key=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-publicKey.length%4)%4)),c=>c.charCodeAt(0));const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});try{await api('subscribe',sub.toJSON());}catch(e){await sub.unsubscribe();throw e;}}
 for(const [id,fn,msg] of [['enablePush',enable,'Device notifications enabled.'],['disablePush',disable,'Device notifications disabled.']]){const b=document.getElementById(id);if(!b)continue;b.disabled=!supported();b.addEventListener('click',async()=>{b.disabled=true;try{await fn();document.getElementById('pushStatus').textContent=msg;}catch(e){document.getElementById('pushStatus').textContent=e.message;}finally{b.disabled=false;}});}
})();
