import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createFilmMemory} from './intelligence/oacaa/film-memory.mjs';
import {evaluateDetachedFilmStudy,FILM_AUTO_TECHNIQUE as techniqueId} from './intelligence/oacaa/film-auto-validation.mjs';

const cap=Symbol('operator-controlled-fixture'), reviewer=Symbol('separate-reviewer'), genre='rnb';
const sha=x=>createHash('sha256').update(x).digest('hex');
const opts={genre,techniqueId};
const lookup={genre,techniqueIds:[techniqueId],eligibleProject:true};
const provenance=n=>sha('proof detached source cohort '+n);
const scopePost=(memory,report,n)=>memory.assess({report,independentSourceDigest:provenance(n)},cap);
function fixture(fn){
 const root=realpathSync(mkdtempSync(path.join(tmpdir(),'film-autoclass-')));
 const create=(mode='apply')=>createFilmMemory({root,mode,authorizeReview:(c,action)=>
   c===cap&&['auto-evidence','discover','record'].includes(action)?'local-process':
   c===reviewer&&['rollback','review'].includes(action)?'privacy-reviewer':null});
 try{return fn(create,root);}finally{rmSync(root,{recursive:true,force:true});}
}
function study(n,delta=0){
 const period=500+25*n, start=140+n*35, durationMs=19200+n*800;
 const beatMs=Array.from({length:Math.floor((durationMs-start)/period)},(_,i)=>start+i*period);
 const cutBeats=beatMs.filter((_,i)=>i>0&&i<beatMs.length-1&&i%2===1);
 const boundaries=cutBeats.map((b,i)=>({atMs:b+delta+(i%2?7:-7),used:true}));
 return {kind:'oacaa-film-school-study',genre,studyDigest:sha('private study '+n),source:{
  type:'licensed-archive',durationMs,materialBasis:'licensed-source-delivery',
  sha256:sha('private artifact '+n),rightsDigest:sha('private approved rights '+n),
 },measurements:{boundaries,audio:{
   status:'analyzed-local-track',rhythm:{beatMs,tempoConfidence:.88},
   cutTiming:{beats:{matchFraction:1}}, // not trusted; the validator recalculates
 }},rawFixture:'ORIGIN_PRIVATE_UNRETAINED'};
}

