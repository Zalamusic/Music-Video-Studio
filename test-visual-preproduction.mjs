import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,rm,writeFile,copyFile,realpath} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createOcme} from './intelligence/ocme.mjs';
import {modelProfile} from './intelligence/ocme-v2/director.mjs';
import {rankVisualRoutes,visualMetrics} from './intelligence/visual-route.mjs';
import {diffVisualBoards} from './customer-visual-preproduction.mjs';
import {musicPlanSchema} from './intelligence/ocme-music-planning.mjs';

const budget={prices:{minimax:.5,kling:.8},maximumUSD:10};
const make=(args,output)=>{const p=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...args,output],{encoding:'utf8'});assert.equal(p.status,0,p.stderr);};
async function local(cb){
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'visual-stage-')));
 try{
  const songPath=path.join(root,'a.wav'),photoPath=path.join(root,'front.png');
  make(['-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=13'],songPath);
  make(['-f','lavfi','-i','color=c=navy:s=96x128','-frames:v','1','-threads','1'],photoPath);
  const ocme=createOcme({root,mode:'shadow',modelRevisions:{minimax:'minimax-verified-local',kling:'kling-verified-local'}});
  const planner=createDirectProductionPlanner({root,env:{},budget,ocme,fetchImpl:async()=>{assert.fail('Visual preview made a network call');}});
  const order={id:'fixture',renderBudgetUSD:5,plan:{songPath,photoPath,durationSeconds:13,format:'vertical',genre:'R&B',productionStyle:'story',
   creativeDirection:'Follow the original outfit and route through the room. Do not move the camera.  '}};
  await cb({root,planner,order});
 }finally{await rm(root,{force:true,recursive:true});}
}
test('existing planner runs real synthetic input through V33, film memory, validated prompts and private visual board',()=>local(async({planner,order})=>{
 const result=await planner.previewVisualPreproduction({order});
 assert.equal(result.dispatchAllowed,false);
 assert.equal(result.stage,'visual-preproduction-private-staging');
 assert.equal(result.plan.creativeBrief,order.plan.creativeDirection);
 assert.equal(result.visual.review.status,'owner-review-required');
 assert.equal(result.visual.review.generationAllowed,false);
 assert.ok(result.planningInput.music.upstreamV33.energyWindows.length>0);
 assert.equal(result.visual.board.at(-1).endMs,13000);
 assert.equal(result.visual.board[0].startMs,0);
 assert.ok(result.visual.board.length>1);
 assert.ok(result.visual.board.every(s=>s.camera.movement==='static'&&s.inputRevision.length===64&&s.reviewedMemory.persistentMemory==='checked'));
 assert.ok(result.plan.scenes.every(s=>s.enginePrompt.startsWith(order.plan.creativeDirection+'\n\n')));
 assert.equal(result.visual.bible.identityMeasurement,'not-run');
 assert.throws(()=>rankVisualRoutes({task:'anything',prices:{}}));
 await assert.rejects(planner.previewVisualPreproduction({order,runRemote:true}),/Invalid visual/);
}));
test('an imported director cannot change a protected structured camera or assume different approval',()=>local(async({planner,order,root})=>{
 const original=await planner.previewVisualPreproduction({order});
 const props=Object.keys(musicPlanSchema.properties.scenes.items.properties);
 const candidate={scenes:original.plan.scenes.map(s=>Object.fromEntries(props.map(k=>[k,s[k]])))};
 candidate.scenes.forEach(s=>{s.edit={transition:s.edit.transition,durationMs:s.edit.durationMs};});
 const visual={cameraByShot:{'scene-1':{size:'MCU',lens:85,angle:'eye-level',movement:'static'}},protectedShotIds:['scene-1']};
 const result=await planner.previewVisualPreproduction({order,visual,candidate});
 assert.equal(result.visual.review.status,'blocked');
 assert.ok(result.visual.review.issues.some(x=>x.code==='director-disagrees-with-approved-camera'));
 assert.ok(!result.visual.review.repairSuggestions.some(x=>x.shotId==='scene-1'));
 const copied=path.join(root,'same.png');await copyFile(order.plan.photoPath,copied);
 const duplicate=await planner.previewVisualPreproduction({order:{...order,plan:{...order.plan,photoPaths:[order.plan.photoPath,copied]}}});
 assert.ok(duplicate.visual.review.issues.some(x=>x.code==='duplicate-approved-image-content'));
}));
test('operator-only CLI writes a private SVG on a user-controlled filesystem and refuses remote options',()=>local(async({root,order})=>{
 const file=path.join(root,'stage.json');
 await writeFile(file,JSON.stringify({order,visual:{}}),{mode:0o600});
 const args=['scripts/obin-visual-preview.mjs',file];
 const env={...process.env,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_MINIMAX_5S_USD:'.50',OBIN_MUSIC_OPERATOR_ERRORS:'enabled'};
 const p=spawnSync(process.execPath,[...args,'--svg'],{env,encoding:'utf8'});
 assert.equal(p.status,0,p.stderr);assert.match(p.stdout,/<svg/);
 assert.equal(p.stdout.includes(root),false);
 assert.notEqual(spawnSync(process.execPath,[...args,'--request-text-preview'],{env}).status,0);
}));
test('matched exact-revision scores can reorder routes; unreviewed, wrong version and duplicate cases cannot',()=>{
 const models=['minimax','kling'],revision='specific-v1';
 const reviews=models.flatMap(engine=>[1,2,3].map(i=>({engine,revision,endpoint:modelProfile(engine).endpoint,caseId:'case'+i,format:'vertical',
  task:'continuity',verifiedBy:'owner-review',scores:Object.fromEntries(visualMetrics.map(k=>[k,engine==='kling'?5:2]))})));
 const input={prices:{minimax:.5,kling:.8},format:'vertical',task:'continuity',preferred:'minimax',lengthMs:5000,ocme:{modelRevisionFor:()=>revision}};
 assert.equal(rankVisualRoutes({...input,reviews})[0].engine,'kling');
 assert.equal(rankVisualRoutes({...input,reviews:[...reviews,reviews[0]]})[0].engine,'minimax');
 assert.deepEqual(rankVisualRoutes({...input,ocme:{modelRevisionFor:()=> 'newer-v2'},reviews}).map(x=>x.matchedCases),[0,0]);
 assert.equal(rankVisualRoutes({...input,prices:{minimax:.5},reviews})[0].engine,'minimax');
});
test('selective review propagates only across action-continuation edges',()=>{
 const hash=x=>x.repeat(64);
 const before=[{id:'a',inputRevision:hash('a')},{id:'b',inputRevision:hash('b'),dependsOnShotId:'a'},
  {id:'c',inputRevision:hash('c'),protectedFromSuggestedChange:true},{id:'d',inputRevision:hash('d')}];
 const after=[{...before[0],inputRevision:hash('e')},before[1],before[2]];
 assert.deepEqual(diffVisualBoards(before,after),{reviewAgain:['a','b'],unchanged:['c'],removed:['d'],protectedChanges:[],requiresHumanApproval:true});
 assert.throws(()=>diffVisualBoards(before,[before[1],before[0]]),/dependency/);
});

