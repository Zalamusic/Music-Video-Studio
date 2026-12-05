import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {chmod,lstat,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createVariableContinuityFrames} from './customer-variable-continuity-frame.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {normalizeContinuityIntent} from './intelligence/oacaa/continuity-state.mjs';

const ff=promisify(execFile);
const sha=x=>createHash('sha256').update(x).digest('hex');
async function fixture(fn){
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'obin-variable-ending-frame-')));
 try{
  const orderId=randomUUID(),id=randomUUID(),userId='owner-1',first=fingerprint('first render'),second=fingerprint('second render');
  const p={kind:'oacaa-variable-production-v1',preparationId:randomUUID(),timelineFingerprint:fingerprint('timeline'),mediaProof:{score:fingerprint('score'),references:[fingerprint('image')]},
   durationSeconds:10,format:'landscape',estimatedMicros:1000000,
   shots:[{id:'first',startMs:0,endMs:5000,sourceMs:5000,engine:'minimax',refIndices:[0],frame:null,singing:false,renderKey:first,prompt:'Walk towards the door.',entry:'cut',exit:'cut',nominalCostMicros:500000},
    {id:'second',startMs:5000,endMs:10000,sourceMs:5000,engine:'kling',refIndices:[0],frame:0,singing:false,renderKey:second,prompt:'Continue with the hand at the handle.',entry:'cut',exit:'cut',nominalCostMicros:500000,
     continuity:normalizeContinuityIntent({mode:'continue',sceneId:'second',previousSceneId:'first'})}]};
  const reviewDigest=fingerprint(p),receipt='minimax:max:fixture-1';
  const job={id,variableOrder:{id:orderId,userId},oacaaVariable:{...p,reviewDigest},
   clips:[{number:1,status:'ready',pilotId:receipt,engine:'minimax',startSeconds:0,durationSeconds:5,variableRenderKey:first},
    {number:2,status:'created',pilotId:null,engine:'kling',startSeconds:5,durationSeconds:5,variableRenderKey:second}]};
  const x={jobId:id,orderId,reviewDigest,shot:1,renderKey:first,receipt};
  const dir=path.join(root,'oacaa-variable-footage',id,fingerprint(x));
  await mkdir(dir,{recursive:true,mode:0o700});
  const previousFile=path.join(dir,'render.mp4');
  await ff('ffmpeg',['-nostdin','-v','error','-y','-f','lavfi','-i','color=c=red:size=112x64:rate=10:duration=4',
   '-f','lavfi','-i','color=c=blue:size=112x64:rate=10:duration=1','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]',
   '-map','[v]','-c:v','libx264','-threads','1','-pix_fmt','yuv420p',previousFile],{timeout:10000});
  await chmod(previousFile,0o600);
  const previousAssetDigest=sha(await readFile(previousFile));
  return await fn({root,job,previousFile,previousAssetDigest,targetShotNumber:2});
 }finally{await rm(root,{recursive:true,force:true});}
}
const permit=(c,now)=>({approved:true,independentEndingFrameReview:true,privateDisclosureApproved:true,provider:'fal',
 candidateDigest:c.candidateDigest,expiresAt:now+1000});

test('uses the actual last retained blue frame, retains exact state on reopening, and reveals path only after scope-bound approval',()=>fixture(async({root,...input})=>{
 let calls=0;const now=10000;
 const svc=createVariableContinuityFrames({root,clock:()=>now,authorize(h,c){calls++;assert.equal(h,'authorized');return permit(c,now);}});
 const p=await svc.prepare(input),repeat=await createVariableContinuityFrames({root}).prepare(input);
 assert.deepEqual(p,repeat);assert.equal(calls,0);assert.equal(Object.hasOwn(p,'path'),false);
 assert.equal(p.previousRelativeUs,4_900_000);assert.equal(p.previousFrameOrdinal,49);
 assert.equal(p.binding.previousAssetDigest,input.previousAssetDigest);assert.equal(p.binding.targetRenderKey,input.job.clips[1].variableRenderKey);
 await assert.rejects(createVariableContinuityFrames({root}).resolve(input,'authorized'),/trusted approval/);
 await assert.rejects(svc.resolve(input),/trusted approval/);
 const result=await svc.resolve(input,'authorized');
 assert.equal(result.source,'approved-observed-ending-frame');assert.equal(calls,1);
 assert.equal(sha(await readFile(result.path)),p.frameDigest);
 assert.equal((await lstat(result.path)).nlink,1);
 const rgb=(await ff('ffmpeg',['-nostdin','-v','error','-i',result.path,'-vf','scale=1:1','-pix_fmt','rgb24','-frames:v','1','-f','rawvideo','pipe:1'],
  {encoding:'buffer',timeout:10000})).stdout;
 assert.ok(rgb[2]>220&&rgb[0]<30&&rgb[1]<30);
}));

test('blocks altered retained bytes, wrong prior receipt, fabricated approval, expired/overbroad approval and stale path scope',()=>fixture(async({root,...input})=>{
 const now=10000,svc=createVariableContinuityFrames({root,clock:()=>now,authorize:(h,c)=>({...permit(c,now),...h})});
 const p=await svc.prepare(input);
 for(const bad of [{candidateDigest:fingerprint('other')},{expiresAt:now},{expiresAt:now+86400001},{privateDisclosureApproved:false},{independentEndingFrameReview:false},{provider:'other'},{extraField:true}])
  await assert.rejects(svc.resolve(input,bad),/explicit exact frame review/);
 await assert.rejects(svc.prepare({...input,previousAssetDigest:fingerprint('different bytes')}),/differs from approved receipt digest/);
 const wrongReceipt=structuredClone(input);
 wrongReceipt.job.clips[0].pilotId='minimax:max:other';
 await assert.rejects(svc.prepare(wrongReceipt),/receipt-bound retained clip/);
 const wrongEngine=structuredClone(input);
 wrongEngine.job.clips[1].engine='ltx';
 await assert.rejects(svc.prepare(wrongEngine),/supported Kling/);
 const result=await svc.resolve(input,{candidateDigest:p.candidateDigest});
 const original=await readFile(input.previousFile);
 await writeFile(input.previousFile,Buffer.concat([original,Buffer.from('drift')]));
 await assert.rejects(svc.resolve(input,{}),/exact source required/);
 await writeFile(input.previousFile,original);
 const im=await readFile(result.path);
 await writeFile(result.path,Buffer.concat([im,Buffer.from('drift')]));
 await assert.rejects(svc.resolve(input,{}),/altered/);
}));

test('concurrent preparation settles to one append-only candidate with no latent link alias',()=>fixture(async({root,...input})=>{
 const svc=createVariableContinuityFrames({root});
 const values=await Promise.all([svc.prepare(input),svc.prepare(input)]);
 assert.deepEqual(values[0],values[1]);
}));
