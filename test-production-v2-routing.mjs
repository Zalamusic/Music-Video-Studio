import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {composeCustomerRuntime} from './customer-runtime-composition.mjs';
import {registerCustomerAsset} from './customer-asset-upload.mjs';
import {KLING_MODEL} from './cutloopz-kling-adapter.mjs';
import {routeManagedBeat} from './intelligence/shot-routing.mjs';
import {shotGuidance} from './intelligence/stage6-guidance.mjs';
import {createSingleFalSubmit} from './customer-fal-submit.mjs';

const root=await mkdtemp(path.join(tmpdir(),'cl-routes-v2-'));
const user={id:'test-artist'};
const incoming=path.join(root,'incoming');
const prior=process.env.FAL_KEY;
process.env.FAL_KEY='fixture-unused';
try{
 await mkdir(incoming);
 const audio=path.join(incoming,'soundtrack');
 // Fixture audio/still, not a generated video.
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=230:duration=360','-f','wav','-c:a','pcm_s16le',audio]);
 const track=await registerCustomerAsset({root,userId:user.id,kind:'audio',file:audio});
 const fixture=path.join(incoming,'portrait');
 await copyFile(new URL('./ambience-assets/forest.jpg',import.meta.url),fixture);
 const lead=await registerCustomerAsset({root,userId:user.id,kind:'image',file:fixture});
 const tiny=path.join(incoming,'ten-second-soundtrack');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=230:duration=10','-f','wav','-c:a','pcm_s16le',tiny]);
 const shortTrack=await registerCustomerAsset({root,userId:user.id,kind:'audio',file:tiny});
 const env={PAYPAL_ENV:'sandbox',PAYPAL_CLIENT_ID:'fixture',PAYPAL_CLIENT_SECRET:'fixture',OUTPUT_DIR:root,CUTLOOPZ_CUSTOMER_PRIVATE_ROOT:root,FAL_KEY:'fixture',CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_KLING_5S_USD:'.53',CUTLOOPZ_PRODUCTION_SCENE_WINDOW:'1'};
 let calls=0,received=null;
 const sdk=()=>{throw Error('No remote call allowed in the mocked suite');};
 const fal={queue:{submit:sdk,status:async(model,{requestId})=>{
  assert.equal(model,KLING_MODEL);assert.equal(requestId,'fixture-1');return {status:'COMPLETED'};
 },result:sdk},storage:{upload:async(blob)=>{
  const b=Buffer.from(await blob.arrayBuffer());
  const {streams:[stream]}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height','-of','json','pipe:0'],{input:b,encoding:'utf8'}));
  assert.deepEqual(stream,{width:576,height:1024});
  return 'https://test.fal.media/reference.jpg';
 }}};
 const build=(extras={})=>composeCustomerRuntime({env:{...env,...extras},fal,fetchImpl:async(url,opt)=>{
  calls++;assert.equal(url,'https://queue.fal.run/'+KLING_MODEL);
  assert.equal(opt.method,'POST');assert.equal(opt.redirect,'error');
  received=JSON.parse(opt.body);
  return {ok:true,json:async()=>({request_id:'fixture-1'})};
 }});
 const service=await build();
 const picked={songId:shortTrack.id,photoIds:[lead.id],durationSeconds:10,format:'vertical',audioRightsConfirmed:true,productionStyle:'story',creativeDirectionMode:'vision',creativeDirection:'Hold a still composition at an empty club bar. Finish with a deliberate look back.'};
 await assert.rejects(service.prepareOrder(user,{...picked,productionStyle:'performance'}),/Visible performance is unavailable/);
 await assert.rejects(service.prepareOrder(user,{...picked,productionStyle:'hybrid'}),/needs both production routes/);
 await assert.rejects(service.prepareOrder(user,{...picked,durationSeconds:361}),/Invalid production format/);
 await assert.rejects(service.prepareOrder(user,{...picked,durationSeconds:15}),/short soundtrack/);
 const quote=await service.prepareOrder(user,picked);
 assert.equal(quote.renderBudgetUSD,1.06);assert.deepEqual(quote.plan.enginePriceSnapshot,{kling:.53});
 assert.equal(calls,0);
 const plan=await service.prepare({...quote,id:'fixture-ten',ownerAuthorization:{verified:true}});
 assert.deepEqual(plan.sceneEngines,['kling','kling']);assert.equal(plan.sceneFrames.length,2);
 assert.match(plan.scenePrompts[0].prompt,/Artist instructions: Hold a still composition/);
 const job=await service.coordinator.create({...plan,approved:true,maximumEstimatedUSD:quote.renderBudgetUSD});
 const submitted=await service.coordinator.advance(job.id);
 assert.equal(submitted.clips[0].pilotId,'kling:fixture-1');assert.equal(received.duration,'5');
 assert.equal(received.generate_audio,false);assert.equal(received.enable_safety_checker,true);
 assert(!('elements' in received));assert(!('audio_url' in received));
 const ready=await service.coordinator.advance(job.id);
 assert.equal(ready.clips[0].status,'ready');
 const dual=await build({CUTLOOPZ_MINIMAX_5S_USD:'.46',CUTLOOPZ_LTX_5S_USD:'.51'});
 const wide=await dual.prepareOrder(user,{...picked,songId:track.id,durationSeconds:360,productionStyle:'hybrid',creativeDirectionMode:'collaborative'});
 assert.ok(wide.renderBudgetUSD<=40);
 const long=await dual.prepare({...wide,id:'fixture-full',ownerAuthorization:{verified:true}});
 assert.equal(long.scenePrompts.length,72);assert.equal(long.scenePrompts[71].startSeconds,355);
 assert(long.sceneEngines.includes('ltx'));assert(long.sceneEngines.includes('minimax')||long.sceneEngines.includes('kling'));
 assert.match(long.scenePrompts[0].prompt,/Keep the artist’s explicit choices fixed/);
 const noKling=await build({CUTLOOPZ_KLING_5S_USD:'',CUTLOOPZ_MINIMAX_5S_USD:'.46',CUTLOOPZ_LTX_5S_USD:'.51'});
 const reroute=await noKling.prepare({...wide,id:'fixture-before-submit',ownerAuthorization:{verified:true}});
 assert(!reroute.sceneEngines.includes('kling'));
 const base={singing:false,action:'grounded turn',blocking:{carryAction:true,extras:[]}};
 assert.equal(routeManagedBeat(base,{kling:.53,minimax:.46}).engine,'kling');
 assert.equal(routeManagedBeat({...base,blocking:{extras:[{}]}},{kling:.53,minimax:.46}).engine,'minimax');
 const knowledge=shotGuidance({obin:[{discipline:'cinematography',confidence:.99,tags:['club'],recommendation:'Frame the club reveal from a low doorway.'},
  {discipline:'unrelated',confidence:.99,tags:['club'],recommendation:'Irrelevant detail.'}]},{action:'walk into a club'},'club');
 assert.match(knowledge,/low doorway/);assert.doesNotMatch(knowledge,/Irrelevant/);
 let retries=0;
 const uncertain=createSingleFalSubmit({credentials:'mock',fetchImpl:async()=>{retries++;return {ok:false,headers:new Headers({'x-fal-request-id':'unconfirmed-1'})};}});
 await assert.rejects(uncertain(KLING_MODEL,{input:{}}),e=>e.providerReceipt==='unconfirmed-1');
 assert.equal(retries,1);assert.equal(calls,1);
 console.log('PASS: actual 10s intake and 360s planning, safe under-cap optional routing, artistic mode differences, canonical mocked Kling submission/poll, no replay on uncertain receipt. No video was made.');
}finally{if(prior===undefined)delete process.env.FAL_KEY;else process.env.FAL_KEY=prior;await rm(root,{recursive:true,force:true});}
