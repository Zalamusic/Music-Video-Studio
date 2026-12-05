import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {filmResearchIntent,startFilmResearchRuntime} from './intelligence/oacaa/film-research-runtime.mjs';
import {createCustomerWorker} from './customer-worker.mjs';

test('production research decisions accept only generic vocabulary and respect artist-led mode',()=>{
 const intent=filmResearchIntent({genre:'R&B',trigger:'repeated-quality-failure',issues:['footage-continuity-failed'],creativeBrief:'PRIVATE'},
  );
 assert.deepEqual(intent,{genre:'rnb',discipline:'spatial-continuity',focus:'continuity',trigger:'repeated-quality-failure',format:'technical',source:'crossref'});
 assert.equal(filmResearchIntent({genre:'R&B',trigger:'knowledge-gap',preferences:'vision'}),null);
 assert.equal(filmResearchIntent({trigger:'revalidation',issues:['malicious unrelated direction']}),null);
 assert.equal(filmResearchIntent({genre:'not a genre',productionStyle:'performance',title:'private title'}).genre,'general');
});

test('queued app research runs away from customer request and is not replayed across a restart',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'obin-film-runtime-'));
 let runtime,calls=0;
 try{
  const env={CUTLOOPZ_OACAA_FILM_RESEARCH_QUEUE_ENABLED:'true',CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true'};
  const discoverer={async discover(q){calls++;assert.equal(q.genre,'rnb');return {status:'no-results',items:[],mediaAccessAuthorized:false};}};
  assert.equal(startFilmResearchRuntime({root,env:{}}),null);
  runtime=startFilmResearchRuntime({root,env,intervalMs:120000,discoverer});
  const gap={genre:'R&B',trigger:'specialist-gap',issues:['background-role-lacks-approved-independent-direction']};
  assert.equal(runtime.enqueueFor(gap).status,'queued');assert.equal(calls,0);
  assert.equal(runtime.enqueueFor(gap).status,'duplicate');
  await runtime.check();assert.equal(calls,1);
  await runtime.close();runtime=startFilmResearchRuntime({root,env,intervalMs:120000,discoverer});
  assert.equal(runtime.enqueueFor(gap).status,'duplicate');await runtime.check();assert.equal(calls,1);
 }finally{await runtime?.close();await rm(root,{recursive:true,force:true});}
});

test('existing worker requests generic research only after a matched corrected shot is rejected again; never grants retry authority',async()=>{
 let hits=[],review=0,tries=0;
 const order={id:'order',userId:'artist',jobId:'j'},clip={number:1,pilotId:'receipt'};
 const worker=createCustomerWorker({orders:{nextWork:()=>order,review:()=>review++},
  enabled:()=>true,eligible:()=>true,coordinator:{read:async()=>({status:'ready',clips:[clip],ocmeGenre:'R&B'}),
   retryRejected:async()=>{tries++;throw Error('already held');}},
  assemble:async()=>{throw Object.assign(Error('private defect prose'),{code:'OBIN_SCENE_REJECTED',scene:1,pilotId:'receipt',issues:['private defect prose']});},
  filmResearchSignal:s=>hits.push(s)});
 assert.equal((await worker.runOnce()).state,'needs-review');
 assert.equal(hits.length,0);
 clip.retryHistory=[{pilotId:'previous-receipt'}];
 assert.equal((await worker.runOnce()).state,'needs-review');
 assert.deepEqual(hits,[{genre:'R&B',trigger:'repeated-quality-failure',issues:['footage-continuity-failed']}]);
 assert.equal(review,2);assert.equal(tries,2);
});
