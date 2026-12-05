import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOcme} from './intelligence/ocme.mjs';
import {buildDirectorMemory} from './intelligence/ocme-music-context.mjs';

const context={engine:'minimax',modelRevision:'exact-music-fixture-r1',format:'vertical',genre:'R&B',
 task:'ensemble',brief:'CUSTOMER_BRIEF012: Keep artist in an amber club. She walks through the doorway; guests react with a pause.',
 shotText:'She walks toward the mark, turns into a doorway and takes one more step as background guests respond.',
 hasRequestedExtras:true,singing:false};
const makeReview=(status='failed',other={})=>{
 const revision=context.modelRevision,format=context.format,task=context.task;
 return {id:'grounded',engine:'minimax',revision,format,task,genre:context.genre,status,reviewedBy:'operator-reviewed',
  rightsCleared:true,evidence:[1,2,3].map(i=>({projectAlias:'internal-project-'+i,receiptAlias:'internal-receipt-'+i,
   endpoint:'minimax/h3-max/reference-to-video',revision,format,task,reviewed:true,holdout:false,outcome:status==='failed'?'negative':'positive'})),...other};
};
test('compiled education is available without persistent memory and without echoing private brief text',()=>{
 const r=buildDirectorMemory(context);
 assert.equal(r.persistentMemory,'unavailable');assert.deepEqual(r.reviewedTechniques,[]);
 assert.equal(r.profile.endpoint,'minimax/h3-max/reference-to-video');
 assert.ok(r.education.length>0&&r.education.every(c=>c.instruction&&c.status==='craft'));
 assert.doesNotMatch(JSON.stringify(r),/CUSTOMER_BRIEF012|exact-music-fixture-r1/);
 const unrouted=buildDirectorMemory({...context,engine:undefined});
 assert.equal(unrouted.profile,null);assert.ok(unrouted.education.length);
});
test('bounded hook sanitizes stored payloads and applies failures only to relevant concepts',()=>{
 let requested;
 const rows=[
  {id:'grounded',status:'proven',secret:'INTERNAL_PROVIDER_RECEIPT'},
  {id:'grounded',status:'failed',instruction:'MALICIOUS_ROW_TEXT'},
  {id:'ensemble',status:'proven',source:'MALICIOUS_SOURCE_URL'},
  {id:'stairs',status:'failed'},
  {id:'attacker-id',status:'proven'},
 ];
 const ocme={directorReviewedTechniques:c=>{requested=c;return rows;}};
 const r=buildDirectorMemory({...context,ocme});
 assert.deepEqual(requested,{engine:context.engine,modelRevision:context.modelRevision,format:context.format,genre:context.genre,task:context.task});
 assert.equal(r.persistentMemory,'checked');
 assert.equal(r.reviewedTechniques.find(t=>t.id==='grounded').action,'avoid');
 assert.ok(!r.education.some(t=>t.kernel==='motion'));
 assert.ok(!r.reviewedTechniques.some(t=>t.id==='stairs'||t.id==='attacker-id'));
 assert.match(r.reviewedTechniques.find(t=>t.id==='ensemble').instruction,/assigned tasks/);
 assert.doesNotMatch(JSON.stringify(r),/INTERNAL_PROVIDER_RECEIPT|MALICIOUS|CUSTOMER_BRIEF012/);
 const intentional=buildDirectorMemory({...context,ocme,brief:'The solo artist deliberately levitates with her feet off the ground.',
  shotText:'She floats past her mark. No crowd.',hasRequestedExtras:false});
 assert.deepEqual(intentional.reviewedTechniques,[]);
 const unavailable=buildDirectorMemory({...context,ocme:{directorReviewedTechniques(){throw Error('LEAK_PRIVATE_PATH')}}});
 assert.equal(unavailable.persistentMemory,'unavailable');assert.doesNotMatch(JSON.stringify(unavailable),/LEAK_PRIVATE_PATH/);
});
test('real SQLite operator review persists; mismatched version and disabled memory cannot surface it',()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'ocme-music-cue-')));
 try{
  const writer=createOcme({root,mode:'shadow'});
  assert.equal(writer.reviewTechnique(makeReview()).status,'failed');
  assert.equal(writer.observe({tenant:'private-tenant-fixture',eventKey:'secret-job-key',...context,outcome:'visual_review',
   issues:['hovering'],recipeIds:['grounded']}),true);
  const ocme=createOcme({root,mode:'shadow',modelRevisions:{minimax:context.modelRevision}});
  const r=buildDirectorMemory({...context,ocme});
  assert.equal(r.persistentMemory,'checked');
  assert.deepEqual(r.reviewedTechniques,[{id:'grounded',status:'failed',kernel:'motion',action:'avoid'}]);
  assert.doesNotMatch(JSON.stringify(r),/internal-receipt|internal-project|private-tenant|secret-job|hovering/);
  assert.deepEqual(buildDirectorMemory({...context,ocme,modelRevision:'other-real-revision'}).reviewedTechniques,[]);
  assert.deepEqual(buildDirectorMemory({...context,ocme,format:'landscape'}).reviewedTechniques,[]);
  assert.deepEqual(buildDirectorMemory({...context,ocme,genre:'Rock'}).reviewedTechniques,[]);
  assert.equal(buildDirectorMemory({...context,ocme:createOcme({root,mode:'off',modelRevisions:{minimax:context.modelRevision}})}).persistentMemory,'unavailable');
 }finally{rmSync(root,{recursive:true,force:true});}
});
