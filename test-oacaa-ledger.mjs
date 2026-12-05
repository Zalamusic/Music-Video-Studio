import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { openLedger, mockOperationKey } from './intelligence/oacaa/ledger.mjs';

const A='a'.repeat(64), B='b'.repeat(64);
const scope={tenantId:'tenant',projectId:'project'};
const rev={...scope,revisionId:'first',digest:A,ceilingMinor:100};
const auth={...rev,approvalId:'approval',actorId:'owner',expiresAt:5000};
const request={...scope,revisionId:'first',approvalId:'approval',shotId:'one',amountMinor:70};
const isCode=code=>({code});
function fixture(f) {
 const dir=mkdtempSync(join(tmpdir(),'oacaa-ledger-'));
 const file=join(dir,'ledger.sqlite');
 const clients=[];
 let time=1000;
 const open=()=>{const client=openLedger(file,{clock:()=>time});clients.push(client);return client;};
 return async()=>{try{await f({open,file,dir,tick:(n)=>{time+=n;}});}
 finally{for(const c of clients){try{c.close();}catch{}}rmSync(dir,{recursive:true,force:true});}};
}
const seed=l=>{l.recordRevision(rev);l.approveMock(auth);};
function hold(l,input=request){
 const r=l.reserveMock(input);
 return {tenantId:input.tenantId,operationKey:r.operationKey,token:r.token};
}

test('requires distinct explicit approval over immutable revision digest and ceiling',fixture(({open})=>{
 const l=open();
 assert.equal(l.recordRevision(rev).created,true);
 assert.equal(l.recordRevision(rev).created,false);
 assert.throws(()=>l.recordRevision({...rev,digest:B}),isCode('OACAA_IMMUTABLE_CONFLICT'));
 assert.throws(()=>l.reserveMock(request),isCode('OACAA_SCOPE_NOT_FOUND'));
 assert.throws(()=>l.approveMock({...auth,digest:B}),isCode('OACAA_IMMUTABLE_CONFLICT'));
 assert.throws(()=>l.approveMock({...auth,ceilingMinor:101}),isCode('OACAA_BUDGET_DENIED'));
 assert.equal(l.approveMock(auth).mockOnly,true);
 assert.equal(l.approveMock(auth).created,false);
 assert.throws(()=>l.approveMock({...auth,expiresAt:6000}),isCode('OACAA_IMMUTABLE_CONFLICT'));
}));

test('fences arm once and returns no dispatch token for replay, across reopen',fixture(({open})=>{
 const l=open(); seed(l);
 const reserved=hold(l);
 assert.equal(reserved.operationKey,mockOperationKey(request));
 const other=open();
 assert.throws(()=>other.reserveMock({...request,operationKey:'another-key'}),isCode('OACAA_INVALID_INPUT'));
 assert.throws(()=>other.armMock({...reserved,token:A}),isCode('OACAA_INVALID_FENCE'));
 assert.equal(other.armMock(reserved).armed,true);
 l.close(); other.close();
 const reopened=open(), duplicate=reopened.reserveMock(request);
 assert.deepEqual(duplicate,{created:false,operationKey:reserved.operationKey,state:'armed',mockOnly:true});
 assert.throws(()=>reopened.armMock(reserved),isCode('OACAA_NOT_ARMED'));
 assert.throws(()=>reopened.reserveMock({...request,amountMinor:1}),isCode('OACAA_IMMUTABLE_CONFLICT'));
 const settled={...reserved,receiptId:'mock-1',settledMinor:60};
 assert.equal(reopened.reconcileMock(settled).changed,true);
 assert.equal(reopened.reconcileMock(settled).changed,false);
 assert.throws(()=>reopened.reconcileMock({...settled,settledMinor:50}),isCode('OACAA_IMMUTABLE_CONFLICT'));
 assert.equal(reopened.getProject(scope).exposedMinor,60);
 assert.ok(!JSON.stringify(reopened.audit(scope)).includes(reserved.token));
}));

