import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {openRunpodL4Supervisor} from './intelligence/oacaa/runpod-l4-supervisor.mjs';
const fixture=()=>{let now=100000, submits=0, cleanup=0;
 const root=mkdtempSync(path.join(os.tmpdir(),'runpod-qualify-'));
 const scope={accountId:'acct',endpointId:'own-endpoint',runId:'run-one',imageDigest:'a'.repeat(64),sampleDigest:'b'.repeat(64),
  expiresAt:now+60000,executionSeconds:60,idleSeconds:5};
 const proof={scope,authorized:true,priceControl:'provider-enforced-total-hard-stop',currency:'USD',maximumTotalCents:100,
  controlId:'vendor-cap',covers:['startup','inference','idle','storage','shutdown','replacement','retry'],noAutoTopUp:true,
  exclusiveOwnedEndpoint:true,gpu:'NVIDIA L4',minWorkers:0,maxWorkers:1,retryLimit:0,executionSeconds:60,idleSeconds:5,validUntil:scope.expiresAt};
 const bindings={root,clock:()=>now,trust:{verifyLaunch:async({approval})=>approval===true?proof:null,
  verifyManagement:async({approval,action,operationKey})=>approval===true?{scope,qualified:true,action,exclusiveOwnedEndpoint:true,
   expiresAt:now+2000,confirmedNoOtherWork:true,costNonIncreasing:true,operationKey}:null},
  adapter:{async submitOnce(){submits++;throw Error('Lost provider receipt');},
   async readNonBillable({scope:{endpointId},operationKey}){return {endpointId,operationKey,receipt:'job-one',state:'completed',billedCents:15};},
   async decommissionOwnedEndpoint(){cleanup++;throw Error('Lost cleanup receipt');}}};
 return {scope,proof,bindings,count:()=>[submits,cleanup],expire:()=>{now=scope.expiresAt+1000;},remove:()=>rmSync(root,{force:true,recursive:true})};
};
test('approval, complete provider hard cap, expiry and exact image binding are mandatory without network',async()=>{
 const f=fixture(),s=openRunpodL4Supervisor(f.bindings);
 try{
  await assert.rejects(s.start(f.scope,null),/hard cap/);
  await assert.rejects(s.start({...f.scope,imageDigest:'2'.repeat(64)},true),/hard cap/);
  f.proof.maximumTotalCents=101;await assert.rejects(s.start(f.scope,true),/hard cap/);
  f.proof.maximumTotalCents=100;f.proof.covers.pop();await assert.rejects(s.start(f.scope,true),/hard cap/);
  assert.deepEqual(f.count(),[0,0]);assert.equal(s.localStatus('run-one').status,'not-started');
 }finally{s.close();f.remove();}
});
test('concurrent launch and restart use one durable claim; lost launch receipt only reconciles by read',async()=>{
 const f=fixture();let s=openRunpodL4Supervisor(f.bindings);
 try{
  assert.deepEqual((await Promise.all([s.start(f.scope,true),s.start(f.scope,true)])).map(x=>x.status),['uncertain','uncertain']);
  s.close();s=openRunpodL4Supervisor(f.bindings);
  assert.equal((await s.start(f.scope,true)).status,'uncertain');
  await assert.rejects(s.cleanupOrphan('run-one',true),/hard cap/);
  assert.deepEqual(await s.reconcile('run-one',true),{status:'completed',receiptBound:true,settledCostCents:15});
  assert.deepEqual(f.count(),[1,0]);
 }finally{s.close();f.remove();}
});
test('only the exact exclusive owned endpoint may be decommissioned and uncertainty never repeats',async()=>{
 const f=fixture(),s=openRunpodL4Supervisor(f.bindings);
 try{
  await s.start(f.scope,true);f.expire();
  await assert.rejects(s.cleanupOrphan('wrong-run',true),/hard cap/);
  await assert.rejects(s.cleanupOrphan('run-one',false),/hard cap/);
  assert.equal((await s.cleanupOrphan('run-one',true)).status,'cleanup-uncertain');
  assert.equal((await s.cleanupOrphan('run-one',true)).status,'cleanup-uncertain');
  f.bindings.adapter.readNonBillable=async({scope:{endpointId},operationKey})=>({endpointId,operationKey,state:'decommissioned',authoritativeEndpointAbsent:true});
  assert.equal((await s.reconcile('run-one',true)).status,'cleaned');
  assert.deepEqual(f.count(),[1,1]);
 }finally{s.close();f.remove();}
});
test('automatic bounded recovery decommissions an exact expired orphan once and reconciles final fractions of a cent',async()=>{
 const f=fixture();let s=openRunpodL4Supervisor(f.bindings);
 try{
  await s.start(f.scope,true);
  f.expire();
  await s.recoverOne('run-one',{cleanupApproval:true});
  s.close();s=openRunpodL4Supervisor(f.bindings);
  let reads=0;
  f.bindings.adapter.readNonBillable=async({scope:{endpointId},operationKey})=>({endpointId,operationKey,state:'decommissioned',authoritativeEndpointAbsent:true});
  f.bindings.adapter.readFinalInvoiceNonBillable=async({scope:{endpointId},operationKey})=>{
   reads++;return {endpointId,operationKey,currency:'USD',providerFinal:true,allKnownChargesIncluded:true,
    totalMicros:101504,statementDigest:'e'.repeat(64)};
  };
  const after=await s.recoverOne('run-one',{readApproval:true,cleanupApproval:true,invoiceApproval:true});
  assert.equal(after.status,'cleaned');assert.equal(after.finalBilledMicros,101504);
  assert.deepEqual(f.count(),[1,1]);
  await s.settleBilling('run-one',true);
  assert.equal(reads,1);
 }finally{s.close();f.remove();}
});
