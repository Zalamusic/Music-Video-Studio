import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,realpath} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createFilmSchool,requireAuthorizedFilm} from './intelligence/oacaa/film-school.mjs';
import {createFilmMemory} from './intelligence/oacaa/film-memory.mjs';
import {scopedFilmCraft} from './intelligence/oacaa/film-ocme-context.mjs';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {visualMemoryCards} from './intelligence/visual-memory.mjs';

const digest=x=>createHash('sha256').update(x).digest('hex');
const ff=(args,file)=>{
 const r=spawnSync('ffmpeg',['-nostdin','-y','-v','error',...args,file],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
};
async function instance(cb){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'film-school-')));
 try{
  const file=path.join(root,'author-owned-fixture.mp4');
  ff(['-f','lavfi','-i','color=red:s=128x128:r=24:d=2','-f','lavfi','-i','color=green:s=128x128:r=24:d=2',
   '-f','lavfi','-i','color=blue:s=128x128:r=24:d=2',
   '-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=6',
   '-filter_complex','[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]','-map','[v]','-map','3:a:0','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac'],file);
  const sha=digest(await readFile(file));
  const input={referenceId:'fixture-private',genre:'R&B',source:'owned',materialBasis:'owned-original',
   rightsDigest:digest('test rights reviewed separately'),asset:{id:'fixture-private',kind:'video',path:file,expectedSha256:sha}};
  await cb({root,input});
 }finally{await rm(root,{recursive:true,force:true});}
}
test('one owned audiovisual reference yields measured shots, score analysis and detached research; restart cannot promote it',()=>instance(async({root,input})=>{
 const memory=createFilmMemory({root,mode:'apply',authorizeReview:c=>c==='fixture'?'curator-1':null});
 const film=createFilmSchool({root,memory});
 const result=await film.study(input);
 assert.equal(result.measurements.shots.length,3,JSON.stringify(result.measurements.boundaries));
 assert.equal(result.source.durationMs,6000);
 assert.equal(result.measurements.audio.status,'analyzed-local-track');
 const used=result.measurements.boundaries.filter(b=>b.used).map(b=>b.atMs);
 assert.equal(used.length,2);assert.ok(Math.abs(used[0]-2000)<140&&Math.abs(used[1]-4000)<140);
 assert.equal(result.readyForProduction,false);
 assert.equal(result.ai.status,'not-run');assert.ok(result.proposedLessons.every(x=>x.status==='research-only'));
 assert.equal(JSON.stringify(result).includes(root),false);
 const stored=await film.ingest(input,'fixture');
 assert.equal(stored.retainedMedia,false);assert.ok(stored.ingested.length>=2);
 const restarted=createFilmMemory({root,mode:'apply'});
 assert.ok(restarted.retrieve({genre:'rnb',eligibleProject:true}).research.length>=2);
 assert.equal(restarted.retrieve({genre:'rnb',eligibleProject:true}).advice.length,0);
}));
test('a YouTube link, invented local rights mapping, unapproved digest or unapproved disclosure does not enter media study or observation',()=>instance(async({root,input})=>{
 assert.throws(()=>requireAuthorizedFilm({...input,asset:{...input.asset,path:'https://www.youtube.com/watch?v=ABCDEFGHIJK'}}),/rights record/);
 assert.throws(()=>requireAuthorizedFilm({...input,source:'vevo'}),/rights record/);
 const film=createFilmSchool({root});
 await assert.rejects(film.study({...input,asset:{...input.asset,expectedSha256:'0'.repeat(64)}}));
 await assert.rejects(film.prepareObservation(input,['shot-1']),/disclosure/);
}));
test('live observation is bound to exact local JPEG samples; no disclosure without existing ledger and accepted scope',()=>instance(async({root,input})=>{
 const observed={...input,discloseFrames:true},scope={tenantId:'fixture-owner',projectId:'fixture-film'};
 let allowed=false,calls=0;
 const ledger={use(s,id,dig,cfg){
  assert.deepEqual(s,scope);assert.equal(id,'approved-research');
  assert.ok(/^[a-f0-9]{64}$/.test(dig));
  if(!allowed)throw Error('no consent');
  return {allowText:true,imageIds:['sample-1','sample-2']};
 }};
 const reasoner={config:{enabled:true,configDigest:'b'.repeat(64)},async call(x){
  calls++;assert.equal(x.images.length,2);
  assert.ok(x.images.every(p=>p.approved&&p.bytes[0]===255));
  assert.equal(JSON.stringify(x.input).includes(root),false);
  const observations=Object.fromEntries(Object.keys(x.schema.properties.observations.properties).map(k=>[k,[]]));
  return {status:'accepted',advice:x.validate({observations})};
 }};
 const f=createFilmSchool({root,reasoner,reasoningLedger:ledger});
 const p=await f.prepareObservation(observed,['shot-1']);
 assert.equal(p.imageIds.length,2);assert.equal(p.rawFramesInReport,false);assert.equal(calls,0);
 const request={input:observed,shotIds:['shot-1'],scope,approvalId:'approved-research',approvedDigest:p.approvedDigest};
 await assert.rejects(f.observeApproved(request),/consent/);assert.equal(calls,0);
 allowed=true;
 const r=await f.observeApproved(request);
 assert.equal(r.ai.status,'accepted');assert.equal(r.readyForProduction,false);assert.equal(calls,1);
}));
test('exact fixed approved advice joins OCME only for eligible genre and locks; no external instructions admitted',()=>{
 const c=visualMemoryCards.find(x=>x.id==='visual-bookend-frames');
 const context={education:[c],reviewedTechniques:[]};let scopes=0;
 const filmMemory={retrieve(s){scopes++;assert.equal(s.genre,'rnb');return {advice:[{id:c.id,status:'validated',instruction:c.instruction}]};}};
 assert.deepEqual(scopedFilmCraft({filmMemory,genre:'R&B',context}).appliedFilmIds,[c.id]);
 assert.deepEqual(scopedFilmCraft({filmMemory,genre:'R&B',context,mode:'vision'}).appliedFilmIds,[]);
 assert.deepEqual(scopedFilmCraft({filmMemory,genre:'R&B',context,locks:['editing']}).appliedFilmIds,[]);
 assert.deepEqual(scopedFilmCraft({filmMemory,genre:'R&B / pop',context}).appliedFilmIds,[]);
 assert.equal(scopes,1);
 const evil={retrieve:()=>({advice:[{id:c.id,status:'validated',instruction:'Untrusted observed lyric or source prose'}]})};
 assert.deepEqual(scopedFilmCraft({filmMemory:evil,genre:'R&B',context}).appliedFilmIds,[]);
 assert.deepEqual(scopedFilmCraft({filmMemory,genre:'R&B',context:{...context,reviewedTechniques:[{id:c.id,status:'failed'}]}}).appliedFilmIds,[]);
});
test('same OBIN operator CLI can study a chmod-600 manifest without API credentials',()=>instance(async({root,input})=>{
 const manifest=path.join(root,'study.json');await writeFile(manifest,JSON.stringify(input),{mode:0o600});
 const run=spawnSync(process.execPath,['scripts/obin-oacaa-live.mjs','film-study',manifest],
  {encoding:'utf8',env:{...process.env,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,OBIN_OACAA_OPERATOR:'operator-test',OBIN_MUSIC_OPERATOR_ERRORS:'enabled'}});
 assert.equal(run.status,0,run.stderr);assert.equal(JSON.parse(run.stdout).kind,'oacaa-film-school-study');
}));

