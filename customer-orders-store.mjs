import {initializeOwnerProduction} from './customer-owner-ledger.mjs';
import {initializeAutomaticLoyalty,reserveAutomaticLoyalty,commitAutomaticLoyalty} from './customer-loyalty-reservation.mjs';
import {recordMembershipReminder} from './customer-notification-policy.mjs';
import {getAutomaticLoyalty} from './customer-loyalty-reservation.mjs';
import { PILOT_PRICE_CENTS } from './customer-pilot-price.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
export function openOrders(path){
 if(!path||path===':memory:')throw Error('Persistent database required');
 const db=new DatabaseSync(path);db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,userId TEXT NOT NULL,plan TEXT NOT NULL,renderBudgetUSD REAL NOT NULL,paypalId TEXT UNIQUE,captureId TEXT UNIQUE,payment TEXT,claimed INTEGER DEFAULT 0,jobId TEXT UNIQUE);`);
 for(const [name,type] of [["priceCents","INTEGER NOT NULL DEFAULT 6999"],["deliveryPath","TEXT"],["reviewRequired","INTEGER DEFAULT 0"],["createRequestId","TEXT"],["createdAt","TEXT"]]){if(!db.prepare("PRAGMA table_info(orders)").all().some(c=>c.name===name))db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);}
 db.exec('CREATE UNIQUE INDEX IF NOT EXISTS orders_request_key ON orders(userId,createRequestId) WHERE createRequestId IS NOT NULL');
 initializeAutomaticLoyalty(db);
 const requestRow = db.prepare('SELECT id FROM orders WHERE userId=? AND createRequestId=?');
 db.exec(`CREATE TABLE IF NOT EXISTS order_notifications(id TEXT PRIMARY KEY,userId TEXT NOT NULL,orderId TEXT NOT NULL,kind TEXT NOT NULL,createdAt TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS notify_paid AFTER UPDATE OF payment ON orders WHEN NEW.payment IS NOT NULL AND OLD.payment IS NULL BEGIN INSERT OR IGNORE INTO order_notifications VALUES(NEW.id||':paid',NEW.userId,NEW.id,'paid',strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
 CREATE TRIGGER IF NOT EXISTS notify_complete AFTER UPDATE OF deliveryPath ON orders WHEN NEW.deliveryPath IS NOT NULL AND OLD.deliveryPath IS NULL BEGIN INSERT OR IGNORE INTO order_notifications VALUES(NEW.id||':complete',NEW.userId,NEW.id,'complete',strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
 CREATE TRIGGER IF NOT EXISTS notify_review AFTER UPDATE OF reviewRequired ON orders WHEN NEW.reviewRequired=1 AND OLD.reviewRequired=0 BEGIN INSERT OR IGNORE INTO order_notifications VALUES(NEW.id||':needs-review',NEW.userId,NEW.id,'needs-review',strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;`);
 db.exec(`CREATE TABLE IF NOT EXISTS push_subscriptions(endpoint TEXT PRIMARY KEY,userId TEXT NOT NULL,subscription TEXT NOT NULL,createdAt TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS push_delivery(endpoint TEXT NOT NULL,eventId TEXT NOT NULL,sent INTEGER NOT NULL DEFAULT 0,nextAt INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(endpoint,eventId));`);
 db.exec(`CREATE TABLE IF NOT EXISTS order_resolution(orderId TEXT PRIMARY KEY,kind TEXT NOT NULL,state TEXT NOT NULL,updatedAt TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS order_resolution_history(id TEXT PRIMARY KEY,orderId TEXT NOT NULL,state TEXT NOT NULL,actor TEXT NOT NULL,note TEXT NOT NULL,createdAt TEXT NOT NULL);
 CREATE TRIGGER IF NOT EXISTS resolution_open AFTER UPDATE OF reviewRequired ON orders WHEN NEW.reviewRequired=1 AND OLD.reviewRequired=0 BEGIN INSERT OR IGNORE INTO order_resolution VALUES(NEW.id,'review','open',strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
 INSERT OR IGNORE INTO order_resolution SELECT id,'review','open',strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM orders WHERE reviewRequired=1;`);
 const get=id=>{const r=db.prepare('SELECT * FROM orders WHERE id=?').get(id);return r?{...r,plan:JSON.parse(r.plan),payment:r.payment?JSON.parse(r.payment):null,ownerAuthorization:ownerLifecycle.authorization(id)}:null};
 const ownerLifecycle=initializeOwnerProduction(db,get);
 const eligibleWork="deliveryPath IS NULL AND reviewRequired=0 AND (claimed=0 OR jobId IS NOT NULL) AND ((? AND payment IS NOT NULL) OR (? AND userId=? AND renderBudgetUSD<=? AND EXISTS (SELECT 1 FROM owner_production_authorizations a WHERE a.orderId=orders.id AND a.userId=orders.userId)))";
 const findRequest=(uid,key)=>key?get(requestRow.get(uid,key)?.id??null):null;
 return {get,findRequest,
 ownerLifecycle,pendingRecovery(){return db.prepare(`SELECT orders.id,jobId,claimed,reviewRequired FROM orders WHERE deliveryPath IS NULL AND
   (payment IS NOT NULL OR EXISTS (SELECT 1 FROM owner_production_authorizations a WHERE a.orderId=orders.id AND a.userId=orders.userId))`).all()},
 rewards(userId,options){if(!userId)throw Error("Authentication required");return getAutomaticLoyalty(db,userId,options)},recordMembershipReminder(note){return recordMembershipReminder(db,note)},resolution(id){return db.prepare('SELECT kind,state,updatedAt FROM order_resolution WHERE orderId=?').get(id)||null},resolutionQueue(){return db.prepare('SELECT * FROM order_resolution ORDER BY updatedAt DESC LIMIT 200').all()},resolve(id,actor,state,note){if(!actor||!['investigating','resolved'].includes(state)||typeof note!=='string'||!note.trim()||note.length>1000)throw Error('Invalid resolution');db.exec('BEGIN IMMEDIATE');try{const r=db.prepare('SELECT state FROM order_resolution WHERE orderId=?').get(id);if(!r||r.state==='resolved'||r.state===state)throw Error('Invalid transition');const now=new Date().toISOString();db.prepare('UPDATE order_resolution SET state=?,updatedAt=? WHERE orderId=?').run(state,now,id);db.prepare('INSERT INTO order_resolution_history VALUES(?,?,?,?,?,?)').run(randomUUID(),id,state,actor,note.trim(),now);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}},recordSignup(user){if(!user?.id||!user.createdAt)throw Error("Invalid signup");db.prepare("INSERT OR IGNORE INTO order_notifications VALUES(?,?,?,?,?)").run(user.id+":signup",user.id,"","signup",user.createdAt);},subscribePush(userId,s){db.prepare("INSERT INTO push_subscriptions VALUES(?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription WHERE userId=excluded.userId").run(s.endpoint,userId,JSON.stringify(s),new Date().toISOString());if(db.prepare('SELECT userId FROM push_subscriptions WHERE endpoint=?').get(s.endpoint)?.userId!==userId)throw Error('Subscription already bound');},removePush(userId,endpoint){db.prepare('DELETE FROM push_subscriptions WHERE userId=? AND endpoint=?').run(userId,endpoint)},pendingPush(owner){return db.prepare(`SELECT s.endpoint,s.userId,s.subscription,n.id,n.kind,n.orderId FROM push_subscriptions s JOIN order_notifications n ON ((s.userId=n.userId AND n.kind<>'signup') OR (s.userId=? AND n.kind NOT LIKE 'glamour-%')) AND n.createdAt>=s.createdAt LEFT JOIN push_delivery d ON d.endpoint=s.endpoint AND d.eventId=n.id WHERE coalesce(d.sent,0)=0 AND coalesce(d.nextAt,0)<=? ORDER BY n.createdAt LIMIT 20`).all(owner,Date.now())},pushSent(endpoint,id){db.prepare('INSERT OR REPLACE INTO push_delivery VALUES(?,?,1,0)').run(endpoint,id)},pushRetry(endpoint,id){db.prepare('INSERT OR REPLACE INTO push_delivery VALUES(?,?,0,?)').run(endpoint,id,Date.now()+300000)},notifications(userId,{owner=false}={}){if(!userId)throw Error('Authentication required');return owner?db.prepare('SELECT * FROM order_notifications WHERE kind NOT LIKE \'glamour-%\' OR userId=? ORDER BY createdAt DESC LIMIT 100').all(userId):db.prepare("SELECT id,orderId,kind,createdAt FROM order_notifications WHERE userId=? AND kind<>'signup' ORDER BY createdAt DESC LIMIT 100").all(userId)},delivered(){return db.prepare("SELECT id FROM orders WHERE deliveryPath IS NOT NULL").all().map(r=>get(r.id))},nextWork({customerEnabled=true,ownerEnabled=false,ownerId='',ownerMaxUSD=40}={}){const r=db.prepare("SELECT id FROM orders WHERE "+eligibleWork+" ORDER BY rowid LIMIT 1").get(Number(customerEnabled),Number(ownerEnabled),ownerId??'',ownerMaxUSD);return r?get(r.id):null},nextWorkBatch(limit,{customerEnabled=true,ownerEnabled=false,ownerId='',ownerMaxUSD=40}={}){if(!Number.isInteger(limit)||limit<1||limit>4)throw Error('Invalid worker limit');return db.prepare(
 "SELECT id FROM orders WHERE "+eligibleWork+" ORDER BY CASE WHEN jobId IS NOT NULL THEN 0 ELSE 1 END,rowid LIMIT ?").all(Number(customerEnabled),Number(ownerEnabled),ownerId??'',ownerMaxUSD,limit).map(r=>get(r.id))},finish(id,p){if(!p||!db.prepare("UPDATE orders SET deliveryPath=? WHERE id=? AND jobId IS NOT NULL AND reviewRequired=0").run(p,id).changes)throw Error("Delivery binding failed")},review(id,kind="review"){db.exec("BEGIN IMMEDIATE");try{db.prepare("UPDATE orders SET reviewRequired=1 WHERE id=?").run(id);if(kind==="failed"){db.prepare("UPDATE order_resolution SET kind=? WHERE orderId=?").run(kind,id);db.prepare("UPDATE order_notifications SET kind='failed' WHERE id=?").run(id+':needs-review');}db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}},list(userId){if(!userId)throw Error("Authentication required");return db.prepare("SELECT id FROM orders WHERE userId=? ORDER BY rowid DESC").all(userId).map(r=>get(r.id))},create(userId,plan,renderBudgetUSD,priceCents=PILOT_PRICE_CENTS,requestId=null,environment='sandbox'){
  if(!userId||!plan||!Number.isFinite(renderBudgetUSD)||renderBudgetUSD<=0||renderBudgetUSD>40||
     !Number.isSafeInteger(priceCents)||priceCents<1||!['sandbox','live'].includes(environment)||
     (requestId!==null&&(typeof requestId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId))))throw Error('Invalid order');
  db.exec('BEGIN IMMEDIATE');
  try{
   const prior=findRequest(userId,requestId);if(prior){db.exec('COMMIT');return prior;}
   const id=randomUUID();
   db.prepare('INSERT INTO orders(id,userId,plan,renderBudgetUSD,priceCents,createRequestId,createdAt) VALUES(?,?,?,?,?,?,?)')
    .run(id,userId,JSON.stringify(plan),renderBudgetUSD,priceCents,requestId,new Date().toISOString());
   if(environment==='live')reserveAutomaticLoyalty(db,userId,id);
   db.exec('COMMIT');
   return get(id);
  }catch(error){db.exec('ROLLBACK');throw error;}
 },bind(id,paypalId){if(!paypalId)throw Error('Missing provider order');if(!db.prepare('UPDATE orders SET paypalId=? WHERE id=? AND priceCents>0 AND (paypalId IS NULL OR paypalId=?)').run(paypalId,id,paypalId).changes)throw Error('Order binding conflict')},record(id,paypalId,payment){
  db.exec('BEGIN IMMEDIATE');
  try{
   const order=get(id);
   if(payment?.verified!==true||payment.status!=='COMPLETED'||payment.currency!=='USD'||
      !['sandbox','live'].includes(payment.environment)||order?.ownerAuthorization||!(order?.priceCents>0)||payment.amountCents!==order?.priceCents||!payment.captureId)throw Error('Invalid payment');
   if(order.payment){
    if(order.paypalId!==paypalId||order.captureId!==payment.captureId||order.payment.environment!==payment.environment)throw Error('Payment binding conflict');
    db.exec('COMMIT');return;
   }
   if(!db.prepare('UPDATE orders SET captureId=?,payment=? WHERE id=? AND paypalId=? AND payment IS NULL AND captureId IS NULL').run(payment.captureId,JSON.stringify(payment),id,paypalId).changes)throw Error('Payment binding conflict');
   if(payment.environment==='live')commitAutomaticLoyalty(db,order.userId,id,payment.captureId);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
 },claim(id,captureId){return !!db.prepare('UPDATE orders SET claimed=1 WHERE id=? AND captureId=? AND claimed=0 AND jobId IS NULL').run(id,captureId).changes},attach(id,jobId){if(!jobId||!db.prepare('UPDATE orders SET jobId=? WHERE id=? AND claimed=1 AND (jobId IS NULL OR jobId=?)').run(jobId,id,jobId).changes)throw Error('Job binding conflict')},close:()=>db.close()};
}
