// Exact-scope, append-only OCME production outcome evidence.
// Imports are allowed only from a trusted receipt-verification service;
// a caller-supplied production result, mock response or film summary is not proof.
import {createHmac,randomBytes} from 'node:crypto';
import {closeSync,constants,fstatSync,openSync,readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';

const hex=/^[a-f0-9]{64}$/;
const digest=x=>typeof x==='string'&&hex.test(x);
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fail=why=>{throw Error('OCME production outcome: '+why);};
const techKeys=['mediaIntegrity','soundtrackBinding','timing','authorization','protectedFootage'];
const qualityKeys=['creativeIntent','identity','wardrobe','naturalMotion','backgroundPurpose','camera','musicalSync','lipSync','edit'];
const flagsKeys=['people','background','singing'];
const checkValues=new Set(['pass','fail','unknown','not-applicable']);
const live='provider-and-delivery-verified';
const original='production-original', correction='production-correction';
const qualifiedMin=3;
const maxOutcomes=180;

export const productionOutcomeSchema=`
CREATE TABLE IF NOT EXISTS oacaa_production_outcome_v2 (
 id TEXT PRIMARY KEY, technique TEXT NOT NULL, endpoint TEXT NOT NULL, revision TEXT NOT NULL, format TEXT NOT NULL, task TEXT NOT NULL,
 genre TEXT NOT NULL, provenance TEXT NOT NULL, proof TEXT NOT NULL, provider_proof TEXT NOT NULL, technical_proof TEXT NOT NULL, cohort TEXT NOT NULL, target TEXT NOT NULL,
 baseline TEXT NOT NULL, flags TEXT NOT NULL, technical TEXT NOT NULL, prior_id TEXT, contributor TEXT NOT NULL, observed_at INTEGER NOT NULL,
 UNIQUE(technique,endpoint,revision,format,task,genre,proof), UNIQUE(provider_proof), UNIQUE(technical_proof), UNIQUE(prior_id));
CREATE TABLE IF NOT EXISTS oacaa_production_verification_v2 (
 id TEXT PRIMARY KEY, record_id TEXT NOT NULL UNIQUE, review_proof TEXT NOT NULL UNIQUE, outcome TEXT NOT NULL, quality TEXT NOT NULL,
 verifier TEXT NOT NULL, verified_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS oacaa_production_outcome_exact_v2 ON oacaa_production_outcome_v2(endpoint,revision,format,task,genre,technique);
`;

function auditKey(root){
 const f=path.join(root,'oacaa-outcome-audit-v2.key');
 let fd;
 try{fd=openSync(f,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600);}
 catch(e){if(e?.code!=='EEXIST')throw e;}
 if(fd!==undefined){try{writeFileSync(fd,randomBytes(32));}finally{closeSync(fd);}}
 fd=openSync(f,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const stat=fstatSync(fd);
  if(!stat.isFile()||stat.nlink!==1||(stat.mode&0o077)!==0||stat.size!==32)fail('unsafe or incomplete private audit key');
  const key=readFileSync(fd);
  if(key.length!==32)fail('invalid private audit key');
  return key;
 }finally{closeSync(fd);}
}
const keyArgs=c=>[c.endpoint,c.revision,c.format,c.task,c.genre];
const techniqueFilter=' AND o.technique=?';
const predicate='o.endpoint=? AND o.revision=? AND o.format=? AND o.task=? AND o.genre=?';
const withReviews=`SELECT o.*,v.outcome,v.id AS verification_id,v.quality,v.verifier FROM oacaa_production_outcome_v2 o
 LEFT JOIN oacaa_production_verification_v2 v ON o.id=v.record_id WHERE ${predicate}`;
const proofSource=['provider-and-delivery-verified','local-qualification','simulated'];
const qualityRequired=(flags,k)=>k==='backgroundPurpose'?flags.background:k==='lipSync'?flags.singing:
 ['identity','wardrobe','naturalMotion'].includes(k)?flags.people:true;
const expectedTechnical=(kind,k)=>k!=='protectedFootage'||kind===correction;
function validateChecks(v,keys,required){
 return exact(v,keys)&&keys.every(k=>checkValues.has(v[k])&&(required(k)?v[k]!=='not-applicable':v[k]==='not-applicable'));
}
function scopeDigest(mac,input,c){
 return mac('scope',[input.technique,...keyArgs(c)]);
}

export function createProductionOutcomeMemory({root,operate,transaction,requireAuthority,resolveScope,known,inspectProductionReceipt,clock}={}){
 function auth(capability,operation,input){
  // Default to no intake. Only the installed server-side resolver can confirm
  // evidence is real, scoped, rights cleared and tied to actual final bytes.
  const actor=requireAuthority(capability,operation);
  if(typeof inspectProductionReceipt!=='function')fail('trusted receipt verification is not configured');
  const request=Object.freeze({operation,...structuredClone(input)});
  Object.freeze(request.scope);
  const receipt=inspectProductionReceipt(request);
  if(!plain(receipt)||receipt.authenticated!==true||receipt.rights!=='owner-approved-detached')
   fail('authoritative and rights-cleared detached receipt required');
  return {actor,receipt};
 }
 function withMac(fn){
  const key=auditKey(root);
  return fn((label,value)=>createHmac('sha256',key).update(JSON.stringify(['oacaa-outcome-audit-v2',label,value])).digest('hex'));
 }
 function recordProductionOutcome(input,capability){
  if(!exact(input,['scope','technique','kind','productionProofId','technicalProofId','priorRecordId'])||!known(input.technique)||
    ![original,correction].includes(input.kind)||![input.productionProofId,input.technicalProofId].every(digest)||
    input.productionProofId===input.technicalProofId||
    (input.kind===correction?!digest(input.priorRecordId):input.priorRecordId!==null))
   fail('only exact detached production and technical proof identifiers are accepted');
  const c=resolveScope(input.scope);
  if(c.genre==='any')fail('production outcome requires an exact genre');
  const {actor,receipt}=auth(capability,'record-production-outcome',input);
  const {provenance,caseGroup,artifactDigest,baselineDigest,targetDigest,applicability,technical}=receipt;
  if(!proofSource.includes(provenance)||![caseGroup,artifactDigest,baselineDigest,targetDigest].every(digest)||
    new Set([caseGroup,artifactDigest,baselineDigest,targetDigest,input.productionProofId,input.technicalProofId]).size!==6||
    !exact(applicability,flagsKeys)||flagsKeys.some(k=>typeof applicability[k]!=='boolean')||(!applicability.people&&(applicability.singing||applicability.background))||
    !validateChecks(technical,techKeys,k=>expectedTechnical(input.kind,k))||
    receipt.productionProofId!==input.productionProofId||receipt.technicalProofId!==input.technicalProofId||
    !exact(receipt.scope,['engine','modelRevision','format','genre','task'])||
    JSON.stringify(keyArgs(resolveScope(receipt.scope)))!==JSON.stringify(keyArgs(c))||receipt.technique!==input.technique||
    receipt.priorRecordId!==input.priorRecordId)
   fail('proof does not bind to the exact model, task, production and technical measurements');
  return operate(db=>transaction(db,()=>withMac(mac=>{
   const scopeKey=scopeDigest(mac,input,c), existingGroup=mac('case-group',[scopeKey,caseGroup]),
    artifact=mac('media-proof',[scopeKey,artifactDigest]), providerProof=mac('provider-delivery-proof',[scopeKey,input.productionProofId]),
    techProof=mac('technical-proof',[scopeKey,input.technicalProofId]),
    target=mac('protected-target-set',[scopeKey,targetDigest]), baseline=mac('protected-baseline',[scopeKey,baselineDigest]);
   const id=mac('production-result',[scopeKey,artifact]);
   const priorEvidence=db.prepare('SELECT * FROM oacaa_production_outcome_v2 WHERE id=?').get(id);
   if(priorEvidence){
    if(priorEvidence.provenance!==provenance||priorEvidence.provider_proof!==providerProof||priorEvidence.technical_proof!==techProof||priorEvidence.cohort!==existingGroup||
      priorEvidence.target!==target||priorEvidence.baseline!==baseline||priorEvidence.prior_id!==input.priorRecordId)
     fail('identical media has conflicting production, scope or correction evidence');
    return {id,status:'recorded-awaiting-independent-check'};
   }
   if(db.prepare(`SELECT COUNT(*) AS count FROM oacaa_production_outcome_v2 o WHERE ${predicate}${techniqueFilter}`).get(...keyArgs(c),input.technique).count>=maxOutcomes)
    fail('production evidence capacity reached for this exact scope');
   if(input.kind===correction){
    const previous=db.prepare(withReviews+techniqueFilter+' AND o.id=?').get(...keyArgs(c),input.technique,input.priorRecordId);
    if(!previous||previous.provenance!==live||provenance!==live||previous.outcome!=='failed'||
      previous.prior_id!==null||previous.target!==target||previous.baseline!==baseline||previous.cohort!==existingGroup||
      technical.protectedFootage!=='pass'||receipt.targetOnlyConfirmed!==true)
     fail('correction must fix only the independently failed targets against the protected live baseline');
    if(db.prepare('SELECT 1 FROM oacaa_production_outcome_v2 WHERE prior_id=?').get(input.priorRecordId))
     fail('a targeted replacement is already recorded');
   }
   if(db.prepare('SELECT 1 FROM oacaa_production_outcome_v2 WHERE provider_proof=? OR technical_proof=?').get(providerProof,techProof))
    fail('production or technical proof was already used for another result');
   db.prepare('INSERT INTO oacaa_production_outcome_v2 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id,input.technique,...keyArgs(c),provenance,artifact,providerProof,techProof,existingGroup,target,baseline,
     JSON.stringify(applicability),JSON.stringify(technical),input.priorRecordId,actor,clock());
   return {id,status:'recorded-awaiting-independent-check'};
  })));
 }
 function verifyProductionOutcome(input,capability){
  if(!exact(input,['scope','technique','recordId','reviewProofId'])||!known(input.technique)||![input.recordId,input.reviewProofId].every(digest))
   fail('exact scope, record and independent verification proof required');
  const c=resolveScope(input.scope), {actor,receipt}=auth(capability,'verify-production-outcome',input);
  if(receipt.recordId!==input.recordId||receipt.reviewProofId!==input.reviewProofId||receipt.independentReview!==true||
   !exact(receipt.scope,['engine','modelRevision','format','genre','task'])||JSON.stringify(keyArgs(resolveScope(receipt.scope)))!==JSON.stringify(keyArgs(c))||
   receipt.technique!==input.technique||!digest(receipt.technicalProofId)||!digest(receipt.artifactDigest))
   fail('independent review does not bind to the exact approved media and technical evidence');
  return operate(db=>transaction(db,()=>withMac(mac=>{
   const old=db.prepare(withReviews+techniqueFilter+' AND o.id=?').get(...keyArgs(c),input.technique,input.recordId);
   const scopeKey=scopeDigest(mac,input,c),review=mac('independent-review-proof',input.reviewProofId);
   if(!old||old.contributor===actor||old.proof!==mac('media-proof',[scopeKey,receipt.artifactDigest])||
     old.technical_proof!==mac('technical-proof',[scopeKey,receipt.technicalProofId])||
     !validateChecks(receipt.quality,qualityKeys,k=>qualityRequired(JSON.parse(old.flags),k)))
    fail('distinct reviewer and actual bound production evidence required');
   const id=mac('independent-verification',[old.id,review]);
   if(old.verification_id){
    if(old.verification_id!==id)fail('production verification is immutable');
    return {id,recordId:old.id,classification:old.outcome};
   }
   if(db.prepare('SELECT 1 FROM oacaa_production_verification_v2 WHERE review_proof=?').get(review))
    fail('independent review evidence was already used for another record');
   const technical=Object.values(JSON.parse(old.technical)), quality=Object.values(receipt.quality);
   const outcome=old.provenance!==live?'experimental':technical.includes('fail')||quality.includes('fail')?'failed':
    technical.includes('unknown')||quality.includes('unknown')?'inconclusive':'production-verified';
   db.prepare('INSERT INTO oacaa_production_verification_v2 VALUES (?,?,?,?,?,?,?)')
    .run(id,old.id,review,outcome,JSON.stringify(receipt.quality),actor,clock());
   return {id,recordId:old.id,classification:outcome};
  })));
 }
 function rowsFor(db,c){
  const rows=db.prepare(withReviews+' ORDER BY o.technique,o.id LIMIT 24001').all(...keyArgs(c));
  if(rows.length>24000)fail('production assessment exceeds evidence limits');
  return rows;
 }
 function summarise(db,c,techniqueIds){
  const decisions=[], rows=rowsFor(db,c), keys=techniqueIds??[...new Set(rows.map(x=>x.technique))];
  for(const technique of keys){
   const detail=rows.filter(x=>x.technique===technique);
   if(!detail.length)continue;
   const corrected=new Set(detail.filter(x=>x.prior_id!==null&&x.outcome==='production-verified').map(x=>x.prior_id));
   const active=detail.filter(x=>!corrected.has(x.id));
   const verified=new Set(active.filter(x=>x.outcome==='production-verified').map(x=>x.cohort)).size;
   const failed=new Set(active.filter(x=>x.outcome==='failed').map(x=>x.cohort)).size;
   const correctionCount=corrected.size;
   const evaluated=new Set(active.filter(x=>['production-verified','failed'].includes(x.outcome)).map(x=>x.cohort)).size;
   const state=failed&&verified?'conflicting-production-outcomes':failed?'held-for-failure-review':verified>=qualifiedMin?'production-verified':'insufficient-independent-production';
   decisions.push({id:technique,state,independentEvidenceThreshold:qualifiedMin,
    qualifiedCohorts:verified>=qualifiedMin?verified:null, anonymityReady:evaluated>=qualifiedMin,
    hasVerifiedTargetedCorrection:verified>=qualifiedMin&&correctionCount>0});
  }
  return decisions;
 }
 function productionOutcomeStatus(value,{techniqueIds}={}){
  const c=resolveScope(value);
  if(techniqueIds!==undefined&&(!Array.isArray(techniqueIds)||techniqueIds.length>128||new Set(techniqueIds).size!==techniqueIds.length||
     techniqueIds.some(k=>!known(k))))fail('invalid technique selection');
  return operate(db=>summarise(db,c,techniqueIds));
 }
 return Object.freeze({recordProductionOutcome,verifyProductionOutcome,productionOutcomeStatus,summarise});
}
