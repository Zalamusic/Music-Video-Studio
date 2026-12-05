import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,readdir,realpath} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createOcme} from './intelligence/ocme.mjs';
import {createOacaaEvidence} from './intelligence/oacaa/evidence.mjs';
import {openOacaaStage} from './intelligence/oacaa/stage-store.mjs';
import {createOacaaExecutive} from './intelligence/oacaa/executive.mjs';
import {specialists} from './intelligence/oacaa/specialists.mjs';
const stamp={tenantId:'stage-tenant-a',projectId:'project-01',revisionId:'rev-1'};
const project={tenantId:stamp.tenantId,projectId:stamp.projectId};
const quote={prices:{minimax:.50},maximumUSD:40};
const make=(args,out)=>{const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,out],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);};
const modelRevisions={minimax:'offline-reviewed-fixture'};
async function local(callback){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'oacaa-film-')));
 try{
  const songPath=path.join(root,'score.wav'),photoPath=path.join(root,'lead.png');
  make(['-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=13'],songPath);
  make(['-f','lavfi','-i','color=c=blue:s=96x128','-frames:v','1','-threads','1'],photoPath);
  const order={id:'oacaa-fixture',renderBudgetUSD:8,plan:{songPath,photoPath,durationSeconds:13,format:'vertical',genre:'R&B',productionStyle:'story',
   creativeDirection:'Follow the approved performer in the existing location. Keep the original outfit. Do not move the camera.  '}};
  const ocme=createOcme({root,mode:'shadow',modelRevisions});
  const evidence=createOacaaEvidence({root,mode:'shadow',modelRevisions,ocme});
  const planner=(reasoning)=>createDirectProductionPlanner({root,env:{},budget:quote,ocme,oacaaOptions:{evidence,reasoning},
    fetchImpl:()=>{assert.fail('no live fetch allowed');}});
  return await callback({root,ocme,planner,order});
 }finally{await rm(root,{recursive:true,force:true});}
}
function approval(checkpoint,overrides={}){
 return {approvalId:'mock-ok',actorId:'offline-owner',expiresAt:Date.now()+90_000,
  ceilingMinor:checkpoint.ceilingMinor,revisionDigest:checkpoint.revisionDigest,...overrides};
}