test('expired unarmed lease returns its hold; armed uncertainty still holds after restart',fixture(({open,tick})=>{
 const l=open();seed(l);
 const expired=hold(l,{...request,amountMinor:35,leaseMs:100});
 const armed=hold(l,{...request,shotId:'two',amountMinor:65,leaseMs:200});
 l.armMock(armed); l.close(); tick(200);
 const r=open(), recovered=r.recover({...scope,actorId:'owner'});
 assert.deepEqual(recovered.heldForReconciliation,[armed.operationKey]);
 assert.deepEqual(r.recover({...scope,actorId:'owner'}).heldForReconciliation,[]);
 assert.equal(r.reserveMock({...request,amountMinor:35,leaseMs:100}).state,'expired');
 assert.throws(()=>r.armMock(expired),isCode('OACAA_NOT_ARMED'));
 assert.throws(()=>r.armMock(armed),isCode('OACAA_NOT_ARMED'));
 assert.equal(r.getProject(scope).exposedMinor,65);
 assert.throws(()=>hold(r,{...request,shotId:'three',amountMinor:36}),isCode('OACAA_BUDGET_DENIED'));
 assert.throws(()=>r.reconcileMock({...armed,receiptId:'mock-1',settledMinor:50}),isCode('OACAA_EXPLICIT_REVIEW_REQUIRED'));
 assert.throws(()=>r.reconcileMock({...armed,reviewedBy:'owner',receiptId:'mock-1',settledMinor:66}),isCode('OACAA_BUDGET_DENIED'));
 assert.equal(r.reconcileMock({tenantId:scope.tenantId,operationKey:armed.operationKey,reviewedBy:'owner',receiptId:'mock-1',settledMinor:50}).changed,true);
 assert.equal(r.getProject(scope).exposedMinor,50);
}));

test('expired approval cannot reserve a new shot or arm a previously reserved one',fixture(({open,tick})=>{
 const l=open();seed(l);
 const f=hold(l);tick(4000);
 assert.throws(()=>l.armMock(f),isCode('OACAA_APPROVAL_EXPIRED'));
 assert.throws(()=>hold(l,{...request,shotId:'new'}),isCode('OACAA_APPROVAL_EXPIRED'));
 assert.equal(l.getProject(scope).exposedMinor,0);
}));

test('integer project-wide cap cannot be bypassed by revisions or extra approvals',fixture(({open})=>{
 const l=open(), l2=open();seed(l);
 const second={...rev,revisionId:'second',digest:B};
 hold(l);l2.recordRevision(second);l2.approveMock({...second,approvalId:'second',actorId:'owner',expiresAt:5000});
 assert.throws(()=>hold(l2,{...request,revisionId:'second',approvalId:'second',amountMinor:31}),isCode('OACAA_BUDGET_DENIED'));
 assert.throws(()=>hold(l2,{...request,revisionId:'second',approvalId:'second',amountMinor:1.1}),isCode('OACAA_INVALID_INPUT'));
 assert.equal(l2.reserveMock({...request,revisionId:'second',approvalId:'second',amountMinor:30}).created,true);
 assert.equal(l.getProject(scope).exposedMinor,100);
}));

test('contending independent connections cannot over-reserve integer totals',fixture(async({open,file})=>{
 const l=open();seed(l);
 const path=new URL('./intelligence/oacaa/ledger.mjs',import.meta.url).href;
 const worker=(shotId)=>new Promise((resolve,reject)=>{
  const w=new Worker(`const {parentPort,workerData}=require('node:worker_threads');
   import(workerData.path).then(({openLedger})=>{
    const l=openLedger(workerData.file,{clock:()=>1000});try{l.reserveMock(workerData.request);parentPort.postMessage('reserved');}
    catch(e){parentPort.postMessage(e.code);}finally{l.close();}
   }).catch(e=>{throw e;});`,{eval:true,workerData:{file,path,request:{...request,shotId}}});
  w.once('message',resolve);w.once('error',reject);w.once('exit',c=>{if(c)reject(Error('Worker exit '+c));});
 });
 const results=await Promise.all([worker('concurrent1'),worker('concurrent2')]);
 assert.deepEqual(results.sort(),['OACAA_BUDGET_DENIED','reserved']);
 assert.equal(l.getProject(scope).exposedMinor,70);
}));

