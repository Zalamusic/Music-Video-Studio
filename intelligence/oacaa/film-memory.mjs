// Rights-gated Film School receipts. No source upload, raw image/text/audio, secret,
// reference title/artist/style string, or production media enters this database.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {closeSync,constants,lstatSync,openSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {visualMemoryCards} from '../visual-memory.mjs';
import {evaluateDetachedFilmStudy,FILM_AUTO_POLICY,FILM_AUTO_TECHNIQUE} from './film-auto-validation.mjs';

const REV='film-school-detachment-v1';
const autoClass=['discovered','observed','inferred','independently-validated','production-verified','rejected','superseded'];
const discoveryProviders=['youtube','wikimedia','crossref','publisher','public-catalog','internet-archive'];
const rollbackReasons=['rights-changed','conflicting-evidence','measurement-invalid','superseded','operator-rollback'];
const maxComparatorSources=128;
const rank=['research','experimental','validated','failed','deprecated'];
const rights=['owned-detached','licensed-detached','public-study-only'];
const curated=new Map(visualMemoryCards.filter(r=>r.id!=='visual-comparable-route').map(r=>[r.id,r.instruction]));
const genres=Object.freeze(['any','rnb','soul','hiphop','rap','trap','pop','rock','jazz','dance','house','gospel','country','afrobeats','reggae','classical','latin','alternative']);
export const filmTechniqueIds=Object.freeze([...curated.keys()]);
export const filmMemoryGenres=genres;
const genreAliases=Object.freeze({'r&b':'rnb','rhythm and blues':'rnb','hip hop':'hiphop','hip-hop':'hiphop','afro beats':'afrobeats'});
export function normalizeFilmGenre(value){
 if(typeof value!=='string'||value.length>60)return null;
 const key=value.trim().toLowerCase().replace(/\s+/g,' ');
 if(Object.hasOwn(genreAliases,key))return genreAliases[key];
 return genres.includes(key)?key:null;
}
const digest=x=>createHash('sha256').update(x).digest('hex'), fingerprint=x=>digest(JSON.stringify(x));
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const actorId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{4,80}$/.test(x);
const obj=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const fields=(x,k)=>obj(x)&&Object.keys(x).length===k.length&&k.every(key=>Object.hasOwn(x,key));
const validScope=x=>genres.includes(x.genre)&&curated.has(x.techniqueId);
const isLocalEvidence=x=>x.rights==='owned-detached'||x.rights==='licensed-detached';
const detaches=x=>x.basis==='independent-owner-comparison'&&isLocalEvidence(x);
const fileName='oacaa-film-detached-memory-v1.sqlite3';
const idOf=(...x)=>fingerprint([REV,...x]);
const result=(mode)=>({version:1,mode,classification:'detached-review-only',research:[],reviewed:[],advice:[],contradictions:[]});

