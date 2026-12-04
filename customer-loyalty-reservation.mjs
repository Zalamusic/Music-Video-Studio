import {qualifyingCaptureIds,discountedPriceCents} from './customer-loyalty-policy.mjs';
// Internal database operation only; not exposed to sandbox checkout.
export function installLoyaltyReservations(db){
 db.exec(`CREATE TABLE IF NOT EXISTS loyalty_reservations(userId TEXT PRIMARY KEY, orderId TEXT NOT NULL UNIQUE, priceCents INTEGER NOT NULL, createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
 db.exec(`CREATE TABLE IF NOT EXISTS loyalty_redemptions(userId TEXT PRIMARY KEY, orderId TEXT NOT NULL UNIQUE, captureId TEXT NOT NULL UNIQUE, redeemedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
 return function reserve(userId,orderId){
  if(!userId||!orderId)throw Error('Missing reward owner or order');
  db.exec('BEGIN IMMEDIATE');
  try{
   if(db.prepare('SELECT 1 FROM loyalty_redemptions WHERE userId=?').get(userId))throw Error('Reward already redeemed');
   const existing=db.prepare('SELECT * FROM loyalty_reservations WHERE userId=?').get(userId);
   if(existing){if(existing.orderId!==orderId)throw Error('Reward already reserved');db.exec('COMMIT');return existing;}
   const order=db.prepare('SELECT * FROM orders WHERE id=? AND userId=?').get(orderId,userId);
   if(!order||order.paypalId||order.payment||order.captureId||order.claimed||order.jobId||order.deliveryPath||order.reviewRequired)throw Error('Order unavailable for reward');
   const history=db.prepare('SELECT * FROM orders WHERE userId=? AND id<>?').all(userId,orderId).map(o=>({...o,payment:o.payment?JSON.parse(o.payment):null}));
   if(qualifyingCaptureIds(history,userId).length<6)throw Error('Reward not earned');
   const priceCents=discountedPriceCents(order.priceCents);
   db.prepare('INSERT INTO loyalty_reservations(userId,orderId,priceCents) VALUES(?,?,?)').run(userId,orderId,priceCents);
   // Do not change checkout price until live checkout is implemented and verified.
   const result=db.prepare('SELECT * FROM loyalty_reservations WHERE userId=?').get(userId);
   db.exec('COMMIT');return result;
  }catch(e){db.exec('ROLLBACK');throw e;}
 };
}

// Release only before a provider checkout is bound. Bound orders require
// provider reconciliation; elapsed time alone is not proof of nonpayment.
export function releaseUnboundLoyaltyReservation(db,userId,orderId){
 if(!userId||!orderId)throw Error('Missing reward owner or order');
 db.exec('BEGIN IMMEDIATE');
 try{
  const result=db.prepare(`DELETE FROM loyalty_reservations WHERE userId=? AND orderId=? AND NOT EXISTS (SELECT 1 FROM loyalty_redemptions WHERE loyalty_redemptions.userId=loyalty_reservations.userId) AND EXISTS (SELECT 1 FROM orders WHERE id=? AND userId=? AND paypalId IS NULL AND payment IS NULL AND captureId IS NULL AND claimed=0 AND jobId IS NULL AND deliveryPath IS NULL AND reviewRequired=0)`).run(userId,orderId,orderId,userId);
  db.exec('COMMIT');return result.changes===1;
 }catch(e){db.exec('ROLLBACK');throw e;}
}

// Read-only reconciliation until live checkout is explicitly enabled.
export function inspectLoyaltyPayment(db,userId,orderId){
 const r=db.prepare('SELECT * FROM loyalty_reservations WHERE userId=? AND orderId=?').get(userId,orderId);
 if(!r)return {status:'NO_RESERVATION'};
 const o=db.prepare('SELECT * FROM orders WHERE id=? AND userId=?').get(orderId,userId);
 if(!o)return {status:'REVIEW_REQUIRED'};
 if(!o.paypalId)return {status:'UNBOUND'};
 if(!o.payment)return {status:'PENDING_RECONCILIATION'};
 let p;try{p=JSON.parse(o.payment)}catch{return {status:'REVIEW_REQUIRED'}}
 if(o.reviewRequired||!p||p.environment!=='live'||p.verified!==true||p.status!=='COMPLETED'||p.currency!=='USD'||!o.captureId||p.captureId!==o.captureId||o.priceCents!==r.priceCents||p.amountCents!==r.priceCents)return {status:'REVIEW_REQUIRED'};
 return {status:'VERIFIED_DISCOUNTED_PAYMENT',captureId:o.captureId};
}

// Internal only: caller must use the authoritative verified payment database.
export function redeemVerifiedLoyaltyPayment(db,userId,orderId){
 db.exec(`CREATE TABLE IF NOT EXISTS loyalty_redemptions(userId TEXT PRIMARY KEY, orderId TEXT NOT NULL UNIQUE, captureId TEXT NOT NULL UNIQUE, redeemedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
 db.exec('BEGIN IMMEDIATE');
 try{
  const prior=db.prepare('SELECT * FROM loyalty_redemptions WHERE userId=?').get(userId);
  if(prior){if(prior.orderId!==orderId)throw Error('Reward already redeemed');db.exec('COMMIT');return prior;}
  const result=inspectLoyaltyPayment(db,userId,orderId);
  if(result.status!=='VERIFIED_DISCOUNTED_PAYMENT')throw Error('Verified discounted payment required');
  db.prepare('INSERT INTO loyalty_redemptions(userId,orderId,captureId) VALUES(?,?,?)').run(userId,orderId,result.captureId);
  const row=db.prepare('SELECT * FROM loyalty_redemptions WHERE userId=?').get(userId);
  db.exec('COMMIT');return row;
 }catch(e){db.exec('ROLLBACK');throw e;}
}

// Production helpers. Reservation and price are written in the same transaction
// as new order creation; redemption and verified payment commit together.
export function initializeAutomaticLoyalty(db){
 db.exec(`CREATE TABLE IF NOT EXISTS loyalty_reservations(userId TEXT PRIMARY KEY,orderId TEXT NOT NULL UNIQUE,priceCents INTEGER NOT NULL,createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS loyalty_redemptions(userId TEXT PRIMARY KEY,orderId TEXT NOT NULL UNIQUE,captureId TEXT NOT NULL UNIQUE,redeemedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS orders_loyalty_user_idx ON orders(userId)`);
}
function qualifyingHistory(db,userId){
 return qualifyingCaptureIds(db.prepare('SELECT * FROM orders WHERE userId=? AND payment IS NOT NULL AND deliveryPath IS NOT NULL AND reviewRequired=0').all(userId)
  .map(o=>({...o,payment:JSON.parse(o.payment)})),userId);
}
export function reserveAutomaticLoyalty(db,userId,orderId){
 if(db.prepare('SELECT 1 FROM loyalty_redemptions WHERE userId=?').get(userId)||db.prepare('SELECT 1 FROM loyalty_reservations WHERE userId=?').get(userId)||qualifyingHistory(db,userId).length<6)return null;
 const order=db.prepare('SELECT priceCents FROM orders WHERE id=? AND userId=? AND paypalId IS NULL AND captureId IS NULL AND payment IS NULL').get(orderId,userId);
 if(!order)throw Error('Unavailable reward order');
 const priceCents=discountedPriceCents(order.priceCents);
 db.prepare('INSERT INTO loyalty_reservations(userId,orderId,priceCents) VALUES(?,?,?)').run(userId,orderId,priceCents);
 db.prepare('UPDATE orders SET priceCents=? WHERE id=?').run(priceCents,orderId);
 return priceCents;
}
export function commitAutomaticLoyalty(db,userId,orderId,captureId){
 const reservation=db.prepare('SELECT 1 FROM loyalty_reservations WHERE userId=? AND orderId=?').get(userId,orderId);
 if(!reservation)return;
 const prior=db.prepare('SELECT orderId,captureId FROM loyalty_redemptions WHERE userId=?').get(userId);
 if(prior){if(prior.orderId===orderId&&prior.captureId===captureId)return;throw Error('Reward redemption conflict');}
 const verified=inspectLoyaltyPayment(db,userId,orderId);
 if(verified.status!=='VERIFIED_DISCOUNTED_PAYMENT'||verified.captureId!==captureId)throw Error('Verified discounted payment required');
 db.prepare('INSERT INTO loyalty_redemptions(userId,orderId,captureId) VALUES(?,?,?) ON CONFLICT(userId) DO NOTHING').run(userId,orderId,captureId);
 const redeemed=db.prepare('SELECT orderId,captureId FROM loyalty_redemptions WHERE userId=?').get(userId);
 if(redeemed?.orderId!==orderId||redeemed.captureId!==captureId)throw Error('Reward redemption conflict');
}
export function getAutomaticLoyalty(db,userId,{legacyCaptureIds=[],liveEnabled=false}={}){
 const qualifyingVideos=new Set([...qualifyingHistory(db,userId),...legacyCaptureIds]).size;
 const redeemed=db.prepare('SELECT orderId FROM loyalty_redemptions WHERE userId=?').get(userId);
 const reserved=db.prepare('SELECT orderId,priceCents FROM loyalty_reservations WHERE userId=?').get(userId);
 const platinumUnlocked=qualifyingVideos>=6||!!redeemed;
 const rewardStatus=redeemed?'redeemed':reserved?'reserved':platinumUnlocked?(liveEnabled?'available':'eligibility-reached'):'in-progress';
 return {program:'Platinum Hitmaker',qualifyingVideos,requiredVideos:6,progress:Math.min(6,qualifyingVideos),platinumUnlocked,rewardStatus,discountActive:liveEnabled&&(rewardStatus==='available'||rewardStatus==='reserved'),discountPercent:20,reservedOrderId:redeemed?null:reserved?.orderId??null,reservedPriceCents:redeemed?null:reserved?.priceCents??null};
}
