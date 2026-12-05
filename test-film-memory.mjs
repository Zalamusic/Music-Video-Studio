import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,readdirSync,readFileSync,writeFileSync,symlinkSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createFilmMemory,filmTechniqueIds} from './intelligence/oacaa/film-memory.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex'), A='curator-secret-001', B='reviewer-secret-002';
const authenticate=(token,operation)=>token===A&&operation==='record'?A:token===B&&['review','record'].includes(operation)?B:null;
const scope={genre:'rnb',techniqueId:'visual-bookend-frames'};
const reference=(x={})=>({...scope,kind:'authorized-reference',sourceDigest:hash('reference-source'),groupDigest:hash('reference-group'),
 rights:'public-study-only',basis:'visual-sampling',outcome:'observation',...x});
const live=(i,e={})=>({...scope,kind:'detached-production-comparison',sourceDigest:hash('private-render-'+i),groupDigest:hash('private-production-'+i),
 rights:'owned-detached',basis:'independent-owner-comparison',outcome:'supports',...e});
const input=(evidenceIds,e={})=>({...scope,status:'validated',applyApproved:true,evidenceIds,...e});
function fixture(fn){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'film-memory-')));
 try{return fn(root);}finally{rmSync(root,{recursive:true,force:true});}
}
const create=(root,mode='shadow')=>createFilmMemory({root,mode,authorizeReview:authenticate,clock:()=>Date.UTC(2026,11,5)});
test('only detached typed evidence, known craft categories, explicit rights and authorized people are accepted',()=>fixture(root=>{
 const memory=create(root);
 for(const bad of [
  reference({transcript:'SOURCE_SECRET'}),reference({url:'https://example.org'}),reference({sourceDigest:'RAW_FILENAME'}),
  reference({techniqueId:'copy-director-style'}),reference({genre:'customer-nickname'}),reference({rights:'assumed-public-rights'}),
  reference({basis:'audio-timing'}),live(1,{rights:'public-study-only'}),live(1,{kind:'authorized-reference'}),
  live(1,{genre:'any'}),live(1,{basis:'audio-timing'}),
 ])assert.throws(()=>memory.ingest(bad,A),/Unsupported Film School evidence/);
 assert.throws(()=>memory.ingest(reference(),null),/authorized/);
 assert.deepEqual(readdirSync(root),[]);
 const first=memory.ingest(reference(),A);
 assert.equal(first.classification,'research');
 assert.deepEqual(memory.ingest(reference(),A),first);
 assert.throws(()=>memory.ingest(reference({rights:'owned-detached'}),A),/conflicts/);
 const audio=memory.ingest(reference({techniqueId:'visual-rhythm-performance',basis:'audio-timing'}),A);
 const r=memory.retrieve({genre:'rnb',eligibleProject:true});
 assert.equal(r.research.find(x=>x.id==='visual-rhythm-performance').audioTimingCount,1);
 assert.deepEqual(r.advice,[]);
 assert.throws(()=>memory.review(input([audio.id],{techniqueId:'visual-rhythm-performance',status:'experimental',applyApproved:false}),B),/qualifying detached/);
}));
test('validated advice requires exact supported scope, three distinct production comparisons and independent approval',()=>fixture(root=>{
 const memory=create(root);
 const sample=memory.ingest(reference(),A);
 const one=memory.ingest(live(1),A).id,two=memory.ingest(live(2),A).id;
 const repeated=memory.ingest(live(3,{groupDigest:live(2).groupDigest}),A).id;
 assert.throws(()=>memory.review(input([sample.id,one,two]),B),/qualifying detached/);
 assert.throws(()=>memory.review(input([one,two,repeated]),B),/qualifying detached/);
 const three=memory.ingest(live(4),A).id;
 const own=memory.ingest(live(5),B).id;
 assert.throws(()=>memory.review(input([one,two,own]),B),/Independent reviewer/);
 assert.throws(()=>memory.review(input([one,two,three],{genre:'rock'}),B),/matching scope/);
 assert.throws(()=>memory.review(input([one,two,three],{status:'experimental'}),B),/Invalid explicit/);
 const advisory=memory.review(input([one,two,three],{applyApproved:false}),B);
 assert.equal(advisory.applicationRuleApproved,false);
 assert.deepEqual(create(root,'apply').retrieve({genre:'rnb',eligibleProject:true}).advice,[]);
 const ready=memory.review(input([one,two,three]),B);
 assert.equal(ready.applicationRuleApproved,true);
 const scoped={genre:'rnb',techniqueIds:[scope.techniqueId],eligibleProject:true};
 assert.deepEqual(memory.retrieve(scoped).advice,[]);
 const apply=create(root,'apply');
 assert.deepEqual(apply.retrieve({...scoped,eligibleProject:false}).advice,[]);
 assert.deepEqual(apply.retrieve({...scoped,genre:'rock'}).advice,[]);
 assert.deepEqual(apply.retrieve({...scoped,techniqueIds:[scope.techniqueId,'invalid-technique']}).advice,[]);
 const r=apply.retrieve(scoped);
 assert.equal(r.advice[0].status,'validated');
 assert.equal(r.advice[0].id,scope.techniqueId);
 assert.match(r.advice[0].instruction,/opening and closing frames/);
 assert.doesNotMatch(JSON.stringify(r),/private-render|private-production|secret-001|secret-002|reference-source/);
 assert.ok(filmTechniqueIds.includes(scope.techniqueId));
 const db=join(root,'oacaa-film-detached-memory-v1.sqlite3');
 assert.ok((lstatSync(db).mode&0o777)===0o600);
 assert.ok(!readFileSync(db).includes(live(1).sourceDigest));
 assert.ok(!readFileSync(db).includes(A));
}));
test('negative evidence or global retirement blocks application; quarantine does not change historical reviewed evidence',()=>fixture(root=>{
 const memory=create(root,'apply'), scoped={genre:'rnb',eligibleProject:true};
 const pros=[1,2,3].map(i=>memory.ingest(live(i),A).id);
 memory.review(input(pros),B);
 assert.equal(memory.retrieve(scoped).advice.length,1);
 const cons=[4,5,6].map(i=>memory.ingest(live(i,{outcome:'fails'}),A).id);
 memory.review(input(cons,{status:'failed',applyApproved:false}),B);
 const r=memory.retrieve(scoped);
 assert.deepEqual(r.advice,[]);
 assert.equal(r.contradictions[0].status,'hold-conflicting-independent-reviews');
 assert.equal(r.reviewed[0].action,'avoid');
 const vote=memory.ingest(reference({genre:'any',kind:'retirement-decision',rights:'owned-detached',basis:'operator-retirement',outcome:'retire'}),A).id;
 memory.review(input([vote],{genre:'any',status:'deprecated',applyApproved:false}),B);
 assert.equal(create(root,'apply').retrieve({genre:'rock',eligibleProject:true}).reviewed[0].status,'deprecated');
 assert.deepEqual(create(root,'off').retrieve(scoped).advice,[]);
}));
test('retrieval does not initialize or follow a redirected private database',()=>fixture(root=>{
 const model=create(root,'apply');
 assert.deepEqual(model.retrieve({genre:'rnb'}).advice,[]);
 assert.deepEqual(readdirSync(root),[]);
 const fake=join(root,'unrelated');
 writeFileSync(fake,'test',{mode:0o600});
 symlinkSync(fake,join(root,'oacaa-film-detached-memory-v1.sqlite3'));
 assert.equal(model.retrieve({genre:'rnb'}).unavailable,true);
 assert.throws(()=>model.ingest(reference(),A),/private and unlinked/);
}));
