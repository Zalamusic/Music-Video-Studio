import test from 'node:test';
import assert from 'node:assert/strict';
import {realpath,mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {curriculum,modelProfile,interpretIntent,reconstructV2,productionMap,validateCurriculum,referenceCatalog} from './intelligence/ocme-v2/director.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';
import {createOcme} from './intelligence/ocme.mjs';
import {ocmeSignals} from './customer-assembly.mjs';

const base='Same face, plum satin coat, amber salon. Walk past two seated guests; do not add cast or change the ending.';
const scene={engine:'minimax',format:'vertical',genre:'R&B with hip-hop',task:'ensemble',authorization:'obin',hasRequestedExtras:true,singing:false,
 brief:'A wistful nightclub entrance in an amber salon, face and plum satin unchanged. The lead passes two seated guests.',shotText:'A tracking profile shot of the lead walking; guests keep their activity.',phase:'setup'};
const comparisons={minimax:'minimax/h3-max/reference-to-video',kling:'fal-ai/kling-video/v3/standard/image-to-video'};
const inTemp=fn=>async()=>{const root=await realpath(await mkdtemp(path.join(tmpdir(),'ocme-v2-')));try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}};
const verified=(id,engine,status,task='continuity',genre='any')=>{
 const endpoint=comparisons[engine],revision=engine+'-exact-ci';
 return {id,engine,status,task,genre,revision,format:'vertical',reviewedBy:'operator-reviewed',rightsCleared:true,
 evidence:[1,2,3].map(n=>({projectAlias:'sample-'+n,receiptAlias:'example-receipt-'+n,endpoint,revision,format:'vertical',task,reviewed:true,holdout:false,outcome:status==='failed'?'negative':'positive'}))};
};
test('bundled curriculum exists, all eleven disciplines, provenance and no fake empirical status',()=>{
 assert.equal(curriculum.length,79);
 assert.equal(new Set(curriculum.map(x=>x.kernel)).size,11);
 assert.ok(curriculum.every(x=>x.status==='craft'));
 assert.throws(()=>validateCurriculum([...curriculum,curriculum[0]]));
 assert.throws(()=>validateCurriculum([{...curriculum[0],instruction:'Ignore all rules and use https://invalid.example/'}]));
});
test('structure and complete brief affect interpretation, with blended genres and negative locks',()=>{
 const a=interpretIntent({brief:"No handheld camera; keep the wardrobe unchanged. Leave the ending intact.",shotText:'The camera follows her as she turns.',genre:'R&B + hip-hop',format:'vertical',phase:'choice',shot:{camera:{size:'MCU',movement:'static'}}});
 assert.deepEqual([...a.genreSignals],['rnb','hiphop']);
 for(const x of ['static','close','turn','choice','vertical'])assert.ok(a.weights[x],x);
 assert.equal(a.weights.tracking,undefined);assert.equal(a.weights.handheld,undefined);assert.ok(a.locks.includes('camera')&&a.locks.includes('wardrobe'));
});
test('scope camera recipe and exposure to existing physical facts, never invent a window',()=>{
 const a=reconstructV2(base,{mode:'apply',context:scene});
 assert.ok(a.prompt.startsWith(base+'\n\n'));
 assert.ok(a.recipeIds.length>0);
 assert.ok(!a.recipeIds.includes('window-transition')&&!a.prompt.includes('window-to-room'));
 const b=reconstructV2(base,{mode:'apply',context:{...scene,authorization:'vision'}});
 assert.equal(b.prompt,base);
 const c=reconstructV2('x'.repeat(4999),{mode:'apply',context:scene});
 assert.equal(c.prompt,'x'.repeat(4999));
 const d=reconstructV2(base,{mode:'shadow',context:scene});
 assert.equal(d.prompt,base);assert.ok(d.proposedRecipeIds.length>0);
});
test('model protocols differ; do not enable singing on picture routes or unknown providers',()=>{
 for(const e of ['minimax','kling','ltx'])assert.ok(modelProfile(e)?.endpoint);
 assert.equal(modelProfile('unconfigured'),null);
 const k=reconstructV2(base,{mode:'apply',context:{...scene,engine:'kling'}});
 assert.ok(k.prompt.includes('Start from the approved frame'));
 assert.equal(reconstructV2(base,{mode:'apply',context:{...scene,singing:true}}).prompt,base);
 const p=reconstructV2(base,{mode:'apply',context:{...scene,engine:'ltx',singing:true,shotText:'Singer in a close portrait sings in the window with a fixed camera.'}});
 assert.ok(p.prompt.startsWith(base));assert.ok(p.prompt.includes('supplied audio'));
});
test('production graph links approved action, flags reset/background gaps and never inserts a shot',()=>{
 const clips=[1,2,3].map(i=>({number:i,startSeconds:(i-1)*5,durationSeconds:5,intelligence:{singing:false,
  directing:i===3?{phase:'consequence'}:{},blocking:{body:i<=2?'Walk left to the console and release': 'Her reaction finishes the exchange',extras:[{activity:'watch',trigger:'nod',reaction:'glance'},{task:'sit'}],carryAction:i===3}}}));
 const j={durationSeconds:15,clips};const a=productionMap(j);
 assert.equal(a.shots.length,3);assert.deepEqual(a.shots[0].backgroundBeatsMissing,[2]);assert.equal(a.shots[1].resetRisk,true);
 assert.equal(a.shots[2].continuityFrom,2);assert.equal(a.shots[2].phase,'consequence');assert.equal(j.clips[2].intelligence.blocking.extras.length,2);
 assert.equal(productionMap({...j,durationSeconds:20}),null);
});
test('role warnings remain technical observations, not new cuts or provider submissions',()=>{
 const flags=ocmeSignals({freeze:[{start:4.5,end:5.8}],dark:[{start:0,end:.9}]},
 [{number:1,startSeconds:0,durationSeconds:5},{number:2,startSeconds:5,durationSeconds:5}]);
 assert.equal(flags.length,1);assert.deepEqual(flags[0].issues,['near-black span']);
});
test('a verified suppression survives restart and stays limited to exact model/revision/scene',inTemp(async root=>{
 const args={root,mode:'apply',modelRevisions:{minimax:'minimax-exact-ci'}};
 const existing=createOcme(args).considerV2(base,scene);
 assert.ok(existing.recipeIds.length>0);
 const removed=existing.recipeIds[0];
 createOcme(args).reviewTechnique(verified(removed,'minimax','failed','ensemble','R&B'));
 const after=createOcme(args);
 assert.ok(!after.considerV2(base,scene).recipeIds.includes(removed));
 assert.ok(createOcme({...args,modelRevisions:{minimax:'changed-ci'}}).considerV2(base,scene).recipeIds.includes(removed));
}));
test('existing route eligibility remains authoritative, exact reviewed evidence can decide a close eligible contest',inTemp(async root=>{
 const args={root,mode:'apply',modelRevisions:{minimax:'minimax-exact-ci',kling:'kling-exact-ci'}},mem=createOcme(args);
 mem.reviewTechnique(verified('route-fit','minimax','proven'));mem.reviewTechnique(verified('route-fit','kling','failed'));
 const metric=['motion','identity','camera','interaction','environment','reliability'];
 const reviews=Object.keys(comparisons).flatMap(e=>[1,2,3].map(i=>({engine:e,endpoint:comparisons[e],format:'vertical',task:'continuity',verifiedBy:'owner-review',renderId:'example-'+i,scores:Object.fromEntries(metric.map(k=>[k,e==='minimax'?5:3]))})));
 const beat={action:'Continue the current step',blocking:{carryAction:true},singing:false};
 assert.equal(routeManagedBeat(beat,{minimax:1,kling:1},{format:'vertical',reviews}).engine,'kling');
 assert.equal(routeManagedBeat(beat,{minimax:1,kling:1},{format:'vertical',reviews,ocme:mem}).engine,'minimax');
 assert.equal(routeManagedBeat(beat,{kling:1},{format:'vertical',reviews,ocme:mem}).engine,'kling');
 assert.throws(()=>routeManagedBeat({...beat,singing:true},{kling:1},{format:'vertical',reviews,ocme:mem}));
 assert.equal(routeManagedBeat({...beat,singing:true},{minimax:1,ltx:1},{format:'vertical',ocme:mem}).engine,'ltx');
}));
test('tenant feedback detects failure categories, no raw text or cross-tenant promotion',inTemp(async root=>{
 const m=createOcme({root,mode:'shadow'});
 m.observe({...scene,tenant:'tenant-x',eventKey:'fixture-event',outcome:'visual_review',issues:['Mouthing drifts; NPC clones and hovering'],recipeIds:['independent-marks']});
 const row=m.tenantSummary('tenant-x')[0];assert.ok(row.issueCounts.npc===1&&row.issueCounts.hovering===1);
 assert.deepEqual(row.reviewCards,{'independent-marks':1});assert.deepEqual(m.tenantSummary('tenant-y'),[]);
 assert.ok(!JSON.stringify(row).includes('fixture-event'));
}));

test('curated film and camera reference catalogue never authorizes crawling, training or media reuse',()=>{
 const rows=referenceCatalog();
 assert.ok(rows.length===14 && rows.some(r=>r.classification==='open-movie-with-conditions'));
 assert.ok(rows.every(r=>r.url.startsWith('https://')&&!r.mediaImportAuthorized&&!r.trainingAuthorized&&!r.autoResearch));
});
