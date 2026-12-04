/* Device notifications are delivered only to an authenticated opt-in subscription. */
const kinds={
 signup:{title:'New artist registered',body:'A new artist has joined CutLoopz.',icon:'paid'},
 paid:{title:'Purchase confirmed',body:'Open CutLoopz to view your order status.',icon:'paid'},
 complete:{title:'Your video is ready',body:'Open your video in the CutLoopz Video Theater.',icon:'complete'},
 failed:{title:'Video production failed',body:'Open CutLoopz to view your production status.',icon:'needs-review'},
 'needs-review':{title:'Video requires attention',body:'Open CutLoopz to view your production status.',icon:'needs-review'},
 'glamour-expiry-20':{title:'Glamour expires in 20 days',body:'Review your wardrobe and membership.',icon:'paid'},
 'glamour-expiry-10':{title:'Glamour expires in 10 days',body:'Review your wardrobe and membership.',icon:'paid'},
 'glamour-expiry-3':{title:'Glamour expires in 3 days',body:'Review your wardrobe and membership.',icon:'paid'},
 'glamour-expiry-0':{title:'Glamour membership expired',body:'Review your membership status.',icon:'paid'},
 'glamour-expiry-7':{title:'Glamour expires in 7 days',body:'Review your wardrobe and membership.',icon:'paid'},
 'glamour-expiry-1':{title:'Glamour expires soon',body:'Review your wardrobe and membership.',icon:'paid'},
 'glamour-expired':{title:'Glamour membership expired',body:'Review your membership status.',icon:'paid'}
};
function destination(data){
 if(!data||!Object.hasOwn(kinds,data.kind))return null;
 if(data.kind==='signup')return '/account.html';
 if(data.kind.startsWith('glamour-'))return '/glamour-dashboard.html';
 return typeof data.orderId==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.orderId)?'/cinema.html?order='+encodeURIComponent(data.orderId):null;
}
self.addEventListener('push',event=>{
 let data;try{data=event.data.json();}catch{return;}
 if(!destination(data))return;
 const {title,body,icon}=kinds[data.kind];
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/notification-icons/'+icon+'.svg',tag:'cutloopz:'+(data.eventId||data.orderId||'')+':'+data.kind,data:{orderId:data.orderId,kind:data.kind}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const url=destination(event.notification.data);if(!url)return;
 event.waitUntil(self.clients.openWindow(new URL(url,self.location.origin).href));
});
