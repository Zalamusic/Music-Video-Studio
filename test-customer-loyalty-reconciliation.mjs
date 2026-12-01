import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {installLoyaltyReservations,inspectLoyaltyPayment as inspect} from './customer-loyalty-reservation.mjs';
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE orders(id TEXT,userId TEXT,paypalId TEXT,payment TEXT,captureId TEXT,priceCents INTEGER,reviewRequired INTEGER DEFAULT 0)');
installLoyaltyReservations(db);
db.exec("INSERT INTO loyalty_reservations(userId,orderId,priceCents) VALUES('a','o',5599); INSERT INTO orders(id,userId,priceCents) VALUES('o','a',5599)");
const status=()=>inspect(db,'a','o').status;
assert.equal(inspect(db,'b','o').status,'NO_RESERVATION');
assert.equal(status(),'UNBOUND');
db.exec("UPDATE orders SET paypalId='p'");assert.equal(status(),'PENDING_RECONCILIATION');
const p={environment:'live',verified:true,status:'COMPLETED',currency:'USD',captureId:'c',amountCents:5599};
const set=p=>db.prepare("UPDATE orders SET payment=?,captureId='c'").run(JSON.stringify(p));
for(const change of [{environment:'sandbox'},{verified:false},{status:'PENDING'},{currency:'EUR'},{captureId:'other'},{amountCents:6999}]){set({...p,...change});assert.equal(status(),'REVIEW_REQUIRED');}
set(p);assert.equal(status(),'VERIFIED_DISCOUNTED_PAYMENT');
db.exec('UPDATE orders SET priceCents=6999');assert.equal(status(),'REVIEW_REQUIRED');
db.exec('UPDATE orders SET priceCents=5599,reviewRequired=1');assert.equal(status(),'REVIEW_REQUIRED');
db.close();console.log('12 reconciliation assertions passed');