test('measurement checks independently recompute cut-to-beat lifts, temporal replication and sample bounds',()=>{
 const supported=evaluateDetachedFilmStudy(study(1));
 assert.equal(supported.disposition,'supports');
 assert.equal(supported.observed,1);
 assert.ok(supported.comparativeLift>.25&&supported.splitReplication>.25);
 assert.ok(supported.confidence<=.88);
 assert.equal(evaluateDetachedFilmStudy(study(2,275)).disposition,'contradicts');
 const weak=study(1);
 weak.measurements.audio.rhythm.tempoConfidence=.59;
 assert.equal(evaluateDetachedFilmStudy(weak).disposition,'insufficient');
 const frontHeavy=study(2);
 frontHeavy.measurements.boundaries=frontHeavy.measurements.boundaries.filter(x=>x.atMs<frontHeavy.source.durationMs/2);
 assert.equal(evaluateDetachedFilmStudy(frontHeavy).disposition,'insufficient');
});
test('promotion needs three distinct rights-reviewed cohorts, persists, and stays separate from production verification',()=>fixture((make,root)=>{
 const memory=make();
 assert.throws(()=>memory.assess({report:study(1),independentSourceDigest:provenance(1)},'simulated approval'),/authorized/);
 assert.throws(()=>scopePost(memory,{...study(1),source:{...study(1).source,materialBasis:'public URL'}},1),/rights/);
 assert.equal(memory.recordDiscovery({...opts,provider:'youtube',sourceDigest:sha('provider source')},cap).classification,'discovered');
 assert.equal(memory.qualification(lookup)[0].classification,'discovered');
 assert.equal(scopePost(memory,study(1),1).classification,'inferred');
 assert.equal(scopePost(memory,study(2),1).classification,'inferred');
 const clone=study(2);
 clone.source.sha256=sha('re-encoded asset different bytes');
 assert.equal(scopePost(memory,clone,8).newEvidence,false);
 assert.equal(scopePost(memory,study(3),3).classification,'inferred');
 const qualification=scopePost(memory,study(4),4);
 assert.equal(qualification.classification,'independently-validated');
 assert.equal(qualification.evidenceCount,4);
 const restarted=make();
 const rows=restarted.qualification(lookup);
 assert.equal(rows[0].history[0].revisionId,qualification.revisionId);
 assert.equal(rows[0].history.length,4);
 assert.equal(rows[0].productionVerification,null);
 assert.equal(restarted.retrieve(lookup).advice[0].evidenceClass,'independently-validated');
 assert.equal(restarted.retrieve({...lookup,eligibleProject:false}).advice.length,0);
 assert.equal(make('shadow').retrieve(lookup).advice.length,0);
 assert.doesNotMatch(JSON.stringify(rows),/ORIGIN_PRIVATE_UNRETAINED|private fixture/);
 const file=readFileSync(path.join(root,'oacaa-film-detached-memory-v1.sqlite3'));
 [study(1).source.sha256, study(1).source.rightsDigest, provenance(1),'ORIGIN_PRIVATE_UNRETAINED','local-process']
  .forEach(opaque=>assert.equal(file.includes(opaque),false));
}));
test('contradiction quarantines automated advice; rollback is versioned and cannot be replayed into apply',()=>fixture(make=>{
 const memory=make();
 const promoted=[1,2,3].map(n=>scopePost(memory,study(n),n)).at(-1);
 assert.equal(promoted.classification,'independently-validated');
 assert.throws(()=>memory.rollback({...opts,revisionId:sha('wrong revision'),reason:'rights-changed'},reviewer),/revision changed/);
 assert.throws(()=>memory.rollback({...opts,revisionId:promoted.revisionId,reason:'rights-changed'},cap),/authorized/);
 const retired=memory.rollback({...opts,revisionId:promoted.revisionId,reason:'rights-changed'},reviewer);
 assert.equal(retired.classification,'superseded');
 assert.equal(retired.previousRevisionId,promoted.revisionId);
 assert.equal(scopePost(memory,study(6),6).classification,'superseded');
 assert.deepEqual(make().retrieve(lookup).advice,[]);
}));
test('contrary measurements and existing failed reviews hold autonomy without overwriting verified comparisons',()=>fixture(make=>{
 const memory=make();
 [1,2,3].forEach(n=>scopePost(memory,study(n),n));
 assert.equal(scopePost(memory,study(4,300),4).classification,'rejected');
 assert.deepEqual(memory.retrieve(lookup).advice,[]);
 assert.equal(memory.retrieve(lookup).contradictions[0].status,'hold-conflicting-independent-measurements');
 const evidence=Array.from({length:3},(_,i)=>memory.ingest({...opts,kind:'detached-production-comparison',
  sourceDigest:sha('manual source '+i),groupDigest:sha('manual group '+i),basis:'independent-owner-comparison',
  rights:'owned-detached',outcome:'supports'},cap).id);
 memory.review({...opts,status:'validated',evidenceIds:evidence,applyApproved:true},reviewer);
 const q=memory.qualification(lookup)[0];
 assert.equal(q.classification,'production-verified');
 assert.equal(q.productionVerification.comparisonCount,3);
 assert.equal(memory.retrieve(lookup).advice[0].evidenceClass,'production-verified');
 const failed=Array.from({length:3},(_,i)=>memory.ingest({...opts,kind:'detached-production-comparison',
  sourceDigest:sha('manual failure source '+i),groupDigest:sha('manual failure group '+i),basis:'independent-owner-comparison',
  rights:'owned-detached',outcome:'fails'},cap).id);
 memory.review({...opts,status:'failed',evidenceIds:failed,applyApproved:false},reviewer);
 assert.equal(make().qualification(lookup)[0].classification,'superseded');
 assert.deepEqual(make().retrieve(lookup).advice,[]);
}));
test('rights proofs must be matched one to one with distinct cohorts, not just counted separately',()=>fixture(make=>{
 const memory=make();
 const proof1=study(1).source.rightsDigest;
 [1,2,3].forEach(n=>scopePost(memory,study(n),1));
 const duplicateProof=n=>{const report=study(n);report.source.rightsDigest=proof1;return report;};
 scopePost(memory,duplicateProof(4),2);
 assert.equal(scopePost(memory,duplicateProof(5),3).classification,'inferred');
 assert.equal(scopePost(memory,study(6),3).classification,'independently-validated');
}));