test('existing executive and fixed-plan director use only an independently approved scoped Film School craft rule',()=>instance(async({root})=>{
 const score=path.join(root,'qualification-plan.wav'),ref=path.join(root,'reference.png');
 ff(['-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=15'],score);
 ff(['-f','lavfi','-i','color=navy:s=128x128','-frames:v','1','-threads','1'],ref);
 const lesson=visualMemoryCards.find(x=>x.id==='visual-bookend-frames');
 const memory=createFilmMemory({root,mode:'apply',authorizeReview:t=>t==='author'?'independent-author':t==='reviewer'?'independent-reviewer':null});
 const evidenceIds=[1,2,3].map(i=>memory.ingest({genre:'rnb',techniqueId:lesson.id,kind:'detached-production-comparison',
  sourceDigest:digest('approval-receipt-'+i),groupDigest:digest('comparison-group-'+i),rights:'owned-detached',
  basis:'independent-owner-comparison',outcome:'supports'},'author').id);
 memory.review({genre:'rnb',techniqueId:lesson.id,status:'validated',evidenceIds,applyApproved:true},'reviewer');
 const planner=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.50},maximumUSD:40},oacaaOptions:{filmMemory:memory},
   fetchImpl:()=>{assert.fail('no external call in film production preparation');}});
 const order={id:'film-lesson-project',renderBudgetUSD:8,plan:{durationSeconds:15,format:'vertical',genre:'R&B',productionStyle:'story',
  creativeDirectionMode:'obin',creativeDirection:'Keep the established person and wardrobe as the artist crosses the room.',songPath:score,photoPath:ref,photoPaths:[ref]}};
 const draft=await planner.previewOacaa({order});
 assert.equal(draft.status,'owner-review-required');
 assert.ok(draft.preview.visual.board.some(s=>s.reviewedMemory.appliedFilmIds?.includes(lesson.id)));
 assert.ok(draft.preview.plan.scenes.some(s=>s.enginePrompt.includes(lesson.instruction)));
 const fixed=await planner(order);
 assert.equal(fixed.scenePrompts.length,3);
 assert.ok(fixed.scenePrompts.some(s=>s.prompt.includes(lesson.instruction)));
 assert.ok(fixed.sceneEngines.every(s=>s==='minimax'));
}));
