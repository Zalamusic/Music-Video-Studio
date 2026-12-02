/* Push receiver only; subscriptions and server delivery are separate. */
const kinds={signup:'New artist registered',paid:'Purchase confirmed',complete:'Your video is ready','needs-review':'Video requires attention'};
function resultURL(id){return typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id)?'/cinema.html?order='+encodeURIComponent(id):null;}
self.addEventListener('push',event=>{
 let data;try{data=event.data.json();}catch{return;}
 if(!data||!Object.hasOwn(kinds,data.kind))return;
 const url=data.kind==='signup'?'/account.html':resultURL(data.orderId);if(!url)return;
 event.waitUntil(self.registration.showNotification(kinds[data.kind],{body:data.kind==='signup'?'A new artist has joined CutLoopz.':'Open CutLoopz to view your order status.',icon:'/notification-icons/'+(data.kind==='signup'?'paid':data.kind)+'.svg',tag:'cutloopz:'+data.orderId+':'+data.kind,data:{orderId:data.orderId,kind:data.kind}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const url=event.notification.data?.kind==='signup'?'/account.html':resultURL(event.notification.data?.orderId);if(!url)return;
 event.waitUntil(self.clients.openWindow(new URL(url,self.location.origin).href));
});
