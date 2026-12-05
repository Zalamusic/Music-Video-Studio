import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync,mkdirSync,symlinkSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createOacaaEvidence} from './intelligence/oacaa/evidence.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const S={engine:'minimax',modelRevision:'rev-2026',format:'vertical',genre:'rnb',task:'continuity'};
const labels={writer:'operator-writer',reviewer:'operator-reviewer',another:'operator-another'};
function stage(t,options={}){
 const root=mkdtempSync(path.join(tmpdir(),'oacaa-test-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const config={root,mode:'apply',modelRevisions:{minimax:'rev-2026'},authorizeReview(token){return typeof token==='string'&&Object.hasOwn(labels,token)?labels[token]:null;},...options};
 return {root,config,store:createOacaaEvidence(config)};
}
function item(n,{scope=S,technique='carry',kind='controlled-production-comparison',rights='owner-approved-detached',outcome='supports',run=n}={}){
 return {scope,technique,kind,rights,outcome,summaryDigest:hash('redacted summary '+n),comparisonDigest:kind==='controlled-production-comparison'?hash('detached protocol-group '+run):null};
}
function refs(store,from,options={}){
 return [from,from+1,from+2].map(n=>store.record(item(n,options),'writer'));
}
function verdict(store,status,evidenceIds,scope=S,technique='carry',reviewer='reviewer'){
 return store.review({scope,technique,status,evidenceIds},reviewer);
}
test('validated approved evidence persists across reopen; shadow does not apply it',t=>{
 const {store,root,config}=stage(t);
 const ids=refs(store,1);
 assert.deepEqual(store.retrieve(S).validatedIds,[]);
 verdict(store,'validated',ids);
 const applied=createOacaaEvidence(config).retrieve(S);
 assert.deepEqual(applied.validatedIds,['carry']);
 assert.deepEqual(applied.records,[{id:'carry',state:'validated',sources:['oacaa-detached-reviewed']}]);
 const shadow=createOacaaEvidence({...config,mode:'shadow'}).retrieve(S);
 assert.deepEqual(shadow.validatedIds,[]);
 assert.deepEqual(shadow.proposedIds,['carry']);
 const filename=path.join(root,'oacaa-detached-evidence-v1.sqlite3');
 assert.equal(statSync(filename).mode&0o777,0o600);
 assert.ok(readFileSync(filename).includes(item(1).summaryDigest));
 assert.ok(!JSON.stringify(applied).includes(item(1).summaryDigest));
 assert.ok(!readFileSync(filename).includes('operator-reviewer'));
});
test('rights gates and schema reject payloads, customer data, wrong rights and blind ingestion',t=>{
 const {store}=stage(t);
 assert.throws(()=>store.record({...item(1),tenant:'do not persist'},'writer'),/Invalid detached/);
 assert.throws(()=>store.record({...item(1),prompt:'do not persist'},'writer'),/Invalid detached/);
 assert.throws(()=>store.record({...item(1),rights:'unknown'},'writer'),/rights/);
 assert.throws(()=>store.record(item(1),false),/Authenticated/);
 assert.throws(()=>store.record(item(1,{technique:'fabricated'}),'writer'),/Invalid detached/);
 assert.throws(()=>store.record(item(1,{scope:{...S,modelRevision:'endpoint-label'}}),'writer'),/configured model revision/);
 const id=store.record(item(1),'writer');
 assert.equal(store.record(item(1),'writer'),id);
 assert.throws(()=>store.record(item(1,{outcome:'fails'}),'writer'),/different metadata/);
});
test('only independent reviewed comparisons can validate or mark failed',t=>{
 const {store}=stage(t);
 const ids=[1,2,3].map(n=>store.record(item(n,{run:1}),'writer'));
 assert.throws(()=>verdict(store,'validated',ids),/threshold/);
 assert.throws(()=>verdict(store,'validated',refs(store,5).slice(0,2)),/threshold/);
 const complete=refs(store,8);
 assert.throws(()=>verdict(store,'validated',complete,S,'carry','writer'),/Independent reviewer/);
 assert.throws(()=>verdict(store,'validated',complete,S,'carry','invalid'),/Authenticated/);
 assert.throws(()=>verdict(store,'validated',complete,{...S,genre:'pop'}),/exact scope/);
 verdict(store,'validated',complete);
 assert.deepEqual(store.retrieve({...S,format:'landscape'}).proposedIds,[]);
 assert.deepEqual(store.retrieve({...S,genre:'pop'}).proposedIds,[]);
 assert.deepEqual(store.retrieve({...S,modelRevision:'rev-other'}).proposedIds,[]);
});
test('research and experiments remain quarantined; contradictory reviewed evidence suppresses',t=>{
 const {store}=stage(t);
 const study=store.record(item(1,{kind:'public-reference',rights:'authorized-to-review',outcome:'reference-only'}),'writer');
 verdict(store,'research',[study]);
 assert.equal(store.retrieve(S).records[0].state,'research');
 const offline=store.record(item(2,{kind:'offline-experiment',rights:'synthetic-owned'}),'writer');
 verdict(store,'experimental',[offline]);
 assert.equal(store.retrieve(S).records[0].state,'experimental');
 assert.deepEqual(store.retrieve(S).validatedIds,[]);
 const bad=refs(store,10,{outcome:'fails'});
 verdict(store,'failed',bad);
 assert.deepEqual(store.retrieve(S).suppressedIds,['carry']);
 assert.equal(store.retrieve(S).records[0].state,'failed');
 verdict(store,'validated',refs(store,20));
 assert.equal(store.retrieve(S).records[0].state,'contradicted');
 assert.deepEqual(store.retrieve(S).validatedIds,[]);
 assert.deepEqual(store.retrieve(S).contradictions,['carry']);
});
test('exact reviewed OCME only is advisory, and local retirement suppresses conflicted recipe',t=>{
 const {store}=stage(t,{ocme:{directorReviewedTechniques(scope){
  assert.deepEqual(scope,S);
  return [{id:'carry',status:'proven',data:'never sourced'},{id:'route-fit',status:'proven'},{id:'ensemble',status:'promising'}];
 }}});
 assert.deepEqual(store.retrieve(S).validatedIds,['carry']);
 assert.ok(!JSON.stringify(store.retrieve(S)).includes('never sourced'));
 const retired=store.record(item(1,{kind:'retirement-decision',outcome:'retire'}),'writer');
 verdict(store,'deprecated',[retired]);
 assert.deepEqual(store.retrieve(S).suppressedIds,['carry']);
 assert.deepEqual(store.retrieve(S,{techniqueIds:['ensemble']}).records,[{id:'ensemble',state:'experimental',sources:['ocme-exact-reviewed']}]);
});
test('unsafe ledger fails closed and creates no outward processing',t=>{
 const {root,store}=stage(t,{ocme:{directorReviewedTechniques(){return [{id:'carry',status:'proven'}];}}});
 const publicPath=path.join(root,'public');mkdirSync(publicPath);chmodSync(publicPath,0o755);
 symlinkSync(publicPath,path.join(root,'oacaa-detached-evidence-v1.sqlite3'));
 assert.throws(()=>store.record(item(1),'writer'));
 assert.deepEqual(store.retrieve(S).validatedIds,[]);
 assert.equal(store.retrieve(S).unavailable,true);
 assert.deepEqual(createOacaaEvidence().retrieve(S).validatedIds,[]);
});

test('canonical visual-memory cards retrieve by explicit ID and exact scope',t=>{
 const technique='visual-portal-handoff';
 const {store}=stage(t,{ocme:{directorReviewedTechniques(){return [{id:technique,status:'proven'},{id:'visual-bookend-frames',status:'promising'}];}}});
 const evidenceIds=refs(store,1,{technique,outcome:'fails'});
 verdict(store,'failed',evidenceIds,S,technique);
 const scopeFilter={techniqueIds:[technique]};
 const result=store.retrieve(S,scopeFilter);
 assert.deepEqual(result.validatedIds,[]);
 assert.deepEqual(result.suppressedIds,[technique]);
 assert.deepEqual(result.contradictions,[technique]);
 assert.deepEqual(result.records,[{id:technique,state:'contradicted',sources:['oacaa-detached-reviewed','ocme-exact-reviewed']}]);
 const differentVersion=store.retrieve({...S,modelRevision:'other-revision'},scopeFilter);
 assert.deepEqual(differentVersion.records,[]);
});
