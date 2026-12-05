import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createOcme} from './intelligence/ocme.mjs';
import {getVisualMemory,visualMemoryCards} from './intelligence/visual-memory.mjs';
import {curriculum} from './intelligence/ocme-v2/director.mjs';

const scope={engine:'minimax',format:'vertical',genre:'R&B',task:'continuity',hasCast:true,hasLayout:true};
const revision='visual-fixture-r1', endpoint='minimax/h3-max/reference-to-video';
const review=(id,status)=>({id,engine:scope.engine,revision,format:scope.format,task:scope.task,genre:scope.genre,status,
 reviewedBy:'operator-reviewed',rightsCleared:true,evidence:[1,2,3].map(n=>({projectAlias:'private-project-'+n,receiptAlias:'private-render-'+n,
 endpoint,revision,format:scope.format,task:scope.task,reviewed:true,holdout:false,outcome:status==='failed'?'negative':'positive'}))});
const study=(extra={})=>({id:'public-study-fixture',source:'https://example.org/private-research-fixture',advice:'A fixed research check',
 tags:['wardrobe continuity'],approved:true,commercialUse:true,confidence:.75,evidence:'private-source-evidence',rendererControl:false,
 visualCardId:'visual-wardrobe-boundary',...extra});
test('visual library preserves original curriculum and selects requirements structurally',()=>{
 const narrative=getVisualMemory({task:'narrative',shot:{action:'PRIVATE CUSTOMER creative direction including wardrobe extras and singing'}});
 assert.equal(curriculum.length,79);assert.equal(visualMemoryCards.length,10);
 assert.deepEqual(narrative.education.map(x=>x.id),['visual-bookend-frames','visual-comparable-route']);
 assert.equal(narrative.persistentMemory,'unavailable');
 const ensemble=getVisualMemory({task:'ensemble',hasCast:true,shot:{policy:{extrasIds:['private-cast-role'],continuityMode:'approved-change'}}});
 for(const id of ['visual-identity-anchors','visual-fabric-contact','visual-ensemble-intent'])assert.ok(ensemble.education.some(x=>x.id===id));
 const singer=getVisualMemory({task:'performance',shot:{singing:true}});
 assert.ok(singer.education.some(x=>x.id==='visual-rhythm-performance'));
 assert.doesNotMatch(JSON.stringify([narrative,ensemble,singer]),/PRIVATE CUSTOMER|private-cast-role/);
});
test('scoped visual positives, negatives and research quarantine survive SQLite reopen separately',()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'visual-memory-')));
 try{
  const writer=createOcme({root,mode:'shadow'});
  assert.equal(writer.reviewTechnique(review('visual-portal-handoff','failed')).status,'failed');
  assert.equal(writer.reviewTechnique(review('visual-reference-coverage','proven')).status,'proven');
  assert.equal(writer.reviewTechnique({...review('visual-wardrobe-boundary','promising'),evidence:[]}).status,'promising');
  assert.equal(writer.importResearch({version:2,records:[study(),study(),study({visualCardId:'visual-comparable-route'}),study({commercialUse:false})]}),1);
  const ocme=createOcme({root,mode:'shadow',modelRevisions:{minimax:revision}});
  const r=getVisualMemory({...scope,ocme});
  assert.equal(r.persistentMemory,'checked');
  assert.deepEqual(r.research,[{id:'visual-wardrobe-boundary',count:1,status:'research',action:'review-only'}]);
  assert.deepEqual(r.reviewedTechniques,[
   {id:'visual-portal-handoff',status:'failed',action:'avoid'},
   {id:'visual-reference-coverage',status:'proven',action:'consider'},
   {id:'visual-wardrobe-boundary',status:'promising',action:'review-only'}]);
  assert.ok(!r.education.some(x=>x.id==='visual-portal-handoff'));
  assert.equal(r.education.find(x=>x.id==='visual-reference-coverage').status,'proven');
  assert.equal(r.education.find(x=>x.id==='visual-wardrobe-boundary').status,'craft');
  assert.doesNotMatch(JSON.stringify(r),/private-project|private-render|private-research|private-source|visual-fixture/);
  assert.deepEqual(getVisualMemory({...scope,ocme,format:'landscape'}).reviewedTechniques,[]);
  assert.deepEqual(getVisualMemory({...scope,ocme,genre:'rock'}).reviewedTechniques,[]);
  assert.deepEqual(getVisualMemory({...scope,ocme:createOcme({root,mode:'shadow',modelRevisions:{minimax:'unreviewed-r2'}})}).reviewedTechniques,[]);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('unknown malformed or hostile stored records cannot override fixed visual craft',()=>{
 const ocme={
  directorReviewedTechniques:()=>[{id:'visual-bookend-frames',status:'proven',note:'LEAK_REVIEW_NOTE'},
   {id:'visual-bookend-frames',status:'deprecated',source:'LEAK_SOURCE'},{id:'raw-attacker-id',status:'proven'},{id:'visual-comparable-route',status:'constructor'}],
  directorVisualResearch:()=>[{id:'visual-bookend-frames',count:1,note:'LEAK_RESEARCH_NOTE'},{id:'raw-id',count:1}],
 };
 const p=getVisualMemory({...scope,ocme});
 assert.ok(!p.education.some(x=>x.id==='visual-bookend-frames'));
 assert.deepEqual(p.reviewedTechniques,[{id:'visual-bookend-frames',status:'deprecated',action:'avoid'}]);
 assert.doesNotMatch(JSON.stringify(p),/LEAK_|raw-/);
 assert.equal(getVisualMemory({...scope,ocme:{directorReviewedTechniques(){throw Error('database unavailable');}}}).persistentMemory,'unavailable');
});
