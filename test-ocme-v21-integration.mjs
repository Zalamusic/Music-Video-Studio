import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPilotOrchestrator} from './cutloopz-pilot-orchestrator.mjs';
import {createOcme} from './intelligence/ocme.mjs';

const privateTemp=async fn=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'obin-stage-v21-')));
 try{return await fn(root);}finally{rmSync(root,{recursive:true,force:true});}
};
const clip=(number,blocking)=>({number,startSeconds:(number-1)*5,durationSeconds:5,intelligence:{blocking}});
const base='Keep the brass lamp and the performer’s expression. Do not replay the entrance.  ';
const context={engine:'minimax',format:'vertical',authorization:'collaborative',singing:false,brief:'Maintain the look.',shotText:base};
const job={durationSeconds:10,clips:[clip(1,{body:'CROSS-SHOT-PRIVATE-PROSE. Keep the same wardrobe.'}),clip(2,{carryAction:true,body:base})]};
function manage(root,...args){
 const run=spawnSync(process.execPath,['scripts/ocme-manage.mjs',...args],{encoding:'utf8',env:{...process.env,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root}});
 if(run.error)throw run.error; return run;
}
test('owner preview builds approved context without leaking neighboring prose or altering the base',()=>privateTemp(root=>{
 const file=join(root,'preview.json');
 writeFileSync(file,JSON.stringify({basePrompt:base,context,job,shotIndex:1}));
 const r=manage(root,'preview',file);
 assert.equal(r.status,0,r.stderr);
 const report=JSON.parse(r.stdout);
 assert.ok(report.contextualContinuity);
 assert.ok(report.prompt.startsWith(base+'\n\n'));
 assert.match(report.prompt,/preceding approved end state/);
 assert.doesNotMatch(report.prompt,/CROSS-SHOT-PRIVATE-PROSE/);
 assert.equal(report.production.shots.length,2);
}));
test('existing production orchestrator sends contextual notes only to a local fixture adapter in apply mode',()=>privateTemp(async root=>{
 const shots=['The lead enters in an existing coat.',base];
 for(const mode of ['off','shadow','apply']){
  const prompts=[];
  const ocme=createOcme({root,mode});
  const p=createPilotOrchestrator({baseDir:root,ocme,pricingVerified:true,enginePrices:{minimax:.5},
   adapter:{submit:async q=>{prompts.push(q.creativePrompt);return {id:'internal-fixture',status:'queued'};},status:async()=>({status:'ready'})}});
  const j=await p.create({durationSeconds:10,approved:true,photoPath:'/fixture/ref.png',songPath:'/fixture/track.wav',
   maximumEstimatedUSD:1,format:'vertical',ocmeIntentMode:'collaborative',sceneEngines:['minimax','minimax'],
   scenePrompts:shots.map((prompt,i)=>({startSeconds:i*5,prompt})),
   sceneIntelligence:shots.map((body,i)=>({blocking:{body,carryAction:i===1},cinematography:{singing:false,size:'MS',angle:'eye-level',movement:'static',lens:50,continuity:Object.fromEntries(['identity','wardrobe','environment','props','actionProgress','screenDirection','lighting'].map(k=>[k,'preserve']))}}))});
  await p.advance(j.id);
  await p.advance(j.id);
  const state=await p.advance(j.id);
  assert.equal(prompts.length,2);
  assert.equal(prompts[1].includes('preceding approved end state'),mode==='apply');
  if(mode==='off')assert.equal(state.clips[1].ocme,undefined);
  else assert.equal(state.clips[1].ocme.contextualContinuity,true);
 }
}));
test('Node operator import enforces the Python manifest and remains quarantine-only across reopen',()=>privateTemp(root=>{
 const build=spawnSync('python3',['-B','-c', 'import json; from obin.test_ocme_research_contract import BASE, REVIEW; print(json.dumps([BASE,REVIEW]))'],{encoding:'utf8'});
 assert.equal(build.status,0,build.stderr);
 const [original,manifest]=JSON.parse(build.stdout);
 const ex=join(root,'research.json'),reviews=join(root,'reviews.json');
 writeFileSync(ex,JSON.stringify(original));writeFileSync(reviews,JSON.stringify({version:1,reviews:[]}));
 assert.notEqual(manage(root,'import-research',ex).status,0);
 assert.equal(JSON.parse(manage(root,'import-research',ex,reviews).stdout).researchCandidatesImported,0);
 writeFileSync(reviews,JSON.stringify(manifest));
 const accepted=manage(root,'import-research',ex,reviews);
 assert.equal(accepted.status,0,accepted.stderr);
 assert.equal(JSON.parse(accepted.stdout).researchCandidatesImported,1);
 assert.equal(JSON.parse(manage(root,'import-research',ex,reviews).stdout).researchCandidatesImported,0);
 assert.equal(JSON.parse(manage(root,'status').stdout).researchCandidates,1);
 const memory=createOcme({root,mode:'apply'});
 assert.doesNotMatch(memory.considerV2(base,context).prompt,/SECRET|same action phase/);
}));
