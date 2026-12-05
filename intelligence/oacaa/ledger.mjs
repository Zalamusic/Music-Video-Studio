import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { openSync, closeSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, normalize } from 'node:path';

const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x);
const sha = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const money = x => Number.isSafeInteger(x) && x >= 0 && x <= 1_000_000_000;
const stamp = x => Number.isSafeInteger(x) && x >= 0;
const hash = x => createHash('sha256').update(x).digest('hex');
const valid = (ok, code) => { if (!ok) throw Object.assign(Error(code), { code }); };
const duplicate = 'OACAA_IMMUTABLE_CONFLICT';
const missing = 'OACAA_SCOPE_NOT_FOUND';
const expired = 'OACAA_APPROVAL_EXPIRED';
const moneyDenied = 'OACAA_BUDGET_DENIED';
const unauthorized = 'OACAA_NOT_ARMED';
const bad = 'OACAA_INVALID_INPUT';
const checkpointStates = new Set(['prepared','review-required','blocked','mock-only','ready']);
export function mockOperationKey({tenantId,projectId,revisionId,shotId}={}) {
 valid([tenantId,projectId,revisionId,shotId].every(id),bad);
 return hash(JSON.stringify(['oacaa-mock-v1',tenantId,projectId,revisionId,shotId]));
}

/** The sole execution authority granted here is for a local simulated return.
 * No provider credentials, URL, client, command, raw media or dispatch callback.
 * Owner-only staging code must authenticate and scope tenant/operator before calling.
 */