test('approved canon and linked floor marks are stitched into the same music camera board, with action restart blocked',()=>local(async({planner,order})=>{
 const first=await planner.previewVisualPreproduction({order});
 const timeline=first.planningInput.scenes;
 const controls={scenePolicy:Object.fromEntries(timeline.map((s,i)=>[s.id,{continuityMode:i?'continue':'opening',state:{environment:'studio floor',wardrobe:'approved coat'}}]))};
 const visual={
  canon:{
   characters:[{id:'lead',role:'lead',appearance:'Approved artist',references:[{id:'ref-1',view:'front',framing:'full-body'}]}],
   wardrobe:[{id:'coat',characterId:'lead',clothing:'approved coat',fabric:'linen'}],
   shots:timeline.map(s=>({id:s.id,cast:[{characterId:'lead',wardrobeId:'coat',view:'front',framing:'full-body'}]}))},
  layout:{rooms:[{id:'studio',bounds:[0,0,20,12],lightKey:'window-side'}],cast:[{id:'lead',role:'lead'}],
   shots:timeline.map((s,i)=>({id:s.id,environmentId:'studio',cameraSide:'right',actors:[
    {id:'lead',start:[2+i,3],end:[3+i,3],actionId:'cross-stage',startProgress:i/timeline.length,endProgress:(i+1)/timeline.length}]}))}
 };
 const good=await planner.previewVisualPreproduction({order,controls,visual});
 assert.ok(good.visual.board.every(s=>s.opening.actors.length===1&&s.closing.actors.length===1));
 assert.notEqual(good.visual.review.status,'blocked');
 assert.ok(good.visual.board.slice(1).every((s,i)=>s.dependsOnShotId===timeline[i].id));
 visual.layout.shots[1].actors[0].startProgress=0;
 const bad=await planner.previewVisualPreproduction({order,controls,visual});
 assert.equal(bad.visual.review.status,'blocked');
 assert.ok(bad.visual.review.issues.some(x=>x.code==='action-restarted'));
}));
