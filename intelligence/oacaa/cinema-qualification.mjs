// Local/private qualification stage. Publication and generation must be authorized
// by existing project services; this module cannot issue either operation.
import {DatabaseSync} from 'node:sqlite';
import {constants,closeSync,lstatSync,openSync,realpathSync} from 'node:fs';
import {open,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {editPreparedFootage} from './live-delivery.mjs';
import {fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';

const leaseMs=20*60*1000, limitMs=24*60*60*1000, maxAttempts=2, maxBytes=768*1024*1024, maxShots=72;
const exact=(x,fields)=>supportedKeys(x,fields)&&Object.keys(x).length===fields.length;
const scopeKey=x=>exact(x,['tenantId','projectId','revisionId'])&&[x.tenantId,x.projectId,x.revisionId].every(stageId);
const millis=x=>Number.isSafeInteger(x)&&x>=0;
const fail=why=>{throw Error('Cinema qualification: '+why);};
const treatments=new Set(['check-duration','check-framing','check-animation','check-background','check-continuity','check-lip-sync','check-exposure','check-wardrobe','check-performance','check-edit-timing']);
function privateRoot(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)!==root||realpathSync(root)!==root)fail('canonical private root required');
 const info=lstatSync(root);
 if(!info.isDirectory()||(info.mode&0o077)!==0)fail('canonical private root required');
}
function openLedger(root){
 const file=path.join(root,'oacaa-cinema-qualification-v1.sqlite');
 try{closeSync(openSync(file,'wx',0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const info=lstatSync(file);
 if(!info.isFile()||info.nlink!==1||(info.mode&0o077)!==0||realpathSync(file)!==file)fail('unsafe private ledger');
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS cinema_qualification_v1(
   tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, digest TEXT NOT NULL,
   report TEXT NOT NULL, PRIMARY KEY(tenant,project,revision,digest)
  );
  CREATE TABLE IF NOT EXISTS cinema_private_cut_v1(
   tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, edition TEXT NOT NULL,
   state TEXT NOT NULL, updated INTEGER NOT NULL, media TEXT,
   PRIMARY KEY(tenant,project,revision,edition)
  );
  CREATE TABLE IF NOT EXISTS cinema_correction_review_v1(
   tenant TEXT NOT NULL, project TEXT NOT NULL, revision TEXT NOT NULL, id TEXT NOT NULL, report TEXT NOT NULL,
   PRIMARY KEY(tenant,project,id)
  );
  CREATE TABLE IF NOT EXISTS cinema_private_correction_effect_v1(
   tenant TEXT NOT NULL, project TEXT NOT NULL, correction TEXT NOT NULL, edition TEXT NOT NULL,
   PRIMARY KEY(tenant,project,correction)
  );`);
 return db;
}
async function hashOutput(root,name){
 const file=path.join(root,name);
 if(await realpath(file)!==file)fail('noncanonical edit output');
 const fd=await open(file,constants.O_NOFOLLOW|constants.O_RDONLY);
 try{
  const started=await fd.stat();
  if(!started.isFile()||started.nlink!==1||(started.mode&0o077)!==0||!started.size||started.size>maxBytes)
   fail('private MP4 outside output bounds');
  const h=createHash('sha256'),chunk=Buffer.allocUnsafe(128*1024);
  for(let pos=0;pos<started.size;){
   const {bytesRead:n}=await fd.read(chunk,0,Math.min(started.size-pos,chunk.length),pos);
   if(!n)fail('output changed while reading');
   h.update(chunk.subarray(0,n));pos+=n;
  }
  const end=await fd.stat();
  if(end.size!==started.size||end.ctimeMs!==started.ctimeMs)fail('output changed while reading');
  return {sha256:h.digest('hex'),bytes:started.size};
 }finally{await fd.close();}
}
function reportFor(scope,p,input){
 const contract=p?.executive?.contract, preview=p?.executive?.preview, q=p?.footageReview;
 if(p?.qualificationOnly!==true||p.paidGenerationAllowed!==false||p.executive?.providerNetworkCalls!==0||
  p.executive?.dispatchAllowed!==false||!sha256(p.approvalDigest)||!sha256(contract?.contractFingerprint)||
  q?.timelineFingerprint!==contract.contractFingerprint||!Array.isArray(contract.shots)||
  !contract.shots.length||contract.shots.length>maxShots||!Array.isArray(q.issues)||q.issues.length>maxShots*100||
  !millis(contract.durationMs)||contract.durationMs<10000||contract.durationMs>360000||
  !Array.isArray(preview?.visual?.board))fail('bound local footage review required');
 const idSet=new Set(contract.shots.map(s=>s.id));
 if(idSet.size!==contract.shots.length||[...idSet].some(x=>!stageId(x)))fail('invalid shot set');
 const caps=q.coverage, cleanIssues=q.issues.map(x=>{
  if(!x||typeof x.code!=='string'||!/[a-z]/.test(x.code)||!/^[-a-z0-9]{2,120}$/.test(x.code)||
    !['block','review','info'].includes(x.severity)||!(x.shotId===null||idSet.has(x.shotId))){
   fail('invalid bounded QA issue');
  }
  return {code:x.code,severity:x.severity,shotId:x.shotId};
 });
 const blocked=q.status==='blocked'||cleanIssues.some(x=>x.severity==='block');
 const shotCount=contract.shots.length;
 const counters=[caps?.boundVideoShots,caps?.structurallyCheckedShots,caps?.decodedSampledShots];
 if(counters.some(x=>!millis(x)||x>shotCount))fail('invalid local QA coverage counts');
 const complete=caps.boundVideoShots===shotCount&&caps.structurallyCheckedShots===shotCount;
 const protectedShotIds=preview.visual.board.filter(x=>x.protectedFromSuggestedChange===true).map(x=>x.id);
 const editable=contract.inserts?.length===0&&contract.shots.every(x=>['cut','match-cut','fade-out','dissolve'].includes(x.editorial?.type)&&
   [x.startMs,x.endMs,x.trimInMs].every(v=>millis(v)&&v*24%1000===0));
 const score=p.mediaEvidence?.assets?.find(x=>x.id==='score'&&x.kind==='audio');
 if(!sha256(score?.sha256))fail('original soundtrack binding missing');
 const clipBindings=Object.fromEntries((input?.observedShots??[]).filter(x=>idSet.has(x?.shotId)&&sha256(x.expectedSha256)&&
  p.mediaEvidence.assets.some(a=>a.kind==='video'&&a.id===x.assetId&&a.sha256===x.expectedSha256)).map(x=>[x.shotId,x.expectedSha256]));
 if(complete&&Object.keys(clipBindings).length!==shotCount)fail('exact reviewed clip bindings missing');
 return {version:1,scope,localPlanDigest:p.approvalDigest,timelineFingerprint:contract.contractFingerprint,
  footageStatus:blocked?'structurally-blocked':!complete?'waiting-for-local-footage':!editable?'unsupported-preserve-approved-cut':'private-review-ready',
  format:contract.format,durationMs:contract.durationMs,shotCount,shotIds:[...idSet],protectedShotIds,
  structuralCoverage:{bound:caps.boundVideoShots,checked:caps.structurallyCheckedShots,sampled:caps.decodedSampledShots},
  originalScoreSha256:score.sha256,clipBindings,issues:cleanIssues,semanticVerification:{
   characterIdentity:false,wardrobeContinuity:false,naturalHumanMovement:false,noNPCs:false,lipSync:false,musicalSync:false
  },qualifiesLiveFootage:false,paidGenerationAllowed:false,published:false};
}

export function openCinemaQualification({root,prepare,authorize,clock=Date.now}={}){
 privateRoot(root);
 if(typeof prepare!=='function'||typeof authorize!=='function'||typeof clock!=='function')
  fail('existing workflow preparation and trusted authority are required');
 const db=openLedger(root);
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 const absoluteTime=()=>{const t=clock();if(!millis(t))fail('invalid review clock');return t;};
 const args=s=>{if(!scopeKey(s))fail('exact tenant project and revision scope required');return [s.tenantId,s.projectId,s.revisionId];};
 const getReport=(k,d)=>{if(!sha256(d))fail('exact review digest required');
  const row=db.prepare('SELECT report FROM cinema_qualification_v1 WHERE tenant=? AND project=? AND revision=? AND digest=?').get(...k,d);
  if(!row)fail('no persisted review for this scope and digest');
  const payload=JSON.parse(row.report);
  if(fingerprint(payload)!==d)fail('review integrity check failed');
  return payload;
 };
 const effect=(k,d)=>db.prepare('SELECT state,updated,media FROM cinema_private_cut_v1 WHERE tenant=? AND project=? AND revision=? AND edition=?').get(...k,d);
 async function approved(approvalHandle, request){
  const now=absoluteTime(), expected=fingerprint(request);
  const a=await authorize(approvalHandle,Object.freeze(structuredClone(request)));
  if(a?.authorized!==true||a.actionDigest!==expected||!stageId(a.actorId)||!millis(a.expiresAt)||a.expiresAt<=absoluteTime()||a.expiresAt-now>limitMs)
   fail('exact bounded operator authorization required');
  return a;
 }
 async function review({scope,input}={}){
  const k=args(scope),prepared=await prepare(input),report=reportFor(scope,prepared,input),reviewDigest=fingerprint(report);
  db.prepare('INSERT OR IGNORE INTO cinema_qualification_v1 VALUES(?,?,?,?,?)').run(...k,reviewDigest,JSON.stringify(report));
  return {...report,reviewDigest};
 }
 function inspect({scope,reviewDigest}={}){
  return {...getReport(args(scope),reviewDigest),reviewDigest};
 }
 async function assemble({scope,input,approvedReviewDigest,approvalHandle,protection,correctionId}={}){
  const k=args(scope),report=getReport(k,approvedReviewDigest);
  if(report.footageStatus!=='private-review-ready')fail('review does not qualify an executable private edit');
  if(protection!==undefined&&(!supportedKeys(protection,['scope','baselineDigest','targetShotIds','vault'])||
    protection.scope?.tenantId!==scope.tenantId||protection.scope?.projectId!==scope.projectId||
    !sha256(protection.baselineDigest)||!Array.isArray(protection.targetShotIds)||protection.targetShotIds.length>maxShots||
    new Set(protection.targetShotIds).size!==protection.targetShotIds.length||
    protection.targetShotIds.some(x=>!report.shotIds.includes(x)||report.protectedShotIds.includes(x))))
   fail('exact protected-footage binding required');
  if(report.protectedShotIds.length&&protection===undefined)fail('protected shots require the existing owner-scoped vault');
  const locked=protection===undefined?null:{scope:protection.scope,baselineDigest:protection.baselineDigest,targetShotIds:[...protection.targetShotIds].sort()};
  if(correctionId!==undefined){
   if(!sha256(correctionId)||!locked?.targetShotIds.length)fail('exact targeted correction record and protected baseline required');
   const correction=db.prepare('SELECT revision,report FROM cinema_correction_review_v1 WHERE tenant=? AND project=? AND id=?')
    .get(...k.slice(0,2),correctionId);
   if(!correction||correction.revision===k[2])fail('replacement requires a distinct project revision');
   const decision=JSON.parse(correction.report);
   const previous=getReport([...k.slice(0,2),correction.revision],decision.reviewDigest);
   if(fingerprint(decision.targetShotIds)!==fingerprint(locked.targetShotIds)||previous.footageStatus!=='private-review-ready'||
    previous.originalScoreSha256!==report.originalScoreSha256||previous.format!==report.format||previous.durationMs!==report.durationMs||
    fingerprint(previous.shotIds)!==fingerprint(report.shotIds)||
    report.shotIds.some(id=>locked.targetShotIds.includes(id)?
      report.clipBindings[id]===previous.clipBindings[id]:report.clipBindings[id]!==previous.clipBindings[id]))
    fail('replace only the reviewed target clips; keep the full original score and all other accepted footage');
  }else if(locked?.targetShotIds.length)fail('targeted replacements must use their persisted correction record');
  const request={action:'assemble-private-cinema-cut',scope,reviewDigest:approvedReviewDigest,protection:locked,correctionId:correctionId??null};
  const a=await approved(approvalHandle,request),edition=fingerprint(request),now=absoluteTime();
  const outName='oacaa-cinema-'+edition+'.mp4';
  const prior=tx(()=>{
   const old=effect(k,edition);
   if(old)return old;
   if(correctionId){
    const priorRevision=db.prepare('SELECT edition FROM cinema_private_correction_effect_v1 WHERE tenant=? AND project=? AND correction=?')
     .get(...k.slice(0,2),correctionId);
    if(priorRevision)fail('correction already bound to an edition; review that existing private state');
    db.prepare('INSERT INTO cinema_private_correction_effect_v1 VALUES(?,?,?,?)').run(...k.slice(0,2),correctionId,edition);
   }
   db.prepare("INSERT INTO cinema_private_cut_v1 VALUES(?,?,?,?,'working',?,NULL)").run(...k,edition,now);
   return null;
  });
  if(prior){
   if(prior.state==='ready'){
    const media=JSON.parse(prior.media),actual=await hashOutput(root,outName);
    if(media.sha256!==actual.sha256||media.bytes!==actual.bytes)fail('retained output differs from the protected receipt');
    return {...media,idempotentReuse:true};
   }
   return {status:prior.state==='working'&&now-prior.updated<leaseMs?'assembly-in-progress':'held-for-private-local-review',
    edition,paidGenerationAllowed:false,published:false};
  }
  try{
   // Rebuild the preparation from private local bytes after authorization.
   // Changed input may require a new review but must never consume the old grant.
   const fresh=await prepare(input);
   if(fingerprint(reportFor(scope,fresh,input))!==approvedReviewDigest)fail('source or planned footage changed after review');
   if(absoluteTime()>=a.expiresAt)fail('review lapsed before private assembly');
   const checked=await editPreparedFootage({root,prepared:fresh,input,output:outName,protection});
   const bits=await hashOutput(root,outName);
   if(absoluteTime()>=a.expiresAt||checked.durationMs!==report.durationMs||checked.format!==report.format||
    checked.frames!==report.durationMs*24/1000||checked.published!==false||checked.paidGenerationAllowed!==false)fail('exact private assembly receipt did not qualify');
   const result={status:'private-cinema-cut-ready',output:outName,...bits,edition,reviewDigest:approvedReviewDigest,
    durationMs:checked.durationMs,frames:checked.frames,fps:checked.fps,width:checked.width,height:checked.height,
    originalSoundtrackRetained:true,scoreContainerEncoding:'aac',requiresCreativeReview:true,paidGenerationAllowed:false,published:false};
   db.prepare("UPDATE cinema_private_cut_v1 SET state='ready',updated=?,media=? WHERE tenant=? AND project=? AND revision=? AND edition=? AND state='working'")
    .run(absoluteTime(),JSON.stringify(result),...k,edition);
   return {...result,idempotentReuse:false};
  }catch(e){
   db.prepare("UPDATE cinema_private_cut_v1 SET state='held',updated=? WHERE tenant=? AND project=? AND revision=? AND edition=? AND state='working'")
    .run(absoluteTime(),...k,edition);
   // A possibly completed private artifact is never republished or re-encoded
   // automatically. An owner can inspect the protected evidence and issue a new revision.
   throw e;
  }
 }
 async function recordCorrection({scope,approvalHandle,reviewDigest,targetShotIds,treatment}={}){
  const k=args(scope),report=getReport(k,reviewDigest);
  if(!treatments.has(treatment)||!Array.isArray(targetShotIds)||!targetShotIds.length||targetShotIds.length>3||
    new Set(targetShotIds).size!==targetShotIds.length||
    targetShotIds.some(id=>!report.shotIds.includes(id)||report.protectedShotIds.includes(id)||!report.issues.some(issue=>issue.shotId===id)))
   fail('only bounded exact issue-bearing unlocked shots can be proposed for correction');
  const sorted=[...targetShotIds].sort();
  const request={action:'record-local-targeted-correction',scope,reviewDigest,targetShotIds:sorted,treatment};
  const a=await approved(approvalHandle,request),id=fingerprint(request);
  return tx(()=>{
   const rows=db.prepare('SELECT id,report FROM cinema_correction_review_v1 WHERE tenant=? AND project=?').all(...k.slice(0,2));
   if(rows.some(c=>c.id===id))return {...JSON.parse(rows.find(c=>c.id===id).report),idempotentReuse:true};
   if(rows.length>=maxAttempts)fail('targeted correction budget exhausted');
   const value={id,status:'targeted-correction-recorded-operator-review',reviewDigest,targetShotIds:sorted,treatment,
    logicalAttempt:rows.length+1,actorId:a.actorId,allowProviderSubmission:false,paidGenerationAllowed:false,published:false};
   db.prepare('INSERT INTO cinema_correction_review_v1 VALUES(?,?,?,?,?)').run(...k,id,JSON.stringify(value));
   return {...value,idempotentReuse:false};
  });
 }
 return Object.freeze({review,inspect,assemble,recordCorrection,close:()=>db.close()});
}