export function openLedger(file, { clock = Date.now } = {}) {
 valid(typeof file === 'string' && isAbsolute(file) && normalize(file) === file &&
  realpathSync(dirname(file)) === dirname(file) && typeof clock === 'function', bad);
 valid((lstatSync(dirname(file)).mode & 0o077) === 0, 'OACAA_PRIVATE_DIRECTORY_REQUIRED');
 try { closeSync(openSync(file, 'wx', 0o600)); } catch (e) { if(e.code !== 'EEXIST') throw e; }
 const stat = lstatSync(file);
 valid(stat.isFile() && (stat.mode & 0o077) === 0 && realpathSync(file) === file, 'OACAA_PRIVATE_FILE_REQUIRED');
 const db = new DatabaseSync(file);
 const run = (s,...p) => db.prepare(s).run(...p);
 const get = (s,...p) => db.prepare(s).get(...p);
 const all = (s,...p) => db.prepare(s).all(...p);
 const tx = f => {
  db.exec('BEGIN IMMEDIATE');
  try { const r=f(); db.exec('COMMIT'); return r; }
  catch(e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
 };
 const now = () => { const t=clock(); valid(stamp(t),bad);return t; };
 try {
 db.exec(`
 PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS oacaa_project (
  tenant TEXT NOT NULL, project TEXT NOT NULL, currency TEXT NOT NULL, ceiling INTEGER NOT NULL CHECK(ceiling>=0),
  PRIMARY KEY(tenant,project)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_revision (
  tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, digest TEXT NOT NULL, ceiling INTEGER NOT NULL CHECK(ceiling>=0),
  PRIMARY KEY(tenant,project,revision), FOREIGN KEY(tenant,project) REFERENCES oacaa_project(tenant,project)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_approval (
  tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, approval TEXT NOT NULL, digest TEXT NOT NULL, actor TEXT NOT NULL,
  ceiling INTEGER NOT NULL CHECK(ceiling>=0), expires INTEGER NOT NULL, PRIMARY KEY(tenant,approval),
  FOREIGN KEY(tenant,project,revision) REFERENCES oacaa_revision(tenant,project,revision)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_attempt (
  tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, approval TEXT NOT NULL, shot TEXT NOT NULL, op TEXT NOT NULL,
  hold INTEGER NOT NULL CHECK(hold>=0), tokenHash TEXT NOT NULL, lease INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('reserved','armed','uncertain','settled','expired')),
  receipt TEXT, settled INTEGER CHECK(settled>=0), PRIMARY KEY(tenant,op), UNIQUE(tenant,receipt),
  UNIQUE(tenant,project,revision,shot), FOREIGN KEY(tenant,approval) REFERENCES oacaa_approval(tenant,approval),
  FOREIGN KEY(tenant,project,revision) REFERENCES oacaa_revision(tenant,project,revision)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_checkpoint (
  tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, shot TEXT NOT NULL, stage TEXT NOT NULL,
  digest TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY(tenant,project,revision,shot,stage),
  FOREIGN KEY(tenant,project,revision) REFERENCES oacaa_revision(tenant,project,revision)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_asset (
  tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, asset TEXT NOT NULL, digest TEXT NOT NULL,
  PRIMARY KEY(tenant,project,revision,asset),
  FOREIGN KEY(tenant,project,revision) REFERENCES oacaa_revision(tenant,project,revision)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_reuse (
  tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, asset TEXT NOT NULL, sourceProject TEXT NOT NULL, sourceRevision TEXT NOT NULL,
  PRIMARY KEY(tenant,project,revision,asset),
  FOREIGN KEY(tenant,project,revision,asset) REFERENCES oacaa_asset(tenant,project,revision,asset),
  FOREIGN KEY(tenant,sourceProject,sourceRevision,asset) REFERENCES oacaa_asset(tenant,project,revision,asset)
 ) STRICT;
 CREATE TABLE IF NOT EXISTS oacaa_log (
  seq INTEGER PRIMARY KEY, tenant TEXT NOT NULL, project TEXT NOT NULL, at INTEGER NOT NULL, event TEXT NOT NULL, data TEXT NOT NULL
 ) STRICT;
 CREATE INDEX IF NOT EXISTS oacaa_project_log ON oacaa_log(tenant,project,seq);
 CREATE INDEX IF NOT EXISTS oacaa_project_attempt ON oacaa_attempt(tenant,project,state);
 CREATE INDEX IF NOT EXISTS oacaa_approval_attempt ON oacaa_attempt(tenant,approval,state);
 `);
 } catch(e) { db.close();throw e; }
 const log = (tenant,project,event,data,t) => run('INSERT INTO oacaa_log(tenant,project,at,event,data) VALUES(?,?,?,?,?)',tenant,project,t,event,JSON.stringify(data));
 const revision = (t,p,r) => {
  valid([t,p,r].every(id),bad);
  const row=get('SELECT * FROM oacaa_revision WHERE tenant=? AND project=? AND revision=?',t,p,r);
  valid(row,missing);return row;
 };
 const latestRevision = (t,p,r) => valid(
  get('SELECT revision FROM oacaa_revision WHERE tenant=? AND project=? ORDER BY rowid DESC LIMIT 1',t,p)?.revision===r,
  'OACAA_STALE_REVISION');
 const project = (t,p) => get('SELECT * FROM oacaa_project WHERE tenant=? AND project=?',t,p);
 const attempt = (t,op) => {valid(id(t)&&id(op),bad);const a=get('SELECT * FROM oacaa_attempt WHERE tenant=? AND op=?',t,op);valid(a,missing);return a;};
 const approval = (t,k) => get('SELECT * FROM oacaa_approval WHERE tenant=? AND approval=?',t,k);
 const capability = (a,token) => valid(sha(token)&&a.tokenHash===hash(token),'OACAA_INVALID_FENCE');
 const expireReservations = (tenant,projectId,t) => {
  for(const {op} of all("SELECT op FROM oacaa_attempt WHERE tenant=? AND project=? AND state='reserved' AND lease<=?",tenant,projectId,t)) {
   run("UPDATE oacaa_attempt SET state='expired' WHERE tenant=? AND op=?",tenant,op);log(tenant,projectId,'mock-reservation-expired',{operationKey:op},t);
  }
 };
 const exposure = (filter,t,key) => get(`SELECT coalesce(sum(CASE state WHEN 'settled' THEN settled WHEN 'expired' THEN 0 ELSE hold END),0) AS total
   FROM oacaa_attempt WHERE tenant=? AND ${filter}=?`,t,key).total;
 return Object.freeze({
  recordRevision({tenantId:t,projectId:p,revisionId:r,digest,ceilingMinor:c,projectCeilingMinor=undefined,currency='USD'}={}) {
   valid([t,p,r].every(id)&&sha(digest)&&money(c)&&(projectCeilingMinor===undefined||money(projectCeilingMinor))&&currency==='USD',bad);
   return tx(()=>{
    const time=now();
    let parent=project(t,p);
    if(!parent){
     const ceiling=projectCeilingMinor??c;
     valid(c<=ceiling,moneyDenied);
     run('INSERT INTO oacaa_project VALUES(?,?,?,?)',t,p,currency,ceiling);parent=project(t,p);
     log(t,p,'project-recorded',{ceilingMinor:ceiling,currency},time);
    }
    valid(currency===parent.currency&&(projectCeilingMinor===undefined||parent.ceiling===projectCeilingMinor),duplicate);
    valid(c<=parent.ceiling,moneyDenied);
    const prior=get('SELECT digest,ceiling FROM oacaa_revision WHERE tenant=? AND project=? AND revision=?',t,p,r);
    if(prior){valid(prior.digest===digest&&prior.ceiling===c,duplicate);return {created:false,revisionId:r,digest};}
    run('INSERT INTO oacaa_revision VALUES(?,?,?,?,?)',t,p,r,digest,c);log(t,p,'revision-recorded',{revisionId:r,digest,ceilingMinor:c},time);
    return {created:true,revisionId:r,digest};
   });
  },
  approveMock({tenantId:t,projectId:p,revisionId:r,digest,approvalId:k,actorId,expiresAt,ceilingMinor:c}={}) {
   valid([k,actorId].every(id)&&sha(digest)&&stamp(expiresAt)&&money(c),bad);
   return tx(()=>{
    const time=now(), v=revision(t,p,r);
    latestRevision(t,p,r);valid(digest===v.digest,duplicate);valid(c<=v.ceiling,moneyDenied);valid(expiresAt>time,expired);
    const prior=approval(t,k);
    if(prior){valid(prior.project===p&&prior.revision===r&&prior.digest===digest&&prior.actor===actorId&&prior.expires===expiresAt&&prior.ceiling===c,duplicate);
     return {created:false,approvalId:k,mockOnly:true};}
    run('INSERT INTO oacaa_approval VALUES(?,?,?,?,?,?,?,?)',t,p,r,k,digest,actorId,c,expiresAt);
    log(t,p,'mock-approved',{revisionId:r,approvalId:k,digest,actorId,expiresAt,ceilingMinor:c},time);
    return {created:true,approvalId:k,mockOnly:true};
   });
  },
  checkpoint({tenantId:t,projectId:p,revisionId:r,shotId:s,stage,digest,status}={}) {
   valid([s,stage].every(id)&&sha(digest)&&checkpointStates.has(status),bad);
   return tx(()=>{
    revision(t,p,r);
    const old=get('SELECT digest,status FROM oacaa_checkpoint WHERE tenant=? AND project=? AND revision=? AND shot=? AND stage=?',t,p,r,s,stage);
    if(old){valid(old.digest===digest&&old.status===status,duplicate);return {created:false};}
    const time=now();
    run('INSERT INTO oacaa_checkpoint VALUES(?,?,?,?,?,?,?,?)',t,p,r,s,stage,digest,status,time);
    log(t,p,'shot-checkpoint-recorded',{revisionId:r,shotId:s,stage,digest,status},time);
    return {created:true};
   });
  },
  reserveMock({tenantId:t,projectId:p,revisionId:r,approvalId:k,shotId:s,operationKey,amountMinor:c,leaseMs=30_000}={}) {
   const op=mockOperationKey({tenantId:t,projectId:p,revisionId:r,shotId:s});
   valid([k,s].every(id)&&(operationKey===undefined||operationKey===op)&&money(c)&&Number.isSafeInteger(leaseMs)&&leaseMs>0&&leaseMs<=3_600_000,bad);
   return tx(()=>{
    const time=now(), v=revision(t,p,r), a=approval(t,k);
    valid(a&&a.project===p&&a.revision===r&&a.digest===v.digest,missing);latestRevision(t,p,r);
    expireReservations(t,p,time);
    const prior=get('SELECT * FROM oacaa_attempt WHERE tenant=? AND op=?',t,op);
    if(prior){valid(prior.project===p&&prior.revision===r&&prior.approval===k&&prior.shot===s&&prior.hold===c,duplicate);
     return {created:false,operationKey:op,state:prior.state,mockOnly:true};}
    valid(time<a.expires,expired);
    valid(!get('SELECT op FROM oacaa_attempt WHERE tenant=? AND project=? AND revision=? AND shot=?',t,p,r,s),duplicate);
    const projectUsed=exposure('project',t,p), approvalUsed=exposure('approval',t,k);
    const revisionUsed=get(`SELECT coalesce(sum(CASE state WHEN 'settled' THEN settled WHEN 'expired' THEN 0 ELSE hold END),0) total
       FROM oacaa_attempt WHERE tenant=? AND project=? AND revision=?`,t,p,r).total;
    valid(projectUsed+c<=project(t,p).ceiling&&approvalUsed+c<=a.ceiling&&revisionUsed+c<=v.ceiling,moneyDenied);
    const token=randomBytes(32).toString('hex'),expiresAt=Math.min(time+leaseMs,a.expires);
    run("INSERT INTO oacaa_attempt VALUES(?,?,?,?,?,?,?,?,?,'reserved',NULL,NULL)",t,p,r,k,s,op,c,hash(token),expiresAt);
    log(t,p,'mock-reserved',{operationKey:op,approvalId:k,revisionId:r,shotId:s,amountMinor:c,expiresAt},time);
    return {created:true,operationKey:op,state:'reserved',token,expiresAt,mockOnly:true};
   });
  },
  armMock({tenantId:t,operationKey:op,token}={}) {
   return tx(()=>{
    const time=now(), a=attempt(t,op);
    capability(a,token);
    valid(a.state==='reserved',unauthorized);latestRevision(t,a.project,a.revision);
    valid(time<a.lease&&time<approval(t,a.approval).expires,expired);
    run("UPDATE oacaa_attempt SET state='armed' WHERE tenant=? AND op=?",t,op);
    log(t,a.project,'mock-armed',{operationKey:op},time);
    return {armed:true,mockOnly:true,operationKey:op};
   });
  },
  markUncertain({tenantId:t,operationKey:op,token,reason='simulated-ambiguous'}={}) {
   valid(['simulated-ambiguous','simulated-timeout','simulated-restart'].includes(reason),bad);
   return tx(()=>{
    const a=attempt(t,op);capability(a,token);
    if(a.state==='uncertain')return {state:'uncertain',changed:false};
    valid(a.state==='armed',unauthorized);
    run("UPDATE oacaa_attempt SET state='uncertain' WHERE tenant=? AND op=?",t,op);
    log(t,a.project,'mock-held-uncertain',{operationKey:op,reason},now());
    return {state:'uncertain',changed:true};
   });
  },
  /** Management intervention on simulated results only. The upstream operator must authenticate reviewedBy. */
  reconcileMock({tenantId:t,operationKey:op,token,reviewedBy,receiptId,settledMinor:c}={}) {
   valid(id(receiptId)&&money(c)&&(reviewedBy===undefined||id(reviewedBy)),bad);
   return tx(()=>{
    const a=attempt(t,op);
    if(reviewedBy===undefined)capability(a,token);
    if(a.state==='settled'){valid(a.receipt===receiptId&&a.settled===c,duplicate);return {state:'settled',changed:false};}
    valid(['armed','uncertain'].includes(a.state),unauthorized);
    valid(a.state!=='uncertain'||reviewedBy!==undefined,'OACAA_EXPLICIT_REVIEW_REQUIRED');
    valid(c<=a.hold,moneyDenied);
    valid(!get('SELECT op FROM oacaa_attempt WHERE tenant=? AND receipt=?',t,receiptId),duplicate);
    run("UPDATE oacaa_attempt SET state='settled',receipt=?,settled=? WHERE tenant=? AND op=?",receiptId,c,t,op);
    log(t,a.project,'mock-reconciled',{operationKey:op,receiptId,settledMinor:c,...(reviewedBy===undefined?{}:{reviewedBy})},now());
    return {state:'settled',changed:true};
   });
  },
  recordAsset({tenantId:t,projectId:p,revisionId:r,assetId:a,assetDigest:d}={}) {
   valid(id(a)&&sha(d),bad);
   return tx(()=>{
    revision(t,p,r);
    const prior=get('SELECT digest FROM oacaa_asset WHERE tenant=? AND project=? AND revision=? AND asset=?',t,p,r,a);
    if(prior){valid(prior.digest===d,duplicate);return {created:false};}
    run('INSERT INTO oacaa_asset VALUES(?,?,?,?,?)',t,p,r,a,d);log(t,p,'asset-recorded',{revisionId:r,assetId:a},now());
    return {created:true};
   });
  },
  recordReuse({tenantId:t,projectId:p,revisionId:r,assetId:a,assetDigest:d,sourceProjectId:sp,sourceRevisionId:sr}={}) {
   valid([a,sp,sr].every(id)&&sha(d)&&!(sp===p&&sr===r),bad);
   return tx(()=>{
    revision(t,p,r);
    const source=get('SELECT digest FROM oacaa_asset WHERE tenant=? AND project=? AND revision=? AND asset=?',t,sp,sr,a);
    valid(source&&source.digest===d,missing);
    const target=get('SELECT digest FROM oacaa_asset WHERE tenant=? AND project=? AND revision=? AND asset=?',t,p,r,a);
    if(target)valid(target.digest===d,duplicate);
    else run('INSERT INTO oacaa_asset VALUES(?,?,?,?,?)',t,p,r,a,d);
    const prior=get('SELECT sourceProject,sourceRevision FROM oacaa_reuse WHERE tenant=? AND project=? AND revision=? AND asset=?',t,p,r,a);
    if(prior){valid(prior.sourceProject===sp&&prior.sourceRevision===sr,duplicate);return {created:false};}
    run('INSERT INTO oacaa_reuse VALUES(?,?,?,?,?,?)',t,p,r,a,sp,sr);
    log(t,p,'asset-reuse-recorded',{revisionId:r,assetId:a,sourceProjectId:sp,sourceRevisionId:sr},now());
    return {created:true};
   });
  },
  audit({tenantId:t,projectId:p,after=0,limit=200}={}) {
   valid([t,p].every(id)&&stamp(after)&&Number.isSafeInteger(limit)&&limit>0&&limit<=1000,bad);
   return all('SELECT seq,at,event,data FROM oacaa_log WHERE tenant=? AND project=? AND seq>? ORDER BY seq LIMIT ?',t,p,after,limit)
    .map(row=>({...row,data:JSON.parse(row.data)}));
  },
  getProject({tenantId:t,projectId:p}={}) {
   valid([t,p].every(id),bad);
   return tx(()=>{
    const parent=project(t,p);valid(parent,missing);
    const time=now();expireReservations(t,p,time);
    const operations=all(`SELECT op AS operationKey, revision AS revisionId,shot AS shotId, approval AS approvalId,
     hold AS amountMinor,state,lease AS expiresAt,receipt AS receiptId,settled AS settledMinor
     FROM oacaa_attempt WHERE tenant=? AND project=? ORDER BY rowid`,t,p)
     .map(row=>({...row,effectiveState:row.state==='armed'&&row.expiresAt<=time?'held-for-reconciliation':row.state}));
    const revisions=all('SELECT revision AS revisionId,digest,ceiling AS ceilingMinor FROM oacaa_revision WHERE tenant=? AND project=? ORDER BY rowid',t,p);
    const checkpoints=all('SELECT revision AS revisionId,shot AS shotId,stage,digest,status,at FROM oacaa_checkpoint WHERE tenant=? AND project=? ORDER BY rowid',t,p);
    return {ceilingMinor:parent.ceiling,currency:parent.currency,exposedMinor:exposure('project',t,p),revisions,checkpoints,operations,mockOnly:true};
   });
  },
  /** Explicit offline restart reconciliation. Never reissue/arm any operation. */
  recover({tenantId:t,projectId:p,actorId}={}) {
   valid([t,p,actorId].every(id),bad);
   return tx(()=>{
    valid(project(t,p),missing);
    const time=now();expireReservations(t,p,time);
    const expiredArmed=all("SELECT op FROM oacaa_attempt WHERE tenant=? AND project=? AND state='armed' AND lease<=? ORDER BY rowid",t,p,time);
    for(const {op} of expiredArmed){
     run("UPDATE oacaa_attempt SET state='uncertain' WHERE tenant=? AND op=?",t,op);
     log(t,p,'mock-held-uncertain',{operationKey:op,reason:'simulated-restart',actorId},time);
    }
    return {heldForReconciliation:expiredArmed.map(a=>a.op),mockOnly:true};
   });
  },
  close(){db.close();}
 });
}

