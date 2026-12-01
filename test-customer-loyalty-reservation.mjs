import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openOrders} from './customer-orders-store.mjs';
import {installLoyaltyReservations,releaseUnboundLoyaltyReservation} from './customer-loyalty-reservation.mjs';
const dir=mkdtempSync(join(tmpdir(),'loyalty-'));const path=join(dir,'orders.db');
let store,db;
try{
 store=openOrders(path);db=new DatabaseSync(path);const reserve=installLoyaltyReservations(db);
 const a=store.create('a',{},10),b=store.create('a',{},10),other=store.create('b',{},10);
 assert.throws(()=>reserve('a',a.id),/not earned/);
 for(let i=0;i<6;i++){const o=store.create('a',{},10);store.bind(o.id,'p'+i);store.record(o.id,'p'+i,{verified:true,status:'COMPLETED',currency:'USD',amountCents:o.priceCents,captureId:'c'+i,environment:'sandbox'});store.claim(o.id,'c'+i);store.attach(o.id,'j'+i);store.finish(o.id,'file'+i);}
 assert.throws(()=>reserve('a',a.id),/not earned/);
 // Synthetic live records for policy testing only.
 db.exec(`UPDATE orders SET payment=json_set(payment,'$.environment','live') WHERE payment IS NOT NULL`);
 assert.throws(()=>reserve('a',other.id),/unavailable/);
 assert.equal(reserve('a',a.id).priceCents,5599);
 assert.equal(reserve('a',a.id).orderId,a.id);
 assert.throws(()=>reserve('a',b.id),/already reserved/);
 assert.equal(store.get(a.id).priceCents,6999);
 db.close();db=new DatabaseSync(path);assert.equal(installLoyaltyReservations(db)('a',a.id).priceCents,5599);
 assert.equal(releaseUnboundLoyaltyReservation(db,'b',a.id),false);
 assert.equal(releaseUnboundLoyaltyReservation(db,'a',b.id),false);
 assert.equal(releaseUnboundLoyaltyReservation(db,'a',a.id),true);
 assert.equal(releaseUnboundLoyaltyReservation(db,'a',a.id),false);
 assert.equal(installLoyaltyReservations(db)('a',b.id).orderId,b.id);
 store.bind(b.id,'pending-provider');
 assert.equal(releaseUnboundLoyaltyReservation(db,'a',b.id),false);
 assert.throws(()=>installLoyaltyReservations(db)('a',a.id),/already reserved/);
 console.log('15 reservation assertions passed');
}finally{db?.close();store?.close();rmSync(dir,{recursive:true,force:true});}
