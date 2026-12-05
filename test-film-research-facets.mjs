import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {filmResearchIntent} from './intelligence/oacaa/film-research-runtime.mjs';
import {createFilmDiscovery} from './intelligence/oacaa/film-discovery.mjs';
import {openFilmResearchQueue,planFilmResearch} from './intelligence/oacaa/film-research-queue.mjs';

const env={CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true',CUTLOOPZ_OACAA_FILM_RESEARCH_QUEUE_ENABLED:'true'};
test('recognized subgenre and creative intent actually influence official outbound queries; original creative strings never leave',async t=>{
 const root=mkdtempSync(path.join(tmpdir(),'film-research-facets-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const intent=filmResearchIntent({genre:'R&B',subgenre:'Neo Soul',vibe:'film noir',productionStyle:'narrative',
  trigger:'repeated-quality-failure',issues:['footage-continuity-failed'],title:'private title',creativeBrief:'private secret'});
 assert.deepEqual(intent,{genre:'rnb',discipline:'spatial-continuity',focus:'continuity',trigger:'repeated-quality-failure',format:'technical',
  source:'crossref',subgenre:'neo-soul',style:'story-led',aesthetic:'noir'});
 let now=Date.now();
 const q=openFilmResearchQueue({root,env,clock:()=>now});t.after(()=>q.close());
 assert.equal(q.enqueue(intent).status,'queued');assert.equal(q.enqueue(intent).status,'duplicate');
 now++;assert.equal(q.enqueue({...intent,aesthetic:'surreal'}).status,'queued');
 await q.runNext({discoverer:createFilmDiscovery({env,fetchImpl:async url=>{
  const search=new URL(url).searchParams.get('query.bibliographic');
  assert.match(search,/neo soul.*match on action.*narrative visual storytelling.*film noir lighting/);
  assert.doesNotMatch(url,/private|secret/);
  return Response.json({status:'ok','message-type':'work-list',message:{items:[]}});
 }})});
 assert.equal(q.status().items.find(x=>x.state==='finished').summary.status,'metadata-only');
});
test('closed vocabulary distinguishes compatible subgenres, ignores briefs, and respects artist-led mode',()=>{
 const gap={genre:'Latin',subgenre:'Neo Soul',productionStyle:'look at this URL',vibe:'private neon script',
  trigger:'specialist-gap',issues:['vocal-windows-missing']};
 const intent=filmResearchIntent(gap);
 assert.equal(intent.genre,'latin');
 for(const key of ['subgenre','aesthetic','style'])assert.ok(!Object.hasOwn(intent,key));
 assert.equal(filmResearchIntent({...gap,preferences:'vision'}),null);
 assert.equal(planFilmResearch({genre:'rnb',subgenre:'neo-soul',style:'story-led',knowledgeGaps:['rhythm']})[0].subgenre,'neo-soul');
 assert.throws(()=>planFilmResearch({genre:'rock',subgenre:'neo-soul',knowledgeGaps:['motion']}),/Unsupported/);
});
test('official YouTube license filter is only a metadata preference, not media authorization',async()=>{
 const d=createFilmDiscovery({env:{...env,YOUTUBE_DATA_API_KEY:'test-publickey-mock'},fetchImpl:async url=>{
  const u=new URL(url);
  assert.equal(u.searchParams.get('videoLicense'),'creativeCommon');
  assert.match(u.searchParams.get('q'),/trap.*music video filmmaking.*intimate portrait composition/);
  return Response.json({kind:'youtube#searchListResponse',items:[]});
 }});
 const r=await d.discover({source:'youtube',genre:'hip-hop',subgenre:'trap',aesthetic:'intimate',discipline:'performance',creativeCommonsOnly:true});
 assert.equal(r.status,'metadata-only');assert.equal(r.mediaDownloaded,false);assert.equal(r.ingestionPermitted,false);
 const held=await d.discover({source:'commons',genre:'rnb',discipline:'performance',creativeCommonsOnly:true});
 assert.equal(held.status,'scope-not-allowlisted');
});
