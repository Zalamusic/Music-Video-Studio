import {constants, closeSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {openLedger} from './ledger.mjs';
import {makeMockOutput,validateMockOutput} from './timeline.mjs';
import {canonicalJson,fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';

const STAGES=['prepared','review-required','blocked','mock-only','ready'];
const MAX_SNAPSHOT=3*1024*1024;
const requireScope=(s,rev=true)=>{
 const keys=rev?['tenantId','projectId','revisionId']:['tenantId','projectId'];
 if(!supportedKeys(s,keys)||!keys.every(key=>stageId(s[key])))throw Error('Invalid private OACAA stage scope');
 return s;
};
function safeRead(file){
 const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=lstatSync(file);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||st.size>MAX_SNAPSHOT)throw Error('Private OACAA snapshot refused');
  const b=readFileSync(fd);
  return JSON.parse(b.toString('utf8'));
 }finally{closeSync(fd);}
}
function exclusiveSnapshot(dir,file,value){
 const data=canonicalJson(value);
 if(Buffer.byteLength(data)>MAX_SNAPSHOT)throw Error('OACAA artifact too large');
 const tmp=path.join(dir,'.oacaa-'+randomBytes(16).toString('hex'));
 const fd=openSync(tmp,'wx',0o600);
 try{writeFileSync(fd,data);fsyncSync(fd);}
 finally{closeSync(fd);}
 try{
  try{linkSync(tmp,file);}catch(e){if(e.code!=='EEXIST')throw e;}
 }finally{unlinkSync(tmp);}
 const dfd=openSync(dir,constants.O_RDONLY|constants.O_DIRECTORY);
 try{fsyncSync(dfd);}finally{closeSync(dfd);}
 if(fingerprint(safeRead(file))!==fingerprint(value))throw Error('Immutable OACAA revision already exists');
}
export function openOacaaStage(root,{clock=Date.now}={}){
 if(!path.isAbsolute(root)||realpathSync(root)!==root||!lstatSync(root).isDirectory()||(lstatSync(root).mode&0o077)!==0)
  throw Error('OACAA requires a canonical private directory (0700)');
 const ledger=openLedger(path.join(root,'oacaa-mock-ledger.sqlite3'),{clock});
 const fileFor=s=>path.join(root,'revision-'+fingerprint(requireScope(s))+'.json');
 const projectOf=s=>ledger.getProject({tenantId:s.tenantId,projectId:s.projectId});
 const byRevision=(s,state)=>state.revisions.find(r=>r.revisionId===s.revisionId);
 const receiptId=(clip,s)=>'mock-'+fingerprint([s,clip]);
 function load(s){
  const snapshot=safeRead(fileFor(s)), state=projectOf(s), rev=byRevision(s,state);
  if(!rev||rev.digest!==fingerprint(snapshot))throw Error('OACAA checkpoint and ledger digest disagree');
  return {snapshot,state,rev};
 }
 function checkpoint(s,plan){
  requireScope(s);
  if(!plan?.contract||plan.dispatchAllowed!==false||plan.providerNetworkCalls!==0||
   !sha256(plan.checkpoint?.revisionDigest)||!Number.isSafeInteger(plan.checkpoint.ceilingMinor))throw Error('A private completed staging plan is required');
  const state=plan.review?.issues?.some(i=>i.severity==='block')||plan.status==='blocked'?'blocked':'review-required';
  const shotCosts={};
  for(const shot of plan.contract.shots){
   const cents=plan.checkpoint.costByShot?.[shot.id];
   if(!stageId(shot.id)||!Number.isSafeInteger(cents)||cents<=0)throw Error('No trusted staged estimate for shot');
   shotCosts[shot.id]=cents;
  }
  const assets=Object.fromEntries(Object.entries(plan.preview.planningInput.music.privateMediaDigest??{}).map(([k,v])=>['media-'+k,v]));
  for(const ref of plan.preview.planningInput.references)if(stageId(ref.id)&&sha256(ref.privateFingerprint))assets[ref.id]=ref.privateFingerprint;
  if(!sha256(assets['media-audio']))throw Error('Missing owned score byte digest');
  const snapshot={version:1,stageOnly:true,state,sourceRevision:plan.checkpoint.revisionDigest,contract:plan.contract,shotCosts,
   policyVersion:plan.policyVersion,environmentBible:plan.environmentBible,assets,ceilingMinor:plan.checkpoint.ceilingMinor,issueCodes:plan.review.issues.map(i=>i.code)};
  const digest=fingerprint(snapshot);
  // Write immutable file before DB reference. An interrupted write cannot authorize any work; retry completes the same checkpoint.
  exclusiveSnapshot(root,fileFor(s),snapshot);
  ledger.recordRevision({...s,digest,ceilingMinor:snapshot.ceilingMinor,currency:'USD'});
  for(const [assetId,assetDigest] of Object.entries(assets))ledger.recordAsset({...s,assetId,assetDigest});
  for(const shot of plan.contract.shots)ledger.checkpoint({...s,shotId:shot.id,stage:'plan-v1',digest:fingerprint(shot),status:state});
  return {revisionDigest:digest,state,staging:true,shotCount:plan.contract.shots.length,ceilingMinor:snapshot.ceilingMinor,currency:'USD'};
 }
 function approve(s,info){
  requireScope(s);
  if(!supportedKeys(info,['approvalId','actorId','expiresAt','ceilingMinor','revisionDigest'])||
   !stageId(info.actorId)||!stageId(info.approvalId)||!sha256(info.revisionDigest)||!Number.isSafeInteger(info.expiresAt)||
    info.expiresAt>clock()+86_400_000)throw Error('A bounded local mock approval is required');
  const {snapshot,rev,state}=load(s);
  if(state.revisions.at(-1)?.revisionId!==s.revisionId||snapshot.state==='blocked'||info.revisionDigest!==rev.digest||
   !Number.isSafeInteger(info.ceilingMinor)||info.ceilingMinor<1)throw Error('Approval refers to a blocked, stale or different revision');
  return ledger.approveMock({...s,approvalId:info.approvalId,actorId:info.actorId,expiresAt:info.expiresAt,ceilingMinor:info.ceilingMinor,digest:info.revisionDigest});
 }
 function run(s,{approvalId,holdShotId,interruptAfterShot}={}){
  requireScope(s);
  if(!stageId(approvalId)||(holdShotId!==undefined&&!stageId(holdShotId))||(interruptAfterShot!==undefined&&!stageId(interruptAfterShot)))
   throw Error('A matching mock-only approval is required');
  const {snapshot,state}=load(s);
  if(snapshot.state==='blocked'||state.revisions.at(-1)?.revisionId!==s.revisionId)throw Error('No mock execution for blocked or stale staging revision');
  const mock=makeMockOutput(snapshot.contract);
  const verification=validateMockOutput(snapshot.contract,mock);
  // The only possible submit below consumes deterministic local metadata. No HTTP, subprocess, paid tools or extension callback.
  let newMockSubmissions=0;
  for(const clip of mock.clips){
   const old=projectOf(s).operations.find(o=>o.revisionId===s.revisionId&&o.shotId===clip.shotId);
   if(old&&old.approvalId!==approvalId)throw Error('Mock approval does not match the checkpoint attempt');
   if(old?.state==='settled'){
    if(old.receiptId!==receiptId(clip,s))throw Error('Settled mock receipt does not match exact checkpoint');
    continue;
   }
   if(old)return {status:'held-for-reconciliation',shotId:clip.shotId,operationState:old.effectiveState,newMockSubmissions,providerNetworkCalls:0,mockOnly:true};
   const reservation=ledger.reserveMock({...s,approvalId,shotId:clip.shotId,amountMinor:snapshot.shotCosts[clip.shotId]});
   if(!reservation.created)return {status:'held-for-reconciliation',shotId:clip.shotId,newMockSubmissions,providerNetworkCalls:0,mockOnly:true};
   const capability={tenantId:s.tenantId,operationKey:reservation.operationKey,token:reservation.token};
   ledger.armMock(capability);
   newMockSubmissions++;
   if(holdShotId===clip.shotId){
    ledger.markUncertain({...capability,reason:'simulated-timeout'});
    return {status:'held-for-reconciliation',shotId:clip.shotId,newMockSubmissions,providerNetworkCalls:0,mockOnly:true};
   }
   ledger.reconcileMock({...capability,receiptId:receiptId(clip,s),settledMinor:snapshot.shotCosts[clip.shotId]});
   ledger.checkpoint({...s,shotId:clip.shotId,stage:'mock-receipt-v1',digest:fingerprint(clip),status:'mock-only'});
   if(interruptAfterShot===clip.shotId)return {status:'mock-interrupted',shotId:clip.shotId,newMockSubmissions,providerNetworkCalls:0,mockOnly:true};
  }
  return {status:'mock-complete',verification,newMockSubmissions,providerNetworkCalls:0,mockOnly:true};
 }
 function confirmMockReceipt(s,{shotId,reviewedBy}={}){
  requireScope(s);
  if(!stageId(shotId)||!stageId(reviewedBy))throw Error('Explicit local mock reconciliation required');
  const {snapshot,state}=load(s);
  const operation=state.operations.find(x=>x.revisionId===s.revisionId&&x.shotId===shotId&&['uncertain','armed','settled'].includes(x.state));
  if(!operation)throw Error('No submitted mock job to reconcile');
  const mock=makeMockOutput(snapshot.contract);validateMockOutput(snapshot.contract,mock);
  const clip=mock.clips.find(x=>x.shotId===shotId);
  if(!clip)throw Error('Missing matching mock receipt');
  const finalized=ledger.reconcileMock({tenantId:s.tenantId,operationKey:operation.operationKey,reviewedBy,receiptId:receiptId(clip,s),
   settledMinor:snapshot.shotCosts[shotId]});
  ledger.checkpoint({...s,shotId,stage:'mock-receipt-v1',digest:fingerprint(clip),status:'mock-only'});
  return {...finalized,mockOnly:true};
 }
 function reuse(s,{assetId,sourceProjectId,sourceRevisionId}={}){
  requireScope(s);
  for(const id of [assetId,sourceProjectId,sourceRevisionId])if(!stageId(id))throw Error('Invalid approved reuse scope');
  const {snapshot}=load(s);
  const assetDigest=snapshot.assets[assetId];
  if(!sha256(assetDigest))throw Error('Asset reuse requires a matching approved asset in the target checkpoint');
  return ledger.recordReuse({...s,assetId,assetDigest,sourceProjectId,sourceRevisionId});
 }
 return Object.freeze({checkpoint,approve,run,confirmMockReceipt,reuse,
  recover:(s,actorId)=>ledger.recover({...requireScope(s,false),actorId}),
  inspect:(s)=>{requireScope(s,false);return {state:ledger.getProject(s),audit:ledger.audit(s)};},
  close:()=>ledger.close()});
}
