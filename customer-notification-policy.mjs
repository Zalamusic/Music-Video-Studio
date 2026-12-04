export const membershipReminderKinds=new Set(['glamour-expired','glamour-expiry-20','glamour-expiry-10','glamour-expiry-7','glamour-expiry-3','glamour-expiry-1','glamour-expiry-0']);
export function notificationURL({kind,orderId}){
 if(kind==='signup')return '/account.html';
 if(membershipReminderKinds.has(kind))return '/glamour-dashboard.html';
 if(['paid','complete','needs-review','failed'].includes(kind)&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId||''))return '/cinema.html?order='+encodeURIComponent(orderId);
 return null;
}
export function recordMembershipReminder(db,{userId,id,kind,createdAt=new Date().toISOString()}={}){
 if(typeof userId!=='string'||!userId||typeof id!=='string'||!id||id.length>300||!membershipReminderKinds.has(kind)||!Number.isFinite(Date.parse(createdAt)))throw Error('Invalid membership reminder');
 db.prepare('INSERT OR IGNORE INTO order_notifications VALUES(?,?,?,?,?)').run('glamour:'+userId+':'+id,userId,'',kind,new Date(createdAt).toISOString());
 return true;
}
