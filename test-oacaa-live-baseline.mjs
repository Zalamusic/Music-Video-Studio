import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createLiveWorkflow} from './intelligence/oacaa/live-workflow.mjs';
import {editPreparedFootage} from './intelligence/oacaa/live-delivery.mjs';
import {openProtectedFootageBaseline} from './intelligence/oacaa/live-baseline.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';

const clock=()=>1_500_000_000_000, scope={tenantId:'private-artist',projectId:'fixture-project',baselineVersion:'v1'};
const encode=(args,file)=>assert.equal(spawnSync('ffmpeg',['-nostdin','-v','error',...args,file]).status,0);
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(fn){
 const root=await mkdtemp(path.join(os.tmpdir(),'oacaa-baseline-'));
 try{
  const audio=path.join(root,'score.wav'),photo=path.join(root,'lead.png');
  encode(['-f','lavfi','-i','sine=frequency=120:duration=13'],audio);
  encode(['-f','lavfi','-i','color=blue:s=96x128','-frames:v','1','-threads','1'],photo);
  const planning={order:{id:'fixture',renderBudgetUSD:8,plan:{durationSeconds:13,songPath:audio,photoPath:photo,format:'vertical',genre:'RnB',productionStyle:'story',
   creativeDirection:'A performer explores a blue stage; preserve all details of wardrobe, cast and set.'}}};
  const previewExecutive=createDirectProductionPlanner({root,env:{},budget:{prices:{minimax:.5},maximumUSD:40},fetchImpl:()=>assert.fail('No provider call allowed')}).previewOacaa;
  const flow=createLiveWorkflow({root,previewExecutive});
  const base=await flow.prepare({planning}),assets=[],observedShots=[];
  for(const [i,shot] of base.executive.contract.shots.entries()){
   const file=path.join(root,shot.id+'.mp4'), color=['yellow','blue','red','white'][i%4];
   encode(['-f','lavfi','-i','color='+color+':s=96x128:d='+shot.sourceMs/1000+':r=24','-c:v','libx264','-pix_fmt','yuv420p'],file);
   const expectedSha256=hash(await readFile(file));
   assets.push({id:shot.id,kind:'video',path:file,expectedDurationMs:shot.sourceMs,expectedSha256});
   observedShots.push({shotId:shot.id,assetId:shot.id,expectedSha256});
  }
  const input={planning,assets,observedShots},prepared=await flow.prepare(input);
  assert.equal(prepared.footageReview.coverage.structurallyCheckedShots,assets.length,JSON.stringify(prepared.footageReview.issues));
  const approvals=[], authorize=async(handle,request)=>{
   approvals.push(request);
   if(handle!=='test-operator-only')return null;
   return {authorized:true,actionDigest:fingerprint(request),actorId:'review-lead',expiresAt:clock()+1000};
  };
  const reopen=()=>openProtectedFootageBaseline({root,authorize,clock});
  const vault=await reopen();
  await fn({root,input,prepared,vault,reopen,approvals});
 }finally{await rm(root,{recursive:true,force:true});}
}

test('versioned protected footage and original score recover exactly after reopening without releasing render authority',()=>fixture(async({vault,input,prepared,reopen,approvals})=>{
 const first=input.observedShots[0], candidate={scope,input,prepared,protectedShotIds:[first.shotId]};
 await assert.rejects(vault.capture(candidate),/operator approval/);
 const receipt=await vault.capture({...candidate,approvalHandle:'test-operator-only'});
 assert.equal(receipt.productionCalls,0);
 assert.equal(approvals.at(-1).protectedClips[0].sha256,first.expectedSha256);
 await assert.rejects(vault.capture({...candidate,approvalHandle:'test-operator-only'}),/already exists/);
 const restarted=await reopen();
 const proof=await restarted.checkCorrection({scope,baselineDigest:receipt.baselineDigest,input,prepared,
  targetShotIds:[input.observedShots[1].shotId]});
 assert.equal(proof.authorizesRerender,false);assert.equal(proof.creativeQualityVerified,false);
 await assert.rejects(restarted.checkCorrection({scope,baselineDigest:receipt.baselineDigest,input,prepared,targetShotIds:[first.shotId]}),/protected shots/);
 await assert.rejects(restarted.restore({scope:{...scope,tenantId:'another-tenant'},baselineDigest:receipt.baselineDigest,approvalHandle:'test-operator-only'}));
 await assert.rejects(restarted.restore({scope,baselineDigest:receipt.baselineDigest}));
 await rm(input.assets[0].path);
 const recovered=await restarted.restore({scope,baselineDigest:receipt.baselineDigest,approvalHandle:'test-operator-only'});
 assert.deepEqual(recovered.clips.map(c=>c.shotId),[first.shotId]);
 assert.equal(hash(await readFile(path.join(recovered.root,recovered.clips[0].name))),first.expectedSha256);
 assert.deepEqual(await readFile(path.join(recovered.root,recovered.score)),await readFile(input.planning.order.plan.songPath));
}));

test('targeted correction cannot mutate camera/continuity, change non-target prompts, or swap approved media before local edit',()=>fixture(async({root,vault,input,prepared})=>{
 const first=input.observedShots[0], target=input.observedShots[1].shotId;
 const saved=await vault.capture({scope,input,prepared,protectedShotIds:[first.shotId],approvalHandle:'test-operator-only'});
 const guard={scope,baselineDigest:saved.baselineDigest,input,targetShotIds:[target]};
 const amend=(prepared,index,key,next)=>{
  const p=structuredClone(prepared),t=p.executive.contract;
  t.shots[index][key]=next;
  const {contractFingerprint,...body}=t;t.contractFingerprint=fingerprint(body);
  p.footageReview.timelineFingerprint=t.contractFingerprint;
  return p;
 };
 const revised=amend(prepared,1,'generatorPrompt',prepared.executive.contract.shots[1].generatorPrompt+' Hold continuity.');
 assert.equal((await vault.checkCorrection({...guard,prepared:revised})).status,'protected-footage-preserved');
 const emitted=await editPreparedFootage({root,input,prepared,output:'protected-cut.mp4',
  protection:{vault,scope,baselineDigest:saved.baselineDigest,targetShotIds:[target]}});
 assert.equal(emitted.protectedFootage.status,'protected-footage-preserved');
 assert.equal(emitted.editorInputsByteVerified,true);
 assert.equal(emitted.published,false);
 assert.equal(emitted.durationMs,13000);
 assert.notEqual(hash(await readFile(path.join(root,'protected-cut.mp4'))),first.expectedSha256);
 await assert.rejects(vault.checkCorrection({...guard,prepared:amend(prepared,0,'generatorPrompt','different')}),/non-target shot/);
 await assert.rejects(vault.checkCorrection({...guard,prepared:amend(prepared,1,'continuityFromShotId','elsewhere')}),/locked production/);
 const camera=structuredClone(prepared);
 camera.executive.preview.plan.scenes[1].camera.angle='high';
 await assert.rejects(vault.checkCorrection({...guard,prepared:camera}),/locked production/);
 const bytes=await readFile(input.assets[0].path);
 bytes[200]^=1;await writeFile(input.assets[0].path,bytes);
 await assert.rejects(editPreparedFootage({root,input,prepared,output:'disallowed.mp4'}),/media hash changed/);
 await assert.rejects(editPreparedFootage({root,input,prepared,output:'disallowed.mp4',protection:{vault,scope,baselineDigest:saved.baselineDigest,targetShotIds:[target]}}),/media hash changed/);
}));