test('existing planner → V33 and scoped OCME → bounded delegation → independent validation → variable timeline',()=>local(async({planner,order})=>{
 const r=await planner().previewOacaa({order});
 assert.equal(r.status,'owner-review-required');
 assert.equal(r.preview.plan.creativeBrief,order.plan.creativeDirection);
 assert.equal(r.contract.durationMs,13000);assert.equal(r.contract.soundtrack.preserve,true);
 assert.ok(new Set(r.contract.shots.map(s=>s.endMs-s.startMs)).size>1);
 assert.ok(r.preview.planningInput.music.upstreamV33.energyWindows.length);
 assert.equal(r.dispatchAllowed,false);
 assert.equal(r.providerNetworkCalls,0);
 assert.ok(r.preview.visual.board.every(s=>s.reviewedMemory.persistentMemory==='checked'&&s.reviewedMemory.evidenceOverlay));
 assert.equal(Object.keys(specialists).length,16);
 assert.ok(r.delegation.waves.some(w=>w.length>1));
 assert.ok(r.delegation.selected.includes('music')&&r.delegation.selected.includes('quality')&&r.delegation.selected.includes('storyboard'));
 assert.ok(!r.delegation.selected.includes('extras'));
 const ranks=new Map(r.delegation.waves.flatMap((w,i)=>w.map(id=>[id,i])));
 for(const [id,i] of ranks)for(const dep of specialists[id].dependsOn)if(ranks.has(dep))assert.ok(ranks.get(dep)<i);
 assert.equal(JSON.stringify(r.delegation).includes(order.plan.creativeDirection.trim()),false);
 assert.equal(r.review.evidence.renderEvaluated,false);
}));
test('trusted fixture reasoning sees evidence first; structured result cannot modify approved camera or opening reference',()=>local(async({planner,order})=>{
 let attempted=0;
 const reasoning={kind:'mock-local',propose(data){
  attempted++;
  assert.ok(data.shotEvidence.length);
  assert.equal(JSON.stringify(data).includes(order.plan.photoPath),false);
  data.draft.scenes[0].continuity.referenceIds=['unowned'];
  return {candidate:data.draft};
 }};
 const r=await planner(reasoning).previewOacaa({order,visual:{protectedShotIds:['scene-1']}});
 assert.equal(attempted,1);
 assert.equal(r.mode,'built-in-local');
 assert.ok(r.notes.includes('offline-proposal-rejected-existing-validated-draft-kept'));
 assert.deepEqual(r.contract.shots[0].referenceIds,['ref-1']);
 await assert.rejects(planner().previewOacaa({order,runRemote:true}),/Unsupported/);
 assert.throws(()=>planner({kind:'internet',propose(){}}),/offline/);
}));
test('an eligible structured mock reasoning response is imported once, then independently evaluated',()=>local(async({planner,order})=>{
 const r=await planner({kind:'mock-local',propose(data){
  data.draft.scenes[0].objective='Establish the already approved performer and location.';
  return {candidate:data.draft,specialistHints:['music']};
 }}).previewOacaa({order});
 assert.equal(r.mode,'mock-local-validated');
 assert.equal(r.preview.plan.scenes[0].objective,'Establish the already approved performer and location.');
 assert.equal(r.dispatchAllowed,false);
}));
test('checkpoint/reopen, no replay of settled clips, no dispatch, bound approval, tenant-safe reuse and tamper refusal',()=>local(async({root,planner,order})=>{
 const p=await planner().previewOacaa({order});
 assert.ok(p.contract.shots.length>1);
 let store=openOacaaStage(root);
 try{
  const checkpoint=store.checkpoint(stamp,p);assert.equal(store.checkpoint(stamp,p).revisionDigest,checkpoint.revisionDigest);
  assert.throws(()=>store.run(stamp,{approvalId:'fake'}));
  store.approve(stamp,approval(checkpoint));
  const first=store.run(stamp,{approvalId:'mock-ok',interruptAfterShot:p.contract.shots[0].id});
  assert.equal(first.status,'mock-interrupted');assert.equal(first.newMockSubmissions,1);
  store.close();store=openOacaaStage(root);
  assert.throws(()=>store.inspect({...project,tenantId:'stage-tenant-b'}));
  assert.equal(store.inspect(project).state.operations.length,1);
  const last=store.run(stamp,{approvalId:'mock-ok'});
  assert.equal(last.status,'mock-complete');
  assert.equal(last.newMockSubmissions,p.contract.shots.length-1);
  assert.equal(last.providerNetworkCalls,0);assert.equal(last.verification.renderedMediaVerified,false);
  assert.equal(store.run(stamp,{approvalId:'mock-ok'}).newMockSubmissions,0);
  assert.throws(()=>store.run(stamp,{approvalId:'different'}),/does not match/);
  const s2={...stamp,revisionId:'rev-2'};
  store.checkpoint(s2,p);
  assert.equal(store.reuse(s2,{assetId:'ref-1',sourceProjectId:stamp.projectId,sourceRevisionId:stamp.revisionId}).created,true);
  assert.throws(()=>store.run(stamp,{approvalId:'mock-ok'}),/stale/);
  for(const f of (await readdir(root)).filter(x=>/^revision-.*json$/.test(x))){
   const file=path.join(root,f);const old=JSON.parse(await readFile(file,'utf8'));old.contract.durationMs--;
   await writeFile(file,JSON.stringify(old));
  }
  assert.throws(()=>store.run(s2,{approvalId:'mock-ok'}),/digest/);
 }finally{store.close();}
}));
test('simulated provider timeout holds an armed shot; explicit mock receipt reconciliation is required to continue',()=>local(async({root,planner,order})=>{
 const p=await planner().previewOacaa({order});const shotId=p.contract.shots[0].id;
 let store=openOacaaStage(root);
 try{
  const checkpoint=store.checkpoint(stamp,p);store.approve(stamp,approval(checkpoint));
  const first=store.run(stamp,{approvalId:'mock-ok',holdShotId:shotId});
  assert.equal(first.status,'held-for-reconciliation');assert.equal(first.newMockSubmissions,1);
  const budgetBefore=store.inspect(project).state.exposedMinor;assert.ok(budgetBefore>0);
  store.close();store=openOacaaStage(root);
  assert.equal(store.run(stamp,{approvalId:'mock-ok'}).newMockSubmissions,0);
  assert.equal(store.inspect(project).state.exposedMinor,budgetBefore);
  assert.throws(()=>store.confirmMockReceipt(stamp,{shotId}),/Explicit/);
  assert.equal(store.confirmMockReceipt(stamp,{shotId,reviewedBy:'stage-reviewer'}).state,'settled');
  assert.equal(store.run(stamp,{approvalId:'mock-ok'}).newMockSubmissions,p.contract.shots.length-1);
 }finally{store.close();}
}));
test('private CLI rejects remote flags/public manifests and separates preview from explicit mock approval',()=>local(async({root,order})=>{
 const f=path.join(root,'ocaa.json');
 const op=path.join(root,'approved.json');
 const fixtureEnv={...process.env,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,OBIN_OACAA_OPERATOR:'offline-owner',OBIN_MUSIC_OPERATOR_ERRORS:'enabled',
  CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_MINIMAX_5S_USD:'.50',CUTLOOPZ_OCME_MINIMAX_REVISION:modelRevisions.minimax};
 const cli=(cmd,args=[])=>spawnSync(process.execPath,['scripts/obin-oacaa.mjs',cmd,...args],{env:fixtureEnv,encoding:'utf8'});
 const output=p=>{assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);};
 await writeFile(f,JSON.stringify({order,scope:stamp}),{mode:0o600});
 assert.notEqual(cli('checkpoint',[f,'--remote']).status,0);
 const cp=output(cli('checkpoint',[f]));assert.ok(cp.revisionDigest);
 const {actorId,...a}=approval(cp);
 await writeFile(op,JSON.stringify({scope:stamp,...a}),{mode:0o600});
 assert.equal(output(cli('approve-mock',[op])).mockOnly,true);
 assert.equal(output(cli('run-mock',[op])).status,'mock-complete');
 const pub=path.join(root,'public.json');await writeFile(pub,JSON.stringify({scope:stamp,...a}),{mode:0o644});
 assert.notEqual(cli('run-mock',[pub]).status,0);
}));