const policy=Object.freeze({
 'authorized-reference':x=>x.outcome==='observation'&&
  (x.basis==='visual-sampling'||(x.basis==='audio-timing'&&x.techniqueId==='visual-rhythm-performance')),
 'detached-production-comparison':x=>x.genre!=='any'&&detaches(x)&&['supports','fails'].includes(x.outcome),
 'retirement-decision':x=>isLocalEvidence(x)&&x.basis==='operator-retirement'&&x.outcome==='retire',
});
function fileCheck(p,missing=false){
 try{
  const st=lstatSync(p);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0)throw Error('Detached film-memory file must be private and unlinked');
 }catch(e){if(!missing||e?.code!=='ENOENT')throw e;}
}
function open(root,readOnly=false){
 if(typeof root!=='string'||!path.isAbsolute(root)||realpathSync(root)!==root)throw Error('Canonical detached film-memory root required');
 const info=lstatSync(root);
 if(!info.isDirectory()||(info.mode&0o077)!==0)throw Error('Detached film-memory root must be private (0700)');
 const p=path.join(root,fileName);
 if(!readOnly)try{closeSync(openSync(p,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600));}
 catch(e){if(e?.code!=='EEXIST')throw e;}
 fileCheck(p);
 for(const child of ['-wal','-shm','-journal'])fileCheck(p+child,true);
 const db=new DatabaseSync(p,{readOnly});
 try{
  db.exec('PRAGMA busy_timeout=500;');
  if(!readOnly)db.exec(`
   PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS detached_film_findings_v1(
     id TEXT PRIMARY KEY, genre TEXT NOT NULL, technique TEXT NOT NULL, source TEXT NOT NULL, evidence_group TEXT NOT NULL,
     kind TEXT NOT NULL, rights TEXT NOT NULL, basis TEXT NOT NULL, outcome TEXT NOT NULL, curator TEXT NOT NULL, observed_at INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS detached_film_findings_by_scope_v1 ON detached_film_findings_v1(genre,technique);
   CREATE TABLE IF NOT EXISTS detached_film_reviews_v1(
     id TEXT PRIMARY KEY, genre TEXT NOT NULL, technique TEXT NOT NULL, status TEXT NOT NULL, apply_approved INTEGER NOT NULL,
     reviewer TEXT NOT NULL, evidence_count INTEGER NOT NULL, reviewed_at INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS detached_film_review_by_scope_v1 ON detached_film_reviews_v1(genre,technique);
   CREATE TABLE IF NOT EXISTS detached_film_review_links_v1(
     id TEXT NOT NULL, evidence TEXT NOT NULL, PRIMARY KEY(id,evidence));
   CREATE TABLE IF NOT EXISTS detached_film_discovery_v2 (
     id TEXT PRIMARY KEY, genre TEXT NOT NULL, technique TEXT NOT NULL, provider TEXT NOT NULL, found_at INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS film_discovery_scope_v2 ON detached_film_discovery_v2(genre,technique);
   CREATE TABLE IF NOT EXISTS detached_film_auto_evidence_v2 (
     id TEXT PRIMARY KEY, genre TEXT NOT NULL, technique TEXT NOT NULL, document TEXT NOT NULL,
     cohort TEXT NOT NULL, basis_profile TEXT NOT NULL, rights_proof TEXT NOT NULL, policy TEXT NOT NULL,
     disposition TEXT NOT NULL, confidence REAL NOT NULL, measurements TEXT NOT NULL, observed_at INTEGER NOT NULL,
     UNIQUE(genre,technique,document), UNIQUE(genre,technique,basis_profile));
   CREATE INDEX IF NOT EXISTS film_auto_evidence_scope_v2 ON detached_film_auto_evidence_v2(genre,technique);
   CREATE TABLE IF NOT EXISTS detached_film_auto_history_v2 (
     revision INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, genre TEXT NOT NULL, technique TEXT NOT NULL,
     class TEXT NOT NULL, policy TEXT NOT NULL, confidence REAL NOT NULL, evidence TEXT NOT NULL, reason TEXT NOT NULL,
     parent TEXT, reviewer TEXT NOT NULL, reviewed_at INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS film_auto_history_scope_v2 ON detached_film_auto_history_v2(genre,technique,revision);
  `);
  return db;
 }catch(e){db.close();throw e;}
}
function transaction(db,f){
 db.exec('BEGIN IMMEDIATE');
 try{const result=f();db.exec('COMMIT');return result;}
 catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}
}
function authorize(auth,operation,capability){
 const identity=typeof auth==='function'?auth(capability,operation):null;
 if(!actorId(identity))throw Error('Authenticated and explicitly authorized Film School curator required');
 return idOf('curator',identity);
}
function meetsEvidence(status,rows){
 if(new Set(rows.map(x=>x.source)).size!==rows.length)return false;
 if(status==='experimental')return rows.every(x=>isLocalEvidence(x)&&(x.kind==='authorized-reference'||x.kind==='detached-production-comparison'));
 if(status==='deprecated')return rows.every(x=>x.kind==='retirement-decision'&&isLocalEvidence(x));
 const opposite=status==='validated'?'supports':'fails';
 return rows.length>=3&&rows.every(x=>x.kind==='detached-production-comparison'&&detaches(x)&&x.outcome===opposite)&&
  new Set(rows.map(x=>x.evidence_group)).size===rows.length;
}

