import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createOacaaEvidence} from './intelligence/oacaa/evidence.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const scope={engine:'minimax',modelRevision:'provider-rev-001',format:'vertical',genre:'rnb',task:'continuity'};
const technique='carry', original='production-original', correction='production-correction';
const contributor=Symbol('writer'), assessor=Symbol('assessor');
const live='provider-and-delivery-verified';
const roles=(capability,operation)=>capability===contributor&&operation==='record-production-outcome'?'technical-operator':
  capability===assessor&&operation==='verify-production-outcome'?'quality-reviewer':null;
function scenario(t,options={}){
 const root=mkdtempSync(path.join(tmpdir(),'oacaa-production-proof-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const recordProofs=new Map(),verificationProofs=new Map();
 const config={root,mode:'apply',modelRevisions:{minimax:'provider-rev-001'},authorizeReview:roles,
  inspectProductionReceipt:request=>request.operation==='record-production-outcome'?recordProofs.get(request.productionProofId):verificationProofs.get(request.reviewProofId),
  ...options};
 return {root,recordProofs,verificationProofs,newStore:(extra={})=>createOacaaEvidence({...config,...extra})};
}
function proof(p,i,{cohort=i,priorRecordId=null,provenance=live,technical={},applicability={people:true,background:true,singing:true},
  artifactDigest=hash('private example media/artifact/'+i),outcomeScope=scope,targetOnlyConfirmed=true}={}){
 const input={scope:outcomeScope,technique,kind:priorRecordId?correction:original,productionProofId:hash('production receipt '+i),
  technicalProofId:hash('technical measurement '+i),priorRecordId};
 p.recordProofs.set(input.productionProofId,{...input,authenticated:true,rights:'owner-approved-detached',
  provenance,caseGroup:hash('private cross-sample cohort '+cohort),artifactDigest,baselineDigest:hash('private approved baseline '+cohort),
  targetDigest:hash('private compliant cut pair '+cohort),applicability,technical:{mediaIntegrity:'pass',soundtrackBinding:'pass',timing:'pass',
   authorization:'pass',protectedFootage:priorRecordId?'pass':'not-applicable',...technical},
  targetOnlyConfirmed,rawReviewerComment:'PRIVATE UNRETAINED CONTENT'});
 return input;
}
function review(p,input,{recordId,quality={},reviewId=input.productionProofId}={}){
 const original=p.recordProofs.get(input.productionProofId), involved=original.applicability;
 const req={scope:input.scope,technique,recordId,reviewProofId:hash('independent review '+reviewId)};
 p.verificationProofs.set(req.reviewProofId,{...req,authenticated:true,rights:'owner-approved-detached',
   independentReview:true,artifactDigest:original.artifactDigest,technicalProofId:original.technicalProofId,
   quality:{creativeIntent:'pass',identity:involved.people?'pass':'not-applicable',wardrobe:involved.people?'pass':'not-applicable',
    naturalMotion:involved.people?'pass':'not-applicable',backgroundPurpose:involved.background?'pass':'not-applicable',
    camera:'pass',musicalSync:'pass',lipSync:involved.singing?'pass':'not-applicable',edit:'pass',...quality}});
 return req;
}
function run(store,p,input,quality){
 const {id}=store.recordProductionOutcome(input,contributor);
 return store.verifyProductionOutcome(review(p,input,{recordId:id,quality}),assessor);
}
const states=(store,s=scope)=>store.productionOutcomeStatus(s,{techniqueIds:[technique]});
test('real provider proof contract requires exact technical receipts and a different independent quality actor',t=>{
 const p=scenario(t);
 const store=p.newStore(), input=proof(p,1);
 assert.throws(()=>p.newStore({inspectProductionReceipt:null}).recordProductionOutcome(input,contributor),/not configured/);
 assert.throws(()=>store.recordProductionOutcome({...input,tenantId:'private-tenant'},contributor),/detached/);
 assert.throws(()=>store.recordProductionOutcome(input,null),/Authenticated/);
 assert.throws(()=>store.recordProductionOutcome({...input,scope:{...scope,modelRevision:'endpoint-label'}},contributor),/Exact configured/);
 assert.throws(()=>store.recordProductionOutcome({...input,scope:{...scope,genre:'pop'}},contributor),/exact model/);
 const {id}=store.recordProductionOutcome(input,contributor);
 assert.equal(store.recordProductionOutcome(input,contributor).id,id);
 const req=review(p,input,{recordId:id});
 const permitBoth=p.newStore({authorizeReview:()=> 'one-actor-for-both'});
 const another=proof(p,2);
 const other=permitBoth.recordProductionOutcome(another,contributor);
 assert.throws(()=>permitBoth.verifyProductionOutcome(review(p,another,{recordId:other.id}),assessor),/distinct reviewer/);
 const valid=p.verificationProofs.get(req.reviewProofId);
 assert.throws(()=>store.verifyProductionOutcome({...req,recordId:other.id},assessor),/bind/);
 valid.artifactDigest=hash('unapproved actual bytes');
 assert.throws(()=>store.verifyProductionOutcome(req,assessor),/actual bound/);
 valid.artifactDigest=p.recordProofs.get(input.productionProofId).artifactDigest;
 assert.equal(store.verifyProductionOutcome(req,assessor).classification,'production-verified');
 assert.throws(()=>store.verifyProductionOutcome(review(p,input,{recordId:id,reviewId:'second verdict'}),assessor),/immutable/);
 assert.deepEqual(store.retrieve(scope).validatedIds,[]);
});
test('only three verified distinct live cohorts promote a technique; local, simulated, duplicate and unknown remain unqualified',t=>{
 const p=scenario(t), store=p.newStore();
 assert.equal(run(store,p,proof(p,10,{provenance:'local-qualification'})).classification,'experimental');
 assert.equal(run(store,p,proof(p,11,{provenance:'simulated'})).classification,'experimental');
 assert.equal(run(store,p,proof(p,12,{technical:{timing:'unknown'}})).classification,'inconclusive');
 assert.equal(run(store,p,proof(p,13),{naturalMotion:'unknown'}).classification,'inconclusive');
 const one=proof(p,1);
 run(store,p,one);run(store,p,proof(p,2,{cohort:1}));run(store,p,proof(p,3));
 assert.deepEqual(store.retrieve(scope).validatedIds,[]);
 assert.equal(states(store)[0].state,'insufficient-independent-production');
 assert.equal(states(store)[0].qualifiedCohorts,null);
 const alteredBytes=proof(p,4,{artifactDigest:p.recordProofs.get(one.productionProofId).artifactDigest});
 assert.throws(()=>run(store,p,alteredBytes),/identical media/);
 run(store,p,proof(p,5));
 const reopened=p.newStore();
 assert.deepEqual(reopened.retrieve(scope).validatedIds,[technique]);
 assert.deepEqual(reopened.retrieve(scope).records[0].sources,['oacaa-production-outcome-verified']);
 assert.deepEqual(p.newStore({mode:'shadow'}).retrieve(scope).validatedIds,[]);
 assert.deepEqual(reopened.retrieve({...scope,genre:'jazz'}).validatedIds,[]);
 assert.deepEqual(reopened.retrieve({...scope,task:'narrative'}).validatedIds,[]);
 assert.equal(states(reopened)[0].qualifiedCohorts,3);
 const file=readFileSync(path.join(p.root,'oacaa-detached-evidence-v1.sqlite3'));
 [one.productionProofId,one.technicalProofId,'PRIVATE UNRETAINED CONTENT','technical-operator','quality-reviewer',
  p.recordProofs.get(one.productionProofId).artifactDigest,
  p.recordProofs.get(one.productionProofId).caseGroup].forEach(v=>assert.equal(file.includes(v),false));
 assert.equal(statSync(path.join(p.root,'oacaa-outcome-audit-v2.key')).mode&0o777,0o600);
 assert.doesNotMatch(JSON.stringify(reopened.retrieve(scope)),/technical-operator|quality-reviewer|artifact|case-group/);
});
test('verified targeted correction can resolve a real failure only for the same protected scope and assets',t=>{
 const p=scenario(t), store=p.newStore();
 [1,2].forEach(n=>run(store,p,proof(p,n)));
 const originalFailure=run(store,p,proof(p,3),{backgroundPurpose:'fail'});
 assert.equal(originalFailure.classification,'failed');
 assert.equal(states(store)[0].state,'conflicting-production-outcomes');
 assert.deepEqual(store.retrieve(scope).validatedIds,[]);
 for(const bad of [
  proof(p,30,{cohort:3,priorRecordId:originalFailure.recordId,targetOnlyConfirmed:false}),
  proof(p,31,{cohort:3,priorRecordId:originalFailure.recordId,technical:{protectedFootage:'unknown'}}),
  proof(p,32,{cohort:33,priorRecordId:originalFailure.recordId}),
  proof(p,33,{cohort:3,priorRecordId:originalFailure.recordId,provenance:'simulated'}),
 ])assert.throws(()=>store.recordProductionOutcome(bad,contributor),/fix only/);
 const fix=proof(p,34,{cohort:3,priorRecordId:originalFailure.recordId});
 const fixed=run(store,p,fix);
 assert.equal(fixed.classification,'production-verified');
 assert.equal(states(p.newStore())[0].hasVerifiedTargetedCorrection,true);
 assert.equal(states(store)[0].qualifiedCohorts,3);
 assert.throws(()=>store.recordProductionOutcome(proof(p,35,{cohort:3,priorRecordId:originalFailure.recordId}),contributor),/already recorded/);
 assert.throws(()=>store.recordProductionOutcome(proof(p,36,{cohort:3,priorRecordId:fixed.recordId}),contributor),/fix only/);
});
test('live contradictory observations never overwrite a baseline technique or a prior hard negative',t=>{
 const p=scenario(t), withBaseline=status=>p.newStore({ocme:{directorReviewedTechniques:()=>[{id:technique,status}]}});
 const store=withBaseline('proven');
 assert.equal(run(store,p,proof(p,1),{camera:'fail'}).classification,'failed');
 assert.deepEqual(store.retrieve(scope).validatedIds,[technique]);
 assert.deepEqual(store.retrieve(scope).records[0].sources,['ocme-exact-reviewed']);
 assert.deepEqual(store.retrieve(scope).suppressedIds,[]);
 const neg={...scope,genre:'pop'};
 [2,3,4].forEach(n=>run(store,p,proof(p,n,{outcomeScope:neg})));
 const blocked=withBaseline('deprecated').retrieve(neg);
 assert.deepEqual(blocked.validatedIds,[]);
 assert.deepEqual(blocked.suppressedIds,[technique]);
 assert.deepEqual(blocked.records[0].sources,['ocme-exact-reviewed']);
});
