// Private film evidence. Deliberately disconnected from technique promotion
// and from billing, rendering, or automatic publication authority.
import {fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';
const issues=new Set(['wardrobe-continuity','lead-duplication','repetitive-performance','insufficient-face-coverage',
 'weak-support-interaction','singing-route-unverified']);
const sources=['owner-reported','sampled-actual-footage','owner-reported-and-sampled'];
const exact=(o,k)=>supportedKeys(o,k)&&Object.keys(o).length===k.length;
const fail=x=>{throw Error('OCME film incident: '+x);};

export const reviewedFilmIncidentSchema=`
 CREATE TABLE IF NOT EXISTS reviewed_film_incident_v1(
  tenant TEXT NOT NULL, id TEXT NOT NULL, production TEXT NOT NULL, observed_at INTEGER NOT NULL,
  source TEXT NOT NULL, duration_ms INTEGER NOT NULL, issues TEXT NOT NULL, PRIMARY KEY(tenant,id));
 CREATE TABLE IF NOT EXISTS reviewed_film_correction_v1(
  tenant TEXT NOT NULL, id TEXT NOT NULL, incident_id TEXT NOT NULL, issue TEXT NOT NULL, proof TEXT NOT NULL,
  observed_at INTEGER NOT NULL, PRIMARY KEY(tenant,id),UNIQUE(tenant,incident_id,issue),
  UNIQUE(tenant,proof));
`;
function checkedFindings(rows,duration){
 if(!Array.isArray(rows)||!rows.length||rows.length>12)fail('bounded reviewed issue list required');
 const seen=new Set();
 return rows.map(r=>{
  if(!exact(r,['issue','assessment','sampleMs'])||!issues.has(r.issue)||seen.has(r.issue)||
    !['observed','suspected','reported'].includes(r.assessment)||!Array.isArray(r.sampleMs)||r.sampleMs.length>12||
    !r.sampleMs.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&n<duration&&(!i||n>r.sampleMs[i-1]))||
    (r.assessment==='observed'&&!r.sampleMs.length))fail('distinct typed observations and exact sample times required');
  if(r.issue==='singing-route-unverified'&&r.assessment==='observed')fail('rendered audio cannot prove provider selection');
  seen.add(r.issue);return {...r,sampleMs:[...r.sampleMs]};
 });
}
export function createReviewedFilmIncidentMemory({operation,tenantKey,clock,authorizeFilmIncident}){
 function grant(command,capability,request){
  if(typeof authorizeFilmIncident!=='function'||authorizeFilmIncident(capability,Object.freeze({command,...request}))!==true)
   fail('trusted private review authorization required');
 }
 function recordFilmIncident(input,capability){
  if(!exact(input,['tenant','assetDigest','durationMs','source','findings'])||!stageId(input.tenant)||!sha256(input.assetDigest)||
   !sources.includes(input.source)||!Number.isSafeInteger(input.durationMs)||input.durationMs<1000||input.durationMs>360000)
   fail('typed film evidence required');
  const findings=checkedFindings(input.findings,input.durationMs);
  if(input.source==='owner-reported'&&findings.some(x=>x.assessment==='observed'))fail('report cannot masquerade as observed footage');
  const tenant=tenantKey(input.tenant),production=fingerprint(['private-film-v1',tenant,input.assetDigest]);
  const id=fingerprint([production,input.durationMs,input.source,findings]);
  grant('record-incident',capability,{tenant:input.tenant,assetDigest:input.assetDigest,recordId:id});
  return operation(db=>{
   db.prepare('INSERT OR IGNORE INTO reviewed_film_incident_v1 VALUES(?,?,?,?,?,?,?)')
    .run(tenant,id,production,clock(),input.source,input.durationMs,JSON.stringify(findings));
   return {id,status:'private-observed-failure',sharedPromotion:false};
  },null,true);
 }
 function listFilmIncidents(tenant,capability){
  if(!stageId(tenant))fail('unknown private review scope');
  grant('list-incidents',capability,{tenant});
  return operation(db=>db.prepare('SELECT id,observed_at,source,duration_ms,issues FROM reviewed_film_incident_v1 WHERE tenant=? ORDER BY observed_at DESC LIMIT 100')
   .all(tenantKey(tenant)).map(r=>({...r,issues:JSON.parse(r.issues),sharedPromotion:false})),[],true);
 }
 // The authority performs independent exact footage review and protected-slot
 // verification; nobody can promote from an owner report or a test outcome.
 function recordFilmCorrection(input,capability){
  if(!exact(input,['tenant','incidentId','issue','proofDigest','assessment','protectedFootage','testedProduction'])||
   !stageId(input.tenant)||!sha256(input.incidentId)||!sha256(input.proofDigest)||!issues.has(input.issue)||
   input.assessment!=='independently-verified-actual-correction'||input.protectedFootage!==true||input.testedProduction!==true)
   fail('independent actual-production correction proof required');
  const request={tenant:input.tenant,incidentId:input.incidentId,issue:input.issue,proofDigest:input.proofDigest};
  grant('record-verified-correction',capability,request);
  const tenant=tenantKey(input.tenant),proof=fingerprint(['detached-correction-v1',tenant,input.proofDigest]),id=fingerprint([tenant,input.incidentId,input.issue,proof]);
  return operation(db=>{
   const base=db.prepare('SELECT issues FROM reviewed_film_incident_v1 WHERE tenant=? AND id=?').get(tenant,input.incidentId);
   if(!base||!JSON.parse(base.issues).some(x=>x.issue===input.issue))fail('no matching private incident');
   const old=db.prepare('SELECT id FROM reviewed_film_correction_v1 WHERE tenant=? AND incident_id=? AND issue=?')
    .get(tenant,input.incidentId,input.issue);
   if(old&&old.id!==id)fail('different correction already bound');
   db.prepare('INSERT OR IGNORE INTO reviewed_film_correction_v1 VALUES(?,?,?,?,?,?)').run(tenant,id,input.incidentId,input.issue,proof,clock());
   return {id,status:'verified-for-this-production-only',sharedPromotion:false};
  },null,true);
 }
 return {recordFilmIncident,listFilmIncidents,recordFilmCorrection};
}