function hasV2(db){
 return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='detached_film_auto_history_v2'").get());
}
// Require a one-to-one matching of source cohorts and independently supplied
// rights evidence. Two separate totals can incorrectly count reused proofs.
function independentReplications(rows){
 const graph=new Map(), matched=new Map();
 for(const row of rows){
  if(!graph.has(row.cohort))graph.set(row.cohort,new Set());
  graph.get(row.cohort).add(row.rights_proof);
 }
 const extend=(cohort,visited)=>{
  for(const proof of graph.get(cohort)){
   if(visited.has(proof))continue;
   visited.add(proof);
   if(!matched.has(proof)||extend(matched.get(proof),visited)){matched.set(proof,cohort);return true;}
  }
  return false;
 };
 for(const cohort of graph.keys())if(extend(cohort,new Set())&&matched.size>=3)return true;
 return false;
}
const latestAuto=(db,genre,technique)=>db.prepare('SELECT * FROM detached_film_auto_history_v2 WHERE genre=? AND technique=? ORDER BY revision DESC LIMIT 1').get(genre,technique);
const scopedVeto=(db,genre,technique)=>Boolean(db.prepare(`SELECT 1 FROM detached_film_reviews_v1 WHERE technique=?
 AND (genre=? OR (genre='any' AND status='deprecated')) AND status IN ('failed','deprecated') LIMIT 1`).get(technique,genre));
