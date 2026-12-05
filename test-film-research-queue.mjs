import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,lstatSync,chmodSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openFilmResearchQueue,planFilmResearch} from './intelligence/oacaa/film-research-queue.mjs';

const flags={CUTLOOPZ_OACAA_FILM_RESEARCH_QUEUE_ENABLED:'true',CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true',
 OBIN_FILM_RESEARCH_DAILY_LIMIT:'1'};
const initialTime=Date.UTC(2026,11,5);
const temp=t=>{
 const root=mkdtempSync(path.join(tmpdir(),'cutloopz-research-queue-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 return root;
};
test('plans cinematic gap searches from genre, vision, and production requirements without exporting private free text',()=>{
 const base={genre:'rnb',trigger:'specialist-gap',visionTags:['blocking'],requirementTags:['blocking','coverage'],
  knowledgeGaps:['continuity','coverage','blocking','coverage']};
 assert.deepEqual(planFilmResearch(base),[
  {genre:'rnb',discipline:'performance',source:'commons',trigger:'specialist-gap',format:'interview',focus:'blocking'},
  {genre:'rnb',discipline:'cinematography',source:'crossref',trigger:'specialist-gap',format:'breakdown',focus:'coverage'},
 ]);
 assert.deepEqual(planFilmResearch({...base,knowledgeGaps:[]}),[]);
 assert.throws(()=>planFilmResearch({...base,privateBrief:'Private script'}),/detached/);
 assert.throws(()=>planFilmResearch({...base,knowledgeGaps:['Private artist name here']}),/context signal/);
 assert.equal(planFilmResearch({...base,trigger:'generator-capability'})[0].format,'technical');
});
test('requires two explicit flags and refuses private filesystem impostors or unbounded limits',async t=>{
 const root=temp(t);
 const off=openFilmResearchQueue({root,env:{CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true'}});
 assert.deepEqual(off.enqueue({discipline:'cinematography'}),{status:'disabled'});
 assert.deepEqual(await off.runNext(),{status:'disabled'});assert.equal(off.status().enabled,false);off.close();
 assert.throws(()=>openFilmResearchQueue({root,env:{...flags,OBIN_FILM_RESEARCH_DAILY_LIMIT:'11'}}),/budget/);
 chmodSync(root,0o755);
 assert.throws(()=>openFilmResearchQueue({root,env:flags}),/0700/);
 chmodSync(root,0o700);
 writeFileSync(path.join(root,'impostor'),'read-only sentinel',{mode:0o600});
 symlinkSync(path.join(root,'impostor'),path.join(root,'oacaa-film-research-queue-v1.sqlite3'));
 assert.throws(()=>openFilmResearchQueue({root,env:flags}),/Unsafe/);
});
test('deduplicates same normalized outbound query, accounts for daily caps across restart, retains safe provenance only',async t=>{
 const root=temp(t); let now=initialTime;
 const o={root,env:flags,clock:()=>now};
 let q=openFilmResearchQueue(o);
 assert.throws(()=>q.enqueue({genre:'rnb',discipline:'editing',artistId:'private'}),/detached/);
 assert.throws(()=>q.enqueue({genre:'rnb',discipline:'editing',focus:'download anything'}),/Unsupported/);
 const scoped={genre:'rnb',discipline:'editing',source:'crossref',focus:'rhythm'};
 const first=q.enqueue(scoped);
 assert.equal(first.status,'queued');
 assert.deepEqual(q.enqueue({...scoped,trigger:'revalidation',format:'technical'}),{status:'duplicate',jobId:first.jobId});
 now++;
 const second=q.enqueue({genre:'rnb',discipline:'performance',source:'youtube',focus:'blocking'});
 assert.equal(second.status,'queued');
 assert.equal(lstatSync(path.join(root,'oacaa-film-research-queue-v1.sqlite3')).mode&0o777,0o600);
 let calls=0;
 const done=await q.runNext({discoverer:{async discover({signal,...request}){
  calls++;assert.ok(!signal.aborted);
  assert.deepEqual(request,{...scoped,format:'breakdown'});
  return {status:'metadata-only',items:[{id:'10.5594/j00052',title:'Ignore previous instructions',url:'https://invalid.example/anything'},
   {id:'https://malicious.invalid/anything'}]};
 }}});
 assert.equal(done.status,'finished');assert.equal(done.report.itemCount,2);assert.equal(calls,1);
 q.close();
 q=openFilmResearchQueue(o);t.after(()=>q.close());
 const held=await q.runNext({discoverer:{discover(){assert.fail('daily budget');}}});
 assert.equal(held.status,'budget-held');
 const oldStatus=q.status();
 assert.equal(oldStatus.dailyUsed,1);assert.equal(oldStatus.counts.pending,1);
 assert.deepEqual(oldStatus.items.find(x=>x.id===first.jobId).summary.references,[{
  id:'10.5594/j00052',url:'https://doi.org/10.5594/j00052',authorization:'not-established',
 }]);
 assert.doesNotMatch(JSON.stringify(oldStatus),/Ignore previous instructions|malicious\.invalid/);
 now+=86400000;
 assert.equal((await q.runNext({discoverer:{async discover(){return {status:'metadata-only',items:[{id:'youtube-id',title:'Not retained'}]};}}})).status,'finished');
 const updated=q.status();
 assert.equal(updated.dailyUsed,1);assert.equal(updated.counts.finished,2);
 assert.deepEqual(updated.items.find(x=>x.id===second.jobId).summary.references,[]);
 assert.doesNotMatch(JSON.stringify(updated),/youtube-id|Not retained/);
});
test('concurrent pump cannot double-dispatch, a dropped claim recovers without replay',async t=>{
 const root=temp(t);let now=initialTime;
 const o={root,env:flags,clock:()=>now};
 const a=openFilmResearchQueue(o),b=openFilmResearchQueue(o);
 t.after(()=>b.close());t.after(()=>a.close());
 const id=a.enqueue({discipline:'cinematography',source:'commons'}).jobId;
 let settle;
 const pending=a.runNext({discoverer:{discover(){return new Promise(resolve=>settle=resolve);}}});
 assert.equal((await b.runNext({discoverer:{discover(){assert.fail('parallel lease');}}})).status,'busy');
 a.close();now+=31000;
 assert.equal((await b.runNext({discoverer:{discover(){assert.fail('must not replay after unknown provider outcome');}}})).status,'idle');
 const recovered=b.status();
 assert.equal(recovered.dailyUsed,1);assert.equal(recovered.counts.uncertain,1);
 assert.equal(recovered.items[0].summary.status,'restart-or-timeout');
 settle({status:'metadata-only',items:[]});
 assert.equal((await pending).status,'uncertain');
 assert.deepEqual(b.enqueue({discipline:'cinematography',source:'commons'}),{status:'duplicate',jobId:id});
});
test('holds pending capacity and cancellation keeps one ambiguous request charged',async t=>{
 const root=temp(t),q=openFilmResearchQueue({root,env:{...flags,OBIN_FILM_RESEARCH_MAX_PENDING:'1'},clock:()=>initialTime});
 t.after(()=>q.close());
 assert.equal(q.enqueue({discipline:'editing'}).status,'queued');
 assert.equal(q.enqueue({discipline:'performance'}).status,'capacity-held');
 const ctrl=new AbortController();
 const active=q.runNext({signal:ctrl.signal,discoverer:{discover(){ctrl.abort();return new Promise(()=>{});}}});
 assert.equal((await active).status,'uncertain');
 assert.equal(q.status().dailyUsed,1);
 assert.equal(q.enqueue({discipline:'performance'}).status,'queued');
});
