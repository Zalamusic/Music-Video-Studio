import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {closeSync,constants,lstatSync,openSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {ocmeContext,recipes} from '../ocme.mjs';
import {isEducationCard} from '../ocme-v2/director.mjs';
import {isVisualMemoryCard} from '../visual-memory.mjs';
import {createProductionOutcomeMemory,productionOutcomeSchema} from './production-outcome-memory.mjs';

// Detached reviewed evidence only. This overlay never crawls sources, stores
// production payloads, edits existing OCME rows, or writes execution prompts.
const known=id=>typeof id==='string'&&(Object.hasOwn(recipes,id)||isEducationCard(id)||isVisualMemoryCard(id));
const hex=/^[0-9a-f]{64}$/;
const stable=/^[A-Za-z0-9._-]{4,80}$/;
const isDigest=x=>typeof x==='string'&&hex.test(x);
const genres=new Set(['any','rnb','soul','hiphop','rap','trap','pop','rock','jazz','dance','house','gospel','country','afrobeats','reggae','classical','latin','alternative']);
const evidenceKinds=Object.freeze({
 'public-reference':{rights:['authorized-to-review','licensed-to-review'],outcomes:['reference-only']},
 'offline-experiment':{rights:['synthetic-owned','licensed-to-review'],outcomes:['supports','fails','mixed','inconclusive']},
 'controlled-production-comparison':{rights:['owner-approved-detached','synthetic-owned'],outcomes:['supports','fails','mixed','inconclusive']},
 'retirement-decision':{rights:['owner-approved-detached'],outcomes:['retire']},
});
const possible=['research','experimental','validated','failed','deprecated'];
const scopeFields=['engine','modelRevision','format','genre','task'];
const scopeArgs=c=>[c.endpoint,c.revision,c.format,c.task,c.genre];
const sha=value=>createHash('sha256').update(value).digest('hex');
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
const fields=(value,keys)=>obj(value)&&Object.keys(value).length===keys.length&&keys.every(k=>own(value,k));
const empty=(state='disabled')=>({mode:state,validatedIds:[],proposedIds:[],suppressedIds:[],contradictions:[],records:[]});
function scope(value,modelRevisions){
 if(!fields(value,scopeFields)||typeof value.engine!=='string'||!genres.has(value.genre)||typeof value.modelRevision!=='string'||!stable.test(value.modelRevision)||value.modelRevision==='endpoint-label'
   ||!own(modelRevisions,value.engine)||modelRevisions[value.engine]!==value.modelRevision)throw Error('Exact configured model revision and known scope required');
 const c=ocmeContext(value);
 if(!c||c.revision!==value.modelRevision||(value.genre!=='any'&&c.genre!==value.genre))throw Error('Invalid evidence scope');
 return c;
}
function inspectFile(p,required){
 try{
  const st=lstatSync(p);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0)throw Error('OACAA evidence file must be private and not linked');
 }catch(e){if(required||e.code!=='ENOENT')throw e;}
}
function open(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||realpathSync(root)!==root)throw Error('Canonical OACAA evidence root required');
 const dir=lstatSync(root);
 if(!dir.isDirectory()||(dir.mode&0o077)!==0)throw Error('Private OACAA evidence directory required (0700)');
 const p=path.join(root,'oacaa-detached-evidence-v1.sqlite3');
 try{closeSync(openSync(p,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600));}
 catch(e){if(e.code!=='EEXIST')throw e;}
 inspectFile(p,true);
 for(const suffix of ['-wal','-shm','-journal'])inspectFile(p+suffix,false);
 const db=new DatabaseSync(p);
 try{
  db.exec('PRAGMA busy_timeout=500; PRAGMA journal_mode=WAL;');
  db.exec(
   'CREATE TABLE IF NOT EXISTS oacaa_evidence_v1 ('+
   'id TEXT PRIMARY KEY, technique TEXT NOT NULL, endpoint TEXT NOT NULL, revision TEXT NOT NULL, format TEXT NOT NULL, task TEXT NOT NULL, genre TEXT NOT NULL, kind TEXT NOT NULL, rights TEXT NOT NULL, outcome TEXT NOT NULL, summary_digest TEXT NOT NULL, comparison_digest TEXT NOT NULL, contributor TEXT NOT NULL, observed_at INTEGER NOT NULL, UNIQUE (technique,endpoint,revision,format,task,genre,summary_digest)); '+
   'CREATE TABLE IF NOT EXISTS oacaa_review_v1 (id TEXT PRIMARY KEY, technique TEXT NOT NULL, endpoint TEXT NOT NULL, revision TEXT NOT NULL, format TEXT NOT NULL, task TEXT NOT NULL, genre TEXT NOT NULL, status TEXT NOT NULL, reviewer TEXT NOT NULL, review_count INTEGER NOT NULL, reviewed_at INTEGER NOT NULL); '+
   'CREATE TABLE IF NOT EXISTS oacaa_review_link_v1 (review_id TEXT NOT NULL, evidence_id TEXT NOT NULL, PRIMARY KEY(review_id,evidence_id)); '+
   'CREATE INDEX IF NOT EXISTS oacaa_exact_review_v1 ON oacaa_review_v1(endpoint,revision,format,task,genre,technique);'
  );
  db.exec(productionOutcomeSchema);
  return db;
 }catch(e){db.close();throw e;}
}
function auth(callback,capability,operation){
 const actor=typeof callback==='function'?callback(capability,operation):null;
 if(typeof actor!=='string'||!stable.test(actor))throw Error('Authenticated OACAA evidence operator required');
 return sha('oacaa/private-authority/v1/'+actor);
}
function transaction(db,f){
 db.exec('BEGIN IMMEDIATE');
 try{const result=f();db.exec('COMMIT');return result;}
 catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}
}
function reviewEvidence(status,rows){
 if(status==='research')return rows.every(r=>r.kind==='public-reference');
 if(status==='experimental')return rows.every(r=>r.kind==='offline-experiment'||r.kind==='controlled-production-comparison');
 if(status==='deprecated')return rows.every(r=>r.kind==='retirement-decision');
 if(rows.length<3||rows.some(r=>r.kind!=='controlled-production-comparison'))return false;
 const outcome=status==='validated'?'supports':'fails';
 return rows.every(r=>r.outcome===outcome)&&new Set(rows.map(r=>r.comparison_digest)).size===rows.length;
}
const existingState=Object.freeze({proven:'validated',failed:'failed',deprecated:'deprecated',research:'research',promising:'experimental'});
export function createOacaaEvidence({root,mode='off',modelRevisions={},authorizeReview,inspectProductionReceipt,ocme,clock=Date.now}={}){
 if(!['off','shadow','apply'].includes(mode))throw Error('Invalid OACAA evidence mode');
 const revisions=Object.freeze({...modelRevisions});
 function operate(f){
  if(mode==='off')throw Error('OACAA evidence is disabled');
  const db=open(root);try{return f(db);}finally{db.close();}
 }
 const production=createProductionOutcomeMemory({
  root,operate,transaction,known,resolveScope:value=>scope(value,revisions),clock,
  requireAuthority:(capability,operation)=>auth(authorizeReview,capability,operation),
  inspectProductionReceipt,
 });
 // "summaryDigest" is the digest of a redacted, individually approved
 // evidence summary. "comparisonDigest" is a detached independent-run key
 // from the curator's audit process, not an order/tenant/receipt fingerprint.
 function record(input,capability){
  const actor=auth(authorizeReview,capability,'record');
  if(!fields(input,['scope','technique','kind','rights','outcome','summaryDigest','comparisonDigest'])||!known(input.technique)
    ||typeof input.kind!=='string'||!own(evidenceKinds,input.kind)||!evidenceKinds[input.kind].rights.includes(input.rights)
    ||!evidenceKinds[input.kind].outcomes.includes(input.outcome)
    ||!isDigest(input.summaryDigest)
    ||(input.kind==='controlled-production-comparison'?!isDigest(input.comparisonDigest):input.comparisonDigest!==null))
   throw Error('Invalid detached OACAA evidence, source category or rights');
  const c=scope(input.scope,revisions),args=scopeArgs(c);
  const id=sha(JSON.stringify(['oacaa-evidence-v1',input.technique,...args,input.summaryDigest]));
  return operate(db=>transaction(db,()=>{
   const prior=db.prepare('SELECT kind,rights,outcome,comparison_digest FROM oacaa_evidence_v1 WHERE id=?').get(id);
   if(prior){
    if(prior.kind!==input.kind||prior.rights!==input.rights||prior.outcome!==input.outcome||prior.comparison_digest!==(input.comparisonDigest??''))
     throw Error('Evidence digest already exists with different metadata');
    return id;
   }
   db.prepare('INSERT INTO oacaa_evidence_v1 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id,input.technique,...args,input.kind,input.rights,input.outcome,input.summaryDigest,input.comparisonDigest??'',actor,clock());
   return id;
  }));
 }
 function review(input,capability){
  const actor=auth(authorizeReview,capability,'review');
  if(!fields(input,['scope','technique','status','evidenceIds'])||!possible.includes(input.status)||!known(input.technique)
   ||!Array.isArray(input.evidenceIds)||!input.evidenceIds.length||input.evidenceIds.length>24
   ||!input.evidenceIds.every(isDigest)||new Set(input.evidenceIds).size!==input.evidenceIds.length)
   throw Error('Invalid explicit OACAA evidence review');
  const c=scope(input.scope,revisions),args=scopeArgs(c);
  return operate(db=>transaction(db,()=>{
   const lookup=db.prepare('SELECT * FROM oacaa_evidence_v1 WHERE id=? AND technique=? AND endpoint=? AND revision=? AND format=? AND task=? AND genre=?');
   const ids=[...input.evidenceIds].sort(),rows=ids.map(id=>lookup.get(id,input.technique,...args));
   if(rows.some(r=>!r))throw Error('Evidence is not present in this exact scope');
   if(rows.some(r=>r.contributor===actor))throw Error('Independent reviewer required');
   if(!reviewEvidence(input.status,rows))throw Error('Evidence does not meet the requested independent status threshold');
   const id=sha(JSON.stringify(['oacaa-review-v1',input.technique,...args,input.status,ids]));
   const insert=db.prepare('INSERT OR IGNORE INTO oacaa_review_v1 VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id,input.technique,...args,input.status,actor,rows.length,clock());
   if(insert.changes){
    const link=db.prepare('INSERT INTO oacaa_review_link_v1 VALUES (?,?)');
    for(const evidenceId of ids)link.run(id,evidenceId);
   }
   return id;
  }));
 }
 // Advisory only. Exposes no evidence hashes, origins, contributor, raw media,
 // approvals, prompts, rights terms or customer data downstream.
 function retrieve(value,{techniqueIds}={}){
  if(mode==='off')return empty();
  let c;
  try{c=scope(value,revisions);}catch{return empty(mode);}
  if(techniqueIds!==undefined&&(!Array.isArray(techniqueIds)||techniqueIds.length>128||techniqueIds.some(id=>!known(id))))throw Error('Invalid technique filter');
  const filter=techniqueIds===undefined?null:new Set(techniqueIds);
  const states=new Map();
  const add=(id,status,source)=>{
   if(!known(id)||!possible.includes(status)||(filter&&!filter.has(id)))return;
   if(!states.has(id))states.set(id,{statuses:new Set(),sources:new Set()});
   states.get(id).statuses.add(status);states.get(id).sources.add(source);
  };
  const out=empty(mode);
  let localReadable=true, productionStates=[];
  try {
   operate(db=>{
    const rows=db.prepare('SELECT DISTINCT technique,status FROM oacaa_review_v1 WHERE endpoint=? AND revision=? AND format=? AND task=? AND genre=? ORDER BY technique,status').all(...scopeArgs(c));
    for(const r of rows)add(r.technique,r.status,'oacaa-detached-reviewed');
    productionStates=production.summarise(db,c,techniqueIds).filter(row=>row.anonymityReady);
   });
  }catch{localReadable=false;}
  // A lost or unsafe overlay must not silently unsuppress conflicting advice.
  if(!localReadable)return {...out,unavailable:true};
  try{
   const historic=ocme?.directorReviewedTechniques?.(value);
   if(Array.isArray(historic))for(const r of historic.slice(0,128))if(r&&own(existingState,r.status))add(r.id,existingState[r.status],'ocme-exact-reviewed');
  }catch{}
  if(productionStates.length){
   out.productionOutcomes=productionStates;
   for(const row of productionStates){
    const previous=states.get(row.id)?.statuses;
    // Do not mutate or override historic technique states. A contrary new
    // observation is quarantined in productionOutcomes, not copied into the
    // prior verified technique nor automatically used as a new failure rule.
    if(row.state==='production-verified'&&!previous?.has('failed')&&!previous?.has('deprecated'))
     add(row.id,'validated','oacaa-production-outcome-verified');
   }
  }
  for(const [id,{statuses,sources}] of [...states].sort(([a],[b])=>a.localeCompare(b))){
   const contradiction=statuses.has('validated')&&(statuses.has('failed')||statuses.has('deprecated'));
   const state=contradiction?'contradicted':statuses.has('deprecated')?'deprecated':statuses.has('failed')?'failed':statuses.has('validated')?'validated':statuses.has('experimental')?'experimental':'research';
   if(contradiction)out.contradictions.push(id);
   if(['contradicted','deprecated','failed'].includes(state))out.suppressedIds.push(id);
   if(state==='validated'){out.proposedIds.push(id);if(mode==='apply')out.validatedIds.push(id);}
   out.records.push({id,state,sources:[...sources].sort()});
  }
  return out;
 }
 return Object.freeze({record,review,retrieve,recordProductionOutcome:production.recordProductionOutcome,
  verifyProductionOutcome:production.verifyProductionOutcome,productionOutcomeStatus:production.productionOutcomeStatus});
}