function autoOutput(row){
 return row?{revisionId:row.id,previousRevisionId:row.parent,classification:row.class,policy:row.policy,
   confidence:row.confidence,evidenceCount:JSON.parse(row.evidence).length,reason:row.reason,reviewedAt:row.reviewed_at}:null;
}
function appendRevision(db,{genre,technique,classification,confidence,ids,reason,previous,reviewer,clock}){
 if(!autoClass.includes(classification))throw Error('Invalid Film School evidence classification');
 const id=idOf('autonomous-revision',genre,technique,FILM_AUTO_POLICY,classification,confidence,ids,reason,previous?.id??null);
 db.prepare(`INSERT INTO detached_film_auto_history_v2 (id,genre,technique,class,policy,confidence,evidence,reason,parent,reviewer,reviewed_at)
 VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id,genre,technique,classification,FILM_AUTO_POLICY,confidence,JSON.stringify(ids),reason,previous?.id??null,reviewer,clock());
 return autoOutput(latestAuto(db,genre,technique));
}

export function createFilmMemory({root,mode='off',authorizeReview,clock=Date.now}={}){
 if(!['off','shadow','apply'].includes(mode))throw Error('Unsupported detached film-memory mode');
 const op=(f,readOnly=false)=>{
  if(mode==='off')throw Error('Film School memory must be explicitly enabled');
  const db=open(root,readOnly);try{return f(db);}finally{db.close();}
 };
 function ingest(input,capability){
  const curator=authorize(authorizeReview,'record',capability);
  if(!fields(input,['genre','techniqueId','kind','sourceDigest','groupDigest','rights','basis','outcome'])||!validScope(input)||
     !hex(input.sourceDigest)||!hex(input.groupDigest)||!rights.includes(input.rights)||
     !Object.hasOwn(policy,input.kind)||!policy[input.kind](input))
   throw Error('Unsupported Film School evidence or rights');
  const id=idOf('observation',input.genre,input.techniqueId,input.kind,input.sourceDigest);
  // Re-key supplied digests for storage; original source/media digest not exposed.
  const source=idOf('source',input.sourceDigest), group=idOf('independent-group',input.groupDigest);
  return op(db=>transaction(db,()=>{
   const existing=db.prepare('SELECT evidence_group,rights,basis,outcome FROM detached_film_findings_v1 WHERE id=?').get(id);
   const classification=input.kind==='authorized-reference'?'research':'experimental';
   if(existing){
    if(existing.evidence_group!==group||existing.rights!==input.rights||existing.basis!==input.basis||existing.outcome!==input.outcome)
     throw Error('Evidence identity conflicts with the existing observation');
    return {id,classification};
   }
   db.prepare('INSERT INTO detached_film_findings_v1 VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id,input.genre,input.techniqueId,source,group,input.kind,input.rights,input.basis,input.outcome,curator,clock());
   return {id,classification};
  }));
 }
 function review(input,capability){
  const reviewer=authorize(authorizeReview,'review',capability);
  if(!fields(input,['genre','techniqueId','status','evidenceIds','applyApproved'])||!validScope(input)||
    !['experimental','validated','failed','deprecated'].includes(input.status)||typeof input.applyApproved!=='boolean'||
    (input.applyApproved&&(input.status!=='validated'||input.genre==='any'))||
    (input.genre==='any'&&['validated','failed'].includes(input.status))||
    !Array.isArray(input.evidenceIds)||input.evidenceIds.length<1||input.evidenceIds.length>12||
    !input.evidenceIds.every(hex)||new Set(input.evidenceIds).size!==input.evidenceIds.length)
   throw Error('Invalid explicit Film School review');
  const ids=[...input.evidenceIds].sort(), id=idOf('review',input.genre,input.techniqueId,input.status,input.applyApproved,ids);
  return op(db=>transaction(db,()=>{
   const find=db.prepare('SELECT * FROM detached_film_findings_v1 WHERE id=? AND genre=? AND technique=?');
   const rows=ids.map(k=>find.get(k,input.genre,input.techniqueId));
   if(rows.some(r=>!r||r.curator===reviewer)||!meetsEvidence(input.status,rows))
    throw Error('Independent reviewer, matching scope, and qualifying detached evidence required');
   const added=db.prepare('INSERT OR IGNORE INTO detached_film_reviews_v1 VALUES (?,?,?,?,?,?,?,?)')
    .run(id,input.genre,input.techniqueId,input.status,Number(input.applyApproved),reviewer,rows.length,clock());
   if(added.changes){
    const put=db.prepare('INSERT INTO detached_film_review_links_v1 VALUES (?,?)');
    for(const k of ids)put.run(id,k);
   }
   return {id,status:input.status,applicationRuleApproved:input.applyApproved};
  }));
 }
 function recordDiscovery(input,capability){
  authorize(authorizeReview,'discover',capability);
  if(!fields(input,['genre','techniqueId','sourceDigest','provider'])||!validScope(input)||
   !hex(input.sourceDigest)||!discoveryProviders.includes(input.provider))
   throw Error('Discovery only accepts detached typed source provenance');
  const id=idOf('discovered',input.genre,input.techniqueId,input.provider,input.sourceDigest);
  return op(db=>transaction(db,()=>{
   const count=db.prepare('SELECT COUNT(*) AS total FROM detached_film_discovery_v2 WHERE genre=? AND technique=?').get(input.genre,input.techniqueId).total;
   if(count<512)db.prepare('INSERT OR IGNORE INTO detached_film_discovery_v2 VALUES (?,?,?,?,?)')
    .run(id,input.genre,input.techniqueId,input.provider,clock());
   return {id,classification:'discovered',stored:count<512};
  }));
 }
 function assess({report,independentSourceDigest}={},capability){
  const reviewer=authorize(authorizeReview,'auto-evidence',capability);
  if(!hex(independentSourceDigest)||!hex(report?.studyDigest)||!hex(report?.source?.sha256)||
   !hex(report?.source?.rightsDigest)||independentSourceDigest===report.source.sha256||
   !['owned','youtube','vevo','publisher','licensed-archive'].includes(report.source.type)||
   !['owned-original','licensed-source-delivery','platform-authorized-export'].includes(report.source.materialBasis)||
   (report.source.materialBasis==='owned-original'&&report.source.type!=='owned'))
   throw Error('Detached and independently scoped study rights are required');
  const genre=normalizeFilmGenre(report.genre), technique=FILM_AUTO_TECHNIQUE;
  if(!genre||genre==='any')return {classification:'observed',reason:'exact-genre-required'};
  const metrics=evaluateDetachedFilmStudy(report);
  if(metrics.disposition==='insufficient')return {classification:'observed',reason:'insufficient-replicated-timing'};
  const document=idOf('autonomous-document',report.source.sha256), cohort=idOf('autonomous-cohort',independentSourceDigest);
  const rightsProof=idOf('autonomous-rights',report.source.rightsDigest);
  // Timing-equivalent repackaging is not an independent result. This coarse
  // fingerprint supplements exact bytes and rights-reviewed source cohort.
  const profile=idOf('autonomous-timing-profile',Math.round(report.source.durationMs/250),
   report.measurements.boundaries.filter(x=>x?.used===true).map(x=>Math.round(x.atMs/100)),
   report.measurements.audio.rhythm.beatMs.map(x=>Math.round(x/100)));
  const id=idOf('autonomous-measurement',genre,technique,FILM_AUTO_POLICY,document);
  return op(db=>transaction(db,()=>{
   const previous=latestAuto(db,genre,technique);
   const total=db.prepare('SELECT COUNT(*) AS total FROM detached_film_auto_evidence_v2 WHERE genre=? AND technique=?').get(genre,technique).total;
   if(total>=maxComparatorSources)return {...(autoOutput(previous)??{}),newEvidence:false,reason:'source-limit-held'};
   const added=db.prepare('INSERT OR IGNORE INTO detached_film_auto_evidence_v2 VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id,genre,technique,document,cohort,profile,rightsProof,FILM_AUTO_POLICY,metrics.disposition,metrics.confidence,JSON.stringify(metrics),clock());
   if(!added.changes)return {...(autoOutput(previous)??{}),newEvidence:false,reason:'source-already-measured'};
   const rows=db.prepare('SELECT * FROM detached_film_auto_evidence_v2 WHERE genre=? AND technique=? AND policy=? ORDER BY id').all(genre,technique,FILM_AUTO_POLICY);
   const positives=rows.filter(x=>x.disposition==='supports');
   const ids=rows.map(x=>x.id), veto=scopedVeto(db,genre,technique);
   const contrary=rows.some(x=>x.disposition==='contradicts');
   // An operator tombstone stays in effect even if more positive evidence is
   // found; reinstatement later requires a new reviewed policy, not a retry.
   const archived=Boolean(db.prepare(`SELECT 1 FROM detached_film_auto_history_v2
    WHERE genre=? AND technique=? AND class='superseded' LIMIT 1`).get(genre,technique));
   const qualified=!veto&&!contrary&&!archived&&independentReplications(positives);
   const classification=archived?'superseded':veto||contrary?'rejected':qualified?'independently-validated':positives.length?'inferred':'observed';
   const reason=archived?'rollback-held':veto?'existing-negative-production-review':contrary?'conflicting-independent-measurements':qualified?'replicated-measurement-with-controls':'insufficient-distinct-corroboration';
   const confidence=qualified?Math.min(...positives.map(x=>x.confidence)):0;
   return {...appendRevision(db,{genre,technique,classification,confidence,ids,reason,previous,reviewer,clock}),newEvidence:true};
  }));
 }
 function rollback(input,capability){
  const reviewer=authorize(authorizeReview,'rollback',capability);
  if(!fields(input,['genre','techniqueId','revisionId','reason'])||!validScope(input)||
    input.techniqueId!==FILM_AUTO_TECHNIQUE||!hex(input.revisionId)||!rollbackReasons.includes(input.reason))
   throw Error('Scoped Film School rollback requires a known active revision and structured reason');
  return op(db=>transaction(db,()=>{
   const previous=latestAuto(db,input.genre,input.techniqueId);
   if(!previous||previous.id!==input.revisionId||previous.class!=='independently-validated')
    throw Error('Active autonomous revision changed or is not eligible for rollback');
   return appendRevision(db,{genre:input.genre,technique:input.techniqueId,classification:'superseded',
    confidence:0,ids:JSON.parse(previous.evidence),reason:input.reason,previous,reviewer,clock});
  }));
 }
 function qualification({genre,techniqueIds=filmTechniqueIds}={}){
  if(!genres.includes(genre)||!Array.isArray(techniqueIds)||techniqueIds.length>curated.size||
    new Set(techniqueIds).size!==techniqueIds.length||techniqueIds.some(x=>!curated.has(x))||mode==='off')return [];
  try{return op(db=>{
   const v2=hasV2(db);
   return techniqueIds.map(id=>{
    const discoveries=v2?db.prepare('SELECT provider,COUNT(*) AS count FROM detached_film_discovery_v2 WHERE genre=? AND technique=? GROUP BY provider').all(genre,id):[];
    const observed=db.prepare("SELECT COUNT(*) AS count FROM detached_film_findings_v1 WHERE genre=? AND technique=? AND kind='authorized-reference'").get(genre,id).count;
    const history=v2?db.prepare('SELECT * FROM detached_film_auto_history_v2 WHERE genre=? AND technique=? ORDER BY revision DESC LIMIT 32').all(genre,id).map(autoOutput):[];
    const verified=db.prepare("SELECT MAX(evidence_count) AS count FROM detached_film_reviews_v1 WHERE genre=? AND technique=? AND status='validated'").get(genre,id).count;
    const veto=scopedVeto(db,genre,id);
    const classification=veto?(verified?'superseded':'rejected'):verified?'production-verified':
      history[0]?.classification??(observed?'observed':discoveries.length?'discovered':null);
    return {techniqueId:id,classification,observed,discoveries,history,
     productionVerification:verified?{comparisonCount:verified,provenance:'separately reviewed detached owner comparisons, not this Film School runtime'}:null,
     blockedByProductionReview:veto};
   }).filter(x=>x.classification!==null);
  },true);}catch(e){if(e?.code==='ENOENT')return [];throw e;}
 }
 function retrieve({genre,techniqueIds=filmTechniqueIds,eligibleProject=false}={}){
  const out=result(mode);
  if(mode==='off'||!genres.includes(genre)||!Array.isArray(techniqueIds)||techniqueIds.length>curated.size||
   techniqueIds.some(k=>!curated.has(k))||new Set(techniqueIds).size!==techniqueIds.length)return out;
  try{return op(db=>{
   const observations=db.prepare(`SELECT kind,basis,COUNT(DISTINCT evidence_group) AS count
    FROM detached_film_findings_v1 WHERE genre=? AND technique=? GROUP BY kind,basis`);
   const reviews=db.prepare(`SELECT status,MAX(apply_approved) AS approved,MAX(evidence_count) AS evidence_count
    FROM detached_film_reviews_v1 WHERE (genre=? OR (genre='any' AND status='deprecated')) AND technique=? GROUP BY status`);
   const v2=hasV2(db);
   for(const techniqueId of techniqueIds){
    const research=observations.all(genre,techniqueId).filter(r=>r.kind==='authorized-reference');
    if(research.length)out.research.push({id:techniqueId,status:'research',sampledVisualCount:research.find(r=>r.basis==='visual-sampling')?.count??0,
     audioTimingCount:research.find(r=>r.basis==='audio-timing')?.count??0, action:'owner-review-only'});
    const rows=reviews.all(genre,techniqueId);
    const latest=v2?autoOutput(latestAuto(db,genre,techniqueId)):null;
    if(!rows.length&&!latest)continue;
    const states=new Map(rows.map(r=>[r.status,r])), positive=states.get('validated');
    const conflicting=positive&&(states.has('failed')||states.has('deprecated'));
    const status=[...rank].reverse().find(s=>states.has(s));
    if(status)out.reviewed.push({id:techniqueId,status,evidenceCount:states.get(status)?.evidence_count??0,
     action:status==='failed'||status==='deprecated'?'avoid':'owner-review-only'});
    if(latest?.classification==='rejected'&&latest.reason==='conflicting-independent-measurements'&&!positive)
     out.contradictions.push({id:techniqueId,status:'hold-conflicting-independent-measurements'});
    if(conflicting)out.contradictions.push({id:techniqueId,status:'hold-conflicting-independent-reviews'});
    if(!conflicting&&status==='validated'&&positive.approved===1&&genre!=='any'&&mode==='apply'&&eligibleProject===true)
     out.advice.push({id:techniqueId,status:'validated',evidenceClass:'production-verified',instruction:curated.get(techniqueId)});
    if(!states.has('failed')&&!states.has('deprecated')&&!positive&&latest?.policy===FILM_AUTO_POLICY&&latest.classification==='independently-validated'&&
       genre!=='any'&&mode==='apply'&&eligibleProject===true)
     out.advice.push({id:techniqueId,status:'validated',evidenceClass:'independently-validated',confidence:latest.confidence,
      revisionId:latest.revisionId,instruction:curated.get(techniqueId)});
   }
   return out;
  },true);}catch(e){
   if(e?.code==='ENOENT')return out;
   return {...result(mode),unavailable:true};
  }
 }
 return Object.freeze({ingest,review,retrieve,recordDiscovery,assess,qualification,rollback});
}
