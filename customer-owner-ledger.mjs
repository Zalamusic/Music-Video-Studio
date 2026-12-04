import {randomUUID} from 'node:crypto';
export const ownerRequestId=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
export const micros=x=>Math.round(x*1e6);
const absoluteLimitMicros=40_000_000;
export function initializeOwnerProduction(db,readOrder){
 db.exec(`CREATE TABLE IF NOT EXISTS owner_production_quotes (
  id TEXT PRIMARY KEY, userId TEXT NOT NULL, plan TEXT NOT NULL,
  renderBudgetMicros INTEGER NOT NULL CHECK(renderBudgetMicros>0),
  createdAt TEXT NOT NULL, expiresAt TEXT NOT NULL, orderId TEXT UNIQUE
 );
 CREATE TABLE IF NOT EXISTS owner_production_authorizations (
  orderId TEXT PRIMARY KEY, userId TEXT NOT NULL, quoteId TEXT UNIQUE NOT NULL,
  renderBudgetMicros INTEGER NOT NULL, approvedAt TEXT NOT NULL, approvalVersion TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS owner_production_quotes_expiry ON owner_production_quotes(expiresAt);
 CREATE INDEX IF NOT EXISTS owner_production_authorization_user ON owner_production_authorizations(userId);`);
 const find=db.prepare('SELECT * FROM owner_production_quotes WHERE id=? AND userId=?');
 const findAuthorization=db.prepare('SELECT orderId,userId,quoteId,renderBudgetMicros,approvedAt,approvalVersion FROM owner_production_authorizations WHERE orderId=?');
 function readQuote(userId,id){const row=find.get(id,userId);return row?{...row,plan:JSON.parse(row.plan)}:null;}
 return {
  authorization(id){return findAuthorization.get(id)??null;},
  readQuote,
  quote(userId,plan,budgetMicros,now=Date.now()){
   if(!ownerRequestId(userId)||!plan?.title||!Number.isSafeInteger(budgetMicros)||budgetMicros<1||budgetMicros>absoluteLimitMicros)throw Error('Invalid owner quote.');
   const id=randomUUID(),expiresAt=new Date(now+15*60_000).toISOString(),createdAt=new Date(now).toISOString();
   db.prepare('DELETE FROM owner_production_quotes WHERE orderId IS NULL AND expiresAt<=?').run(createdAt);
   if(db.prepare('SELECT count(*) AS n FROM owner_production_quotes WHERE userId=? AND orderId IS NULL').get(userId).n>=15)
    throw Object.assign(Error('Too many open quotes. Wait for an existing quote to expire before creating another.'),{expose:true});
   db.prepare('INSERT INTO owner_production_quotes VALUES(?,?,?,?,?,?,NULL)').run(id,userId,JSON.stringify(plan),budgetMicros,createdAt,expiresAt);
   return readQuote(userId,id);
  },
  approve(userId,quoteId,budgetMicros,operatorCapMicros,now=Date.now()){
   db.exec('BEGIN IMMEDIATE');
   try{
    const q=readQuote(userId,quoteId);
    if(!q||q.renderBudgetMicros!==budgetMicros||!Number.isSafeInteger(operatorCapMicros)||budgetMicros>operatorCapMicros||budgetMicros>absoluteLimitMicros)
     throw Object.assign(Error('Approval does not match the active production quote.'),{expose:true});
    if(q.orderId){db.exec('COMMIT');return readOrder(q.orderId);}
    if(Date.parse(q.expiresAt)<=now)throw Object.assign(Error('This quote expired. Request a new quote before approving.'),{expose:true});
    const pending=db.prepare(`SELECT a.orderId FROM owner_production_authorizations a JOIN orders o ON o.id=a.orderId
      WHERE a.userId=? AND o.deliveryPath IS NULL AND o.reviewRequired=0 LIMIT 1`).get(userId);
    if(pending)throw Object.assign(Error('An owner test is already running. Wait for it to finish before approving another.'),{expose:true});
    const id=randomUUID(),approvedAt=new Date(now).toISOString();
    // This is a private non-sale; PayPal identifiers and payment remain NULL and
    // price zero makes accidental use of the customer PayPal adapter fail closed.
    db.prepare('INSERT INTO orders(id,userId,plan,renderBudgetUSD,priceCents,createdAt) VALUES(?,?,?,?,0,?)')
     .run(id,userId,JSON.stringify(q.plan),budgetMicros/1e6,approvedAt);
    db.prepare('INSERT INTO owner_production_authorizations VALUES(?,?,?,?,?,?)')
     .run(id,userId,quoteId,budgetMicros,approvedAt,'real-production-cost-v1');
    db.prepare('UPDATE owner_production_quotes SET orderId=? WHERE id=? AND orderId IS NULL').run(id,quoteId);
    db.exec('COMMIT');
    return readOrder(id);
   }catch(error){try{db.exec('ROLLBACK');}catch{}throw error;}
  },
  claim(orderId,actorId){
   return !!db.prepare(`UPDATE orders SET claimed=1 WHERE id=? AND userId=? AND payment IS NULL AND paypalId IS NULL AND
    captureId IS NULL AND claimed=0 AND reviewRequired=0 AND jobId IS NULL AND
    EXISTS (SELECT 1 FROM owner_production_authorizations WHERE orderId=orders.id AND userId=orders.userId)`).run(orderId,actorId).changes;
  }
 };
}
