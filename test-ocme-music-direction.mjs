import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {chmod,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createOcme} from './intelligence/ocme.mjs';
import {requestMusicDirector,estimateMusicDirectorCost} from './intelligence/ocme-music-llm.mjs';

const rootFor=async cb=>{const root=await realpath(await mkdtemp(path.join(os.tmpdir(),'obin-music-vnext-')));try{return await cb(root);}finally{await rm(root,{force:true,recursive:true});}};
const env=(provider='openai')=>({OBIN_MUSIC_DIRECTOR_REMOTE:'enabled',OBIN_MUSIC_DIRECTOR_PROVIDER:provider,OBIN_MUSIC_DIRECTOR_MODEL:'local-fixture-model',
 OBIN_MUSIC_DIRECTOR_INPUT_USD_PM:'1',OBIN_MUSIC_DIRECTOR_OUTPUT_USD_PM:'5',OBIN_MUSIC_DIRECTOR_CEILING_USD:'.10',
 OBIN_MUSIC_DIRECTOR_OUTPUT_TOKENS:'4096',OPENAI_API_KEY:'test-private-secret',ANTHROPIC_API_KEY:'test-private-secret'});
const options={system:'bounded instructions',schema:{type:'object',properties:{scenes:{type:'array',items:{type:'string'}}},required:['scenes'],additionalProperties:false},data:{lyrics:'owned test words'},approvedTextDisclosure:true};
const result={scenes:[]};
test('structured calls support OpenAI and Claude; secrets only in headers and no retries or store option for OpenAI',async()=>{
 for(const p of ['openai','anthropic']){
  let calls=0;
  const fetchImpl=async(url,req)=>{
   calls++;const payload=JSON.parse(req.body);
   assert.equal(req.redirect,'error');assert.ok(!req.body.includes('test-private-secret'));
   if(p==='openai'){
    assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(payload.store,false);
    assert.equal(req.headers.authorization,'Bearer test-private-secret');assert.equal(payload.text.format.type,'json_schema');
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}],usage:{input_tokens:210,output_tokens:75}});
   }
   assert.equal(req.headers['x-api-key'],'test-private-secret');assert.equal(url,'https://api.anthropic.com/v1/messages');
   assert.equal(payload.output_config.format.type,'json_schema');
   return Response.json({stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(result)}],usage:{input_tokens:100,output_tokens:40}});
  };
  const r=await requestMusicDirector({...options,env:env(p),fetchImpl});assert.equal(calls,1);assert.deepEqual(r.candidate,result);assert.equal(r.receipt.invoiceVerified,false);
 }
});
test('remote request requires opt-in, consent and verified rate configuration; error never retries',async()=>{
 let calls=0;
 const fetchImpl=async()=>{calls++;throw Error('network time out');};
 for(const config of [
  {env:{...env(),OBIN_MUSIC_DIRECTOR_REMOTE:'off'}},{env:env(),approvedTextDisclosure:false},
  {env:{...env(),OBIN_MUSIC_DIRECTOR_CEILING_USD:'0.001'}},{env:{...env(),OBIN_MUSIC_DIRECTOR_INPUT_USD_PM:''}},
 ])await assert.rejects(requestMusicDirector({...options,fetchImpl,...config}));
 assert.equal(calls,0);
 await assert.rejects(requestMusicDirector({...options,env:env(),fetchImpl}),/uncertain/);
 assert.equal(calls,1);assert.equal(estimateMusicDirectorCost({inputTokens:12000,outputTokens:6000,inputUSDPerMillion:.4,outputUSDPerMillion:1.6}),.0144);
});
const useFixtureMedia=async root=>{
 const song=path.join(root,'synthetic.wav'),ref=path.join(root,'reference.png');
 const make=spawnSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','aevalsrc=if(lt(mod(t\\,0.5)\\,0.05)\\,0.32*sin(2*PI*100*t)\\,0.04*sin(2*PI*220*t)):s=22050:d=13',song],{encoding:'utf8'});
 assert.equal(make.status,0,make.stderr);
 const still=spawnSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=c=navy:s=96x128','-frames:v','1','-threads','1',ref],{encoding:'utf8'});
 assert.equal(still.status,0,still.stderr);
 return {song,ref};
};
function propose(packet){
 return {scenes:packet.scenes.map(s=>({
  id:s.id,startMs:s.startMs,endMs:s.endMs,sectionId:s.sectionId,energy:s.energy,vocalActivity:s.vocalActivity,
  objective:'Reach the approved mark without re-entering.',action:'Walk toward the mark and settle the weight.',expression:'A quiet determined expression.',
  camera:{size:'MCU',angle:'eye-level',movement:'static',lens:50},lighting:'Preserve existing key direction.',color:'Keep neutral colors.',
  wardrobe:s.policy.state.wardrobe??'Keep the approved outfit.',environment:s.policy.state.environment??'Keep the approved place.',
  extras:s.policy.extrasIds.map(id=>({id,purpose:'Watch for the lead to arrive and then resume the assigned activity.'})),
  entrance:'Start at the approved mark.',exit:'Finish with one motivated pause.',
  edit:{transition:s.policy.editTransition,durationMs:s.policy.editDurationMs},
  continuity:{mode:s.policy.continuityMode,fromSceneId:null,referenceIds:s.policy.referenceIds,note:'Keep the geography and appearance stable.'},
  generator:s.policy.generator,singing:s.singing,lipSync:s.singing?'isolated-vocal':'none',executionNotes:'The last pause bridges the approved emotional beat.'
 }))};
}
test('real local soundtrack and reference plus V33 and OCME enter the existing planner; mock director returns exact variable preview',()=>rootFor(async root=>{
 const {song,ref}=await useFixtureMedia(root);
 let packet, requests=0;
 const ocme=createOcme({root,mode:'shadow',modelRevisions:{minimax:'fixture-v1'}});
 const planner=createDirectProductionPlanner({root,env:{},ocme,budget:{prices:{minimax:.50},maximumUSD:40},fetchImpl:async()=>{throw Error('no network allowed');},
  advancedOptions:{request:async v=>{requests++;packet=v.data;return {candidate:propose(packet),receipt:{provider:'offline-fixture'}};}}});
 const order={id:'local-test',renderBudgetUSD:5,plan:{songPath:song,photoPath:ref,durationSeconds:13,format:'vertical',genre:'R&B',productionStyle:'story',
  creativeDirectionMode:'collaborative',creativeDirection:'A quiet artist walks one mark in a close portrait with low light.  ',
  lyrics:'The approved fixture text.'}};
 const prep=await planner.previewAdvancedMusic({order});
 assert.equal(requests,0);assert.equal(prep.dispatchAllowed,false);
 assert.equal(prep.planningInput.music.durationMs,13000);
 assert.ok(prep.planningInput.music.upstreamV33.energyWindows.length);
 assert.equal(prep.planningInput.music.genreChosenByArtist,'R&B');
 assert.equal(prep.planningInput.music.words.length,0);
 assert.equal(prep.planningInput.references[0].orientation,'portrait');
 assert.ok(prep.planningInput.references[0].meanLuma<.3);
 const complete=await planner.previewAdvancedMusic({order,runRemote:true,approvedTextDisclosure:true});
 assert.equal(requests,1);assert.equal(complete.plan.scenes.at(-1).endMs,13000);
 assert.ok(complete.plan.scenes.some(s=>s.endMs-s.startMs!==5000));
 assert.ok(complete.plan.scenes.every(s=>s.enginePrompt.startsWith(order.plan.creativeDirection+'\n\n')&&s.generator==='minimax'&&s.edit.atMs===s.startMs));
 assert.ok(packet.cinematicMemory.some(m=>m.persistentMemory==='checked'));
 assert.equal(JSON.stringify(packet).includes(root),false);
 const cues=await planner.previewAdvancedMusic({order,controls:{approvedSections:[{startMs:0,endMs:5000,label:'verse'},{startMs:5000,endMs:13000,label:'chorus'}],approvedLyricCues:[{startMs:1100,endMs:1700,text:'Exact reviewed line'}]}});
 assert.equal(cues.planningInput.music.sections[1].label,'chorus');
 assert.equal(cues.planningInput.music.reviewedLyricCues[0].text,'Exact reviewed line');
 await assert.rejects(planner.previewAdvancedMusic({order,controls:{approvedVocalStemPath:song}}),/full mix/);
 const waiting=await planner.previewAdvancedMusic({order:{...order,plan:{...order.plan,productionStyle:'hybrid'}}});
 assert.equal(waiting.stage,'vocal-windows-awaiting-operator-review');
 const altered=propose(packet);altered.scenes[0].generator='kling';
 await assert.rejects(planner.previewAdvancedMusic({order,candidate:altered}),/generator/);
 await assert.rejects(planner.previewAdvancedMusic({order,controls:{approvedSingingWindows:[{startMs:0,endMs:3000}]}}),/singing/);
}));
test('private CLI loads same preview path but refuses public manifest',()=>rootFor(async root=>{
 const {song,ref}=await useFixtureMedia(root),file=path.join(root,'staging.json');
 await writeFile(file,JSON.stringify({order:{renderBudgetUSD:8,plan:{songPath:song,photoPath:ref,durationSeconds:13,format:'vertical',
  creativeDirection:'Hold the current light.',productionStyle:'story'}}}),{mode:0o600});
 const args=['scripts/obin-music-preview.mjs',file];
 const opts={encoding:'utf8',env:{...process.env,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_MINIMAX_5S_USD:'.50',OBIN_MUSIC_OPERATOR_ERRORS:'enabled'}};
 const a=spawnSync(process.execPath,args,opts);assert.equal(a.status,0,a.stderr);
 assert.equal(JSON.parse(a.stdout).stage,'reviewable-preflight');
 await chmod(file,0o644);
 assert.notEqual(spawnSync(process.execPath,args,opts).status,0);
}));
