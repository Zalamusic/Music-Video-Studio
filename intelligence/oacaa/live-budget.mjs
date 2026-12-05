import {DatabaseSync} from 'node:sqlite';
import {closeSync,lstatSync,openSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {fingerprint,isObject,sha256,stageId} from './canonical.mjs';

const keys=['gemini','anthropic','openai'];
const item=x=>Number.isSafeInteger(x)&&x>0;
const uniq=(a,fn,cap=16)=>Array.isArray(a)&&a.length<=cap&&new Set(a).size===a.length&&a.every(fn);
const scopeOK=s=>isObject(s)&&Object.keys(s).length===2&&stageId(s.tenantId)&&stageId(s.projectId);
const fail=x=>{throw Error(x);};
export const providerKeys=Object.freeze(keys);

export function openLiveBudget(root,{clock=Date.now}={}){
 if(!path.isAbsolute(root)||realpathSync(root)!==root||!lstatSync(root).isDirectory()||(lstatSync(root).mode&0o077)!==0)fail('Private reasoning directory required');
 const file=path.join(root,'oacaa-reasoning-v1.sqlite3');
 try{closeSync(openSync(file,'wx',0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const f=lstatSync(file);
 if(!f.isFile()||f.nlink!==1||(f.mode&0o077)!==0||realpathSync(file)!==file)fail('Unsafe reasoning ledger');
 const db=new DatabaseSync(file);
 // Schema is additive, private and independent of the live orders database.
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS reasoning_approval (
    t TEXT NOT NULL,p TEXT NOT NULL,r TEXT NOT NULL,h TEXT NOT NULL,v TEXT NOT NULL,x INTEGER NOT NULL,PRIMARY KEY(t,p,r));
  CREATE TABLE IF NOT EXISTS reasoning_attempt (
    t TEXT NOT NULL,p TEXT NOT NULL,r TEXT NOT NULL,k TEXT NOT NULL,vendor TEXT NOT NULL,hold INTEGER NOT NULL,
    state TEXT NOT NULL, charged INTEGER,created INTEGER NOT NULL, PRIMARY KEY(t,p,r,k));
  CREATE INDEX IF NOT EXISTS reasoning_lookups ON reasoning_attempt(t,p,r);`);
 const tx=func=>{db.exec('BEGIN IMMEDIATE');try{const v=func();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}};
 const read=(s,id)=>db.prepare('SELECT * FROM reasoning_approval WHERE t=? AND p=? AND r=?').get(s.tenantId,s.projectId,id);
 const approve=(s,input)=>{
  const {id,digest,configDigest,limitMicros,maxCalls,providers,allowText=false,imageIds=[],allowResearch=false,expiresAt,operator}=input??{};
  if(!scopeOK(s)||!stageId(id)||!stageId(operator)||!sha256(digest)||!sha256(configDigest)||!item(limitMicros)||limitMicros>5_000_000||
    !item(maxCalls)||maxCalls>24||!uniq(providers,v=>keys.includes(v),3)||!providers.length||
    !uniq(imageIds,stageId,2)||typeof allowText!=='boolean'||typeof allowResearch!=='boolean'||
    !item(expiresAt)||expiresAt<=clock()||expiresAt>clock()+86_400_000)fail('Invalid or unbounded reasoning approval');
  const value={id,configDigest,limitMicros,maxCalls,providers,imageIds,allowText,allowResearch,operator};
  return tx(()=>{
   const old=read(s,id), encoded=JSON.stringify(value);
   if(old&&(old.h!==digest||old.v!==encoded||old.x!==expiresAt))fail('Approval is immutable');
   if(!old)db.prepare('INSERT INTO reasoning_approval VALUES(?,?,?,?,?,?)').run(s.tenantId,s.projectId,id,digest,encoded,expiresAt);
   return {...value,expiresAt,approvedDigest:digest};
  });
 };
 const use=(s,id,digest,configDigest)=>{
  if(!scopeOK(s)||!stageId(id)||!sha256(digest)||!sha256(configDigest))fail('Invalid reasoning scope');
  const a=read(s,id);
  if(!a||a.h!==digest||clock()>=a.x)fail('Reasoning approval missing, expired or wrong digest');
  const value=JSON.parse(a.v);
  if(value.configDigest!==configDigest)fail('Reasoning provider or prices changed after approval');
  return value;
 };
 const reserve=(s,id,digest,configDigest,{callId,provider,micros})=>{
  if(!stageId(callId)||!keys.includes(provider)||!item(micros))fail('Invalid reasoning reservation');
  return tx(()=>{
   const a=use(s,id,digest,configDigest);
   if(!a.providers.includes(provider))fail('Provider not in approved disclosure scope');
   const args=[s.tenantId,s.projectId,id];
   const k=fingerprint([callId,provider]).slice(0,48);
   if(db.prepare('SELECT k FROM reasoning_attempt WHERE t=? AND p=? AND r=? AND k=?').get(...args,k))
    return {allowed:false,code:'duplicate-or-uncertain'};
   const stat=db.prepare('SELECT count(*) AS n,COALESCE(SUM(MAX(hold,COALESCE(charged,0))),0) AS committed FROM reasoning_attempt WHERE t=? AND p=? AND r=?').get(...args);
   if(stat.n>=a.maxCalls||stat.committed+micros>a.limitMicros)return {allowed:false,code:'approval-budget-exhausted'};
   // Pre-send hold is non-replayable, even if the process dies before writing a receipt.
   db.prepare('INSERT INTO reasoning_attempt VALUES(?,?,?,?,?,?,?,?,?)').run(...args,k,provider,micros,'held',null,clock());
   return {allowed:true,k};
  });
 };
 function finish(s,id,k,{state,costMicros}){
  if(!scopeOK(s)||!stageId(id)||!/^[a-f0-9]{48}$/.test(k)||!['observed','uncertain'].includes(state)||
     (state==='observed'&&(!Number.isSafeInteger(costMicros)||costMicros<0||costMicros>100_000_000)))fail('Invalid reasoning receipt');
  const result=db.prepare("UPDATE reasoning_attempt SET state=?, charged=? WHERE t=? AND p=? AND r=? AND k=? AND state='held'")
   .run(state,state==='observed'?costMicros:null,s.tenantId,s.projectId,id,k);
  if(!result.changes)fail('Reasoning receipt cannot be changed');
 }
 function summary(s,id){
  if(!scopeOK(s)||!stageId(id))fail('Invalid reasoning summary');
  return db.prepare('SELECT vendor AS provider,state,hold AS reservedMicros,charged AS observedCostMicros FROM reasoning_attempt WHERE t=? AND p=? AND r=? ORDER BY rowid')
   .all(s.tenantId,s.projectId,id);
 }
 return Object.freeze({approve,use,reserve,finish,summary,close:()=>db.close()});
}