test('records immutable per-shot checkpoints, avoids same-tenant provenance confusion, scopes audit',fixture(({open})=>{
 const l=open();seed(l);
 const t={...rev,revisionId:'second',digest:B}, cross={...t,tenantId:'other'};
 l.recordRevision(t);l.recordRevision(cross);l.recordRevision({...rev,tenantId:'other'});
 const entry={...t,shotId:'one',stage:'board',status:'review-required'};
 assert.equal(l.checkpoint(entry).created,true);
 assert.equal(l.checkpoint(entry).created,false);
 assert.throws(()=>l.checkpoint({...entry,status:'ready'}),isCode('OACAA_IMMUTABLE_CONFLICT'));
 const asset={assetId:'approved-ref',assetDigest:A};
 const reuse={...asset,sourceProjectId:'project',sourceRevisionId:'first'};
 l.recordAsset({...rev,...asset});
 assert.throws(()=>l.recordReuse({...cross,...reuse}),isCode('OACAA_SCOPE_NOT_FOUND'));
 assert.throws(()=>l.recordReuse({...t,...reuse,assetDigest:B}),isCode('OACAA_SCOPE_NOT_FOUND'));
 assert.equal(l.recordReuse({...t,...reuse}).created,true);
 assert.equal(l.recordReuse({...t,...reuse}).created,false);
 assert.equal(l.getProject(scope).checkpoints[0].status,'review-required');
 assert.equal(l.audit(scope).some(x=>x.event==='asset-reuse-recorded'),true);
 assert.equal(l.audit({...scope,tenantId:'other'}).some(x=>x.event==='asset-reuse-recorded'),false);
}));

test('wrong receipt identity and untrusted directory/symlink are rejected',fixture(({open,dir,file})=>{
 const l=open();seed(l);
 const a=hold(l,{...request,amountMinor:25}), b=hold(l,{...request,amountMinor:25,shotId:'two'});
 l.armMock(a); l.armMock(b);
 l.reconcileMock({...a,receiptId:'duplicate',settledMinor:1});
 assert.throws(()=>l.reconcileMock({...b,receiptId:'duplicate',settledMinor:1}),isCode('OACAA_IMMUTABLE_CONFLICT'));
 const link=join(dir,'symbolic.sqlite');symlinkSync(file,link);
 assert.throws(()=>openLedger(link),isCode('OACAA_PRIVATE_FILE_REQUIRED'));
 chmodSync(file,0o644);
 assert.throws(()=>openLedger(file),isCode('OACAA_PRIVATE_FILE_REQUIRED'));
 chmodSync(dir,0o755);
 assert.throws(()=>openLedger(file),isCode('OACAA_PRIVATE_DIRECTORY_REQUIRED'));
}));


test('new exact revision invalidates all earlier approval/reserve/arm but not existing reconciliation',fixture(({open})=>{
 const l=open();seed(l);
 const oldArm=hold(l,{...request,amountMinor:35});
 const oldHold=hold(l,{...request,shotId:'two',amountMinor:35});
 l.armMock(oldArm);
 l.recordRevision({...rev,revisionId:'next',digest:B});
 assert.throws(()=>l.approveMock({...auth,approvalId:'old-again'}),isCode('OACAA_STALE_REVISION'));
 assert.throws(()=>hold(l,{...request,shotId:'three'}),isCode('OACAA_STALE_REVISION'));
 assert.throws(()=>l.armMock(oldHold),isCode('OACAA_STALE_REVISION'));
 assert.equal(l.reconcileMock({...oldArm,receiptId:'retained',settledMinor:5}).changed,true);
}));