test('environment bible and different approved background directions enter the OACAA plan; missing specific direction blocks',()=>local(async({planner,order})=>{
 const base=await planner().previewOacaa({order});
 const sceneId=base.contract.shots[0].id;
 const controls={extrasIds:['reader','dancer'],scenePolicy:{[sceneId]:{extrasIds:['reader','dancer']}}};
 const author={layout:{
  rooms:[{id:'hall',bounds:[0,0,12,8],lightKey:'left-window',objects:[{id:'bench',rect:[9,6,10,7]}]}],
  cast:[{id:'reader',role:'background',purpose:'Finish reading the note',appearance:'short hair'},
   {id:'dancer',role:'background',purpose:'Keep space for a friend',appearance:'long coat'}],
  shots:[{id:sceneId,environmentId:'hall',cameraSide:'left',actors:[
   {id:'reader',start:[2,2],end:[2,2],activity:'Fold the note',phaseMs:700},
   {id:'dancer',start:[6,3],end:[7,3],activity:'Step away from the lead path',phaseMs:1600}]}]}};
 const approved=await planner().previewOacaa({order,controls,visual:author});
 assert.equal(approved.environmentBible.rooms[0].objects[0].id,'bench');
 assert.equal(approved.environmentBible.generationVerified,false);
 const extras=approved.preview.plan.scenes[0].extras;
 assert.match(extras[0].purpose,/Fold the note/);
 assert.match(extras[1].purpose,/Begin 1600 ms/);
 assert.notEqual(extras[0].purpose,extras[1].purpose);
 assert.ok(approved.delegation.selected.includes('extras'));
 assert.ok(!approved.review.issues.some(x=>x.code==='background-role-lacks-approved-independent-direction'));
 delete author.layout.shots[0].actors[1].phaseMs;
 const refused=await planner().previewOacaa({order,controls,visual:author});
 assert.equal(refused.status,'blocked');
 assert.ok(refused.review.issues.some(x=>x.code==='background-role-lacks-approved-independent-direction'));
}));

test('executive catches and repairs only an unprotected derived edit timestamp, then revalidates original inputs',()=>local(async({planner,order,ocme})=>{
 const valid=await planner().previewVisualPreproduction({order});
 const bad=structuredClone(valid);bad.plan.scenes[1].edit={...bad.plan.scenes[1].edit,atMs:bad.plan.scenes[1].edit.atMs+1};
 const executive=createOacaaExecutive({visualPreview:async()=>bad,ocme});
 const result=await executive({order});
 assert.equal(result.corrections.passes,1);
 assert.equal(result.status,'owner-review-required');
 assert.equal(result.preview.plan.scenes[1].edit.atMs,valid.plan.scenes[1].edit.atMs);
 assert.equal(bad.plan.scenes[1].edit.atMs,valid.plan.scenes[1].edit.atMs+1);
 const protectedCase=await executive({order,visual:{protectedShotIds:[bad.plan.scenes[1].id]}});
 assert.equal(protectedCase.status,'blocked-timeline-contract');
}));
