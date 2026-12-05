// Local qualification guard. No transport, credentials, or vendor hard-cap
// implementation is supplied: an externally verified provider control is required.
import {DatabaseSync} from 'node:sqlite';
import {closeSync,lstatSync,openSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {fingerprint,stageId,sha256} from './canonical.mjs';

const cap=100;
const billable=['startup','inference','idle','storage','shutdown','replacement','retry'];
const terminal=new Set(['completed','failed','cancelled','not-submitted']);
const integer=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const claimFail=()=>{throw Error('Qualification authority or provider-enforced USD 1.00 hard cap not verified');};
const bindings=['accountId','endpointId','runId','imageDigest','sampleDigest','expiresAt','executionSeconds','idleSeconds'];
function scopeOf(x,now) {
 if(!x||![x.accountId,x.endpointId,x.runId].every(stageId)||![x.imageDigest,x.sampleDigest].every(sha256)||
  !integer(x.executionSeconds,1,300)||!integer(x.idleSeconds,1,5)||!integer(x.expiresAt,now+1000,now+900000))claimFail();
 return Object.freeze(Object.fromEntries(bindings.map(k=>[k,x[k]])));
}
function same(a,b){return a&&b&&bindings.every(k=>a[k]===b[k]);}
export function openRunpodL4Supervisor({root,trust,adapter,clock=Date.now}={}) {
 if(typeof clock!=='function'||!path.isAbsolute(root||'')||realpathSync(root)!==root||
  !lstatSync(root).isDirectory()||(lstatSync(root).mode&0o077))throw Error('Canonical private run ledger required');
 const file=path.join(root,'runpod-l4-qualification.sqlite3');
 try{closeSync(openSync(file,'wx',0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const fs=lstatSync(file);
 if(!fs.isFile()||fs.nlink!==1||realpathSync(file)!==file||(fs.mode&0o077))throw Error('Unsafe run ledger');
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500;
 CREATE TABLE IF NOT EXISTS runpod_l4_once (id TEXT PRIMARY KEY, endpoint TEXT NOT NULL UNIQUE, digest TEXT NOT NULL,
 scope TEXT NOT NULL,state TEXT NOT NULL, receipt TEXT, cost INTEGER);
 CREATE TABLE IF NOT EXISTS runpod_l4_final_bill_v1(id TEXT PRIMARY KEY,total_micros INTEGER NOT NULL,
 statement_digest TEXT NOT NULL,checked_at INTEGER NOT NULL);`);
 const get=db.prepare('SELECT * FROM runpod_l4_once WHERE id=?');
 const set=db.prepare('UPDATE runpod_l4_once SET state=?, receipt=?,cost=? WHERE id=?');
 const getBill=db.prepare('SELECT total_micros,statement_digest,checked_at FROM runpod_l4_final_bill_v1 WHERE id=?');
 const snapshot=r=>{
  const bill=getBill.get(r.id);
  return {status:r.state,receiptBound:stageId(r.receipt),settledCostCents:r.cost??null,
   ...(bill?{finalBilledMicros:bill.total_micros,billingStatementDigest:bill.statement_digest}: {})};
 };
 const localStatus=runId=>{const r=stageId(runId)?get.get(runId):null;return r?snapshot(r):{status:'not-started'};};
 const watchdog=async(fn,ms=4000)=>{
  const ac=new AbortController();let timer;
  try{return await Promise.race([Promise.resolve().then(()=>fn(ac.signal)),
   new Promise((_,reject)=>{timer=setTimeout(()=>{ac.abort();reject(Error('Provider operation unconfirmed'));},ms);})]);}
  finally{clearTimeout(timer);}
 };
 async function start(scope,approval){
  const x=scopeOf(scope,clock()),key=fingerprint(x);
  const old=get.get(x.runId);if(old){if(old.digest!==key)claimFail();return snapshot(old);}
  if(typeof trust?.verifyLaunch!=='function'||typeof adapter?.submitOnce!=='function')claimFail();
  // trust is an installed authority, not any client/CLI/env flag or submitted assertion.
  const proof=await watchdog(signal=>trust.verifyLaunch({scope:x,approval,signal}));
  if(!same(proof?.scope,x)||proof.authorized!==true||proof.priceControl!=='provider-enforced-total-hard-stop'||
   proof.currency!=='USD'||!integer(proof.maximumTotalCents,1,cap)||!stageId(proof.controlId)||
   !Array.isArray(proof.covers)||billable.some(k=>!proof.covers.includes(k))||
   proof.noAutoTopUp!==true||proof.exclusiveOwnedEndpoint!==true||proof.gpu!=='NVIDIA L4'||
   proof.minWorkers!==0||proof.maxWorkers!==1||proof.retryLimit!==0||proof.executionSeconds!==x.executionSeconds||
   proof.idleSeconds!==x.idleSeconds||!integer(proof.validUntil,x.expiresAt,Number.MAX_SAFE_INTEGER)||clock()>=x.expiresAt)claimFail();
  const armed=db.prepare("INSERT OR IGNORE INTO runpod_l4_once VALUES(?,?,?,?,'uncertain',NULL,NULL)")
   .run(x.runId,x.endpointId,key,JSON.stringify(x));
  if(!armed.changes){const existing=get.get(x.runId);if(!existing||existing.digest!==key)claimFail();return snapshot(existing);}
  try{
   const q=await watchdog(signal=>adapter.submitOnce({scope:x,controlId:proof.controlId,operationKey:key,signal}));
   if(q?.accepted!==true||q.operationKey!==key||q.endpointId!==x.endpointId||!stageId(q.receipt))return localStatus(x.runId);
   db.prepare("UPDATE runpod_l4_once SET state='submitted', receipt=? WHERE id=? AND state='uncertain'").run(q.receipt,x.runId);
  } catch{/* A timeout can hide an accepted job. Never automatically repeat. */}
  return localStatus(x.runId);
 }
 async function owned(runId,approval,action){
  const r=stageId(runId)?get.get(runId):null;
  if(!r||typeof trust?.verifyManagement!=='function')claimFail();
  const scope=Object.freeze(JSON.parse(r.scope));
  const p=await watchdog(signal=>trust.verifyManagement({approval,action,scope,operationKey:r.digest,signal}));
  if(!same(p?.scope,scope)||p?.qualified!==true||p?.action!==action||p.exclusiveOwnedEndpoint!==true||
   !integer(p.expiresAt,clock()+1,clock()+900000))claimFail();
  return {r,scope,p};
 }
 async function reconcile(runId,approval){
  const {r,scope}=await owned(runId,approval,'read');
  if(typeof adapter?.readNonBillable!=='function')claimFail();
  const q=await watchdog(signal=>adapter.readNonBillable({scope,operationKey:r.digest,receipt:r.receipt,signal}));
  if(r.state==='cleanup-uncertain'){
   if(q?.endpointId===scope.endpointId&&q.operationKey===r.digest&&q.state==='decommissioned'&&q.authoritativeEndpointAbsent===true)
    db.prepare("UPDATE runpod_l4_once SET state='cleaned' WHERE id=? AND state='cleanup-uncertain'").run(runId);
   return localStatus(runId);
  }
  if(q?.endpointId!==scope.endpointId||q.operationKey!==r.digest||
   (r.receipt&&q.receipt!==r.receipt)||(!stageId(q.receipt)&&q.state!=='not-submitted')||
   !['submitted',...terminal].includes(q.state))return localStatus(runId);
  if(q.state==='not-submitted'&&(r.receipt||q.authoritativeNoSubmission!==true))return localStatus(runId);
  if(q.billedCents!==null&&!integer(q.billedCents,0,cap))throw Error('Provider billing proof missing or cap breach');
  if(r.state==='cleaned'||(terminal.has(r.state)&&r.state!==q.state))return localStatus(runId);
  const accepted=q.receipt??null;
  db.prepare('UPDATE runpod_l4_once SET state=?,receipt=?,cost=? WHERE id=? AND state=? AND receipt IS ?')
   .run(q.state,accepted,q.billedCents,runId,r.state,r.receipt);
  return localStatus(runId);
 }
 async function cleanupOrphan(runId,approval){
  const {r,scope,p}=await owned(runId,approval,'cleanup-owned-orphan');
  if(typeof adapter?.decommissionOwnedEndpoint!=='function'||p.confirmedNoOtherWork!==true||
   p.costNonIncreasing!==true||p.operationKey!==r.digest||(!terminal.has(r.state)&&clock()<scope.expiresAt))claimFail();
  if(r.state==='cleaned'||r.state==='cleanup-uncertain')return localStatus(runId);
  if(!db.prepare("UPDATE runpod_l4_once SET state='cleanup-uncertain' WHERE id=? AND state=?").run(runId,r.state).changes)
   return localStatus(runId);
  try{
   const q=await watchdog(signal=>adapter.decommissionOwnedEndpoint({scope,operationKey:r.digest,signal}));
   if(q?.decommissioned===true&&q.endpointId===scope.endpointId&&q.operationKey===r.digest)set.run('cleaned',r.receipt,r.cost,runId);
  }catch{/* Never repeat a decommission action with an unknown result. */}
  return localStatus(runId);
 }
 async function settleBilling(runId,approval){
  const {r,scope}=await owned(runId,approval,'read-final-invoice');
  if(getBill.get(runId))return localStatus(runId); // immutable run accounting receipt.
  if(typeof adapter?.readFinalInvoiceNonBillable!=='function')claimFail();
  const q=await watchdog(signal=>adapter.readFinalInvoiceNonBillable({
   scope,operationKey:r.digest,receipt:r.receipt,signal}));
  const microsPerUSD=1_000_000;
  if(q?.endpointId!==scope.endpointId||q.operationKey!==r.digest||q.providerFinal!==true||
   q.allKnownChargesIncluded!==true||q.currency!=='USD'||!sha256(q.statementDigest)||
   !integer(q.totalMicros,0,Number.MAX_SAFE_INTEGER)||(r.receipt&&q.receipt!==r.receipt))
   return {...localStatus(runId),billingStatus:'not-final-or-not-bound'};
  if(q.totalMicros>microsPerUSD)throw Error('Provider final billing exceeds approved USD 1.00 hard cap');
  db.prepare('INSERT OR IGNORE INTO runpod_l4_final_bill_v1 VALUES(?,?,?,?)').run(runId,q.totalMicros,q.statementDigest,clock());
  return localStatus(runId);
 }
 // Bound to the original durable one-shot lease. A host may safely call this
 // on restart/timer: only pre-authorized exact cleanup may mutate the endpoint,
 // and an unknown cleanup is never replayed. It cannot start anything.
 async function recoverOne(runId,{readApproval,cleanupApproval,invoiceApproval}={}){
  const before=stageId(runId)?get.get(runId):null;
  if(!before)return {status:'not-started'};
  if(readApproval!==undefined&&!['cleaned','not-submitted'].includes(before.state))await reconcile(runId,readApproval);
  const current=get.get(runId),scope=JSON.parse(current.scope);
  if(cleanupApproval!==undefined&&current.state!=='cleaned'&&current.state!=='cleanup-uncertain'&&
     (terminal.has(current.state)||clock()>=scope.expiresAt))await cleanupOrphan(runId,cleanupApproval);
  if(invoiceApproval!==undefined)return settleBilling(runId,invoiceApproval);
  return localStatus(runId);
 }
 return Object.freeze({localStatus,start,reconcile,cleanupOrphan,settleBilling,recoverOne,close:()=>db.close()});
}
