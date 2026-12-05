import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {copyFile,mkdtemp,mkdir,readFile,readdir,realpath,rm,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cleanupCompletedIntermediates} from './customer-intermediate-retention.mjs';
import {createVariableQuality} from './customer-variable-qa.mjs';
import {loadProviderImage} from './customer-provider-image.mjs';
import {makeVariableRenderSnapshot,requireVariableRenderSnapshot} from './customer-variable-production.mjs';
import {createPilotOrchestrator,nextProductionClip} from './cutloopz-pilot-orchestrator.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {readContinuityState} from './intelligence/oacaa/continuity-state.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const shotIds=['approach','continue-through','arrival'];
const shot=(id,start,duration,extra={})=>({id,startMs:start,endMs:start+duration,sourceMs:duration,trimInMs:0,trimOutMs:0,engine:'minimax',
 lipSync:'none',firstFrameReferenceId:null,referenceIds:['ref-1'],continuityFromShotId:null,
 generatorPrompt:'Preserve the artist; walk through the door.',renderKey:fingerprint(id),editorial:{type:'cut',atMs:start},...extra});
function storyboard(){
 const shots=[shot(shotIds[0],0,2000),shot(shotIds[1],2000,2000,{continuityFromShotId:shotIds[0]}),shot(shotIds[2],4000,6000)];
 return {contract:{kind:'oacaa-variable-timeline',format:'landscape',durationMs:10000,soundtrack:{preserve:true},inserts:[],shots,
  contractFingerprint:fingerprint(shots)},review:{status:'owner-review-required'},
  preview:{plan:{scenes:shots.map((x,i)=>({id:x.id,expression:i?'relief':'determination',wardrobe:'blue blazer',screenDirection:'left to right along hall',extras:[{id:'host',purpose:'Check guest list'}]}))},
   visual:{bible:{shots:[{id:shotIds[1],cast:[{characterId:'lead',wardrobeId:'look-a',role:'lead'}]}]},
    board:shots.map(x=>({id:x.id,environmentId:'hall',opening:{cameraSide:'left',actors:[{actorId:'lead',position:[2,2],actionId:'walk',progress:.5}]},
     closing:{actors:[{actorId:'lead',position:[4,2],actionId:'walk',progress:1}]}}))}}};
}
function locked(executive=storyboard()){
 return makeVariableRenderSnapshot({executive,mediaProof:{score:fingerprint('score'),references:[fingerprint('ref')]},
 prices:{minimax:.5,kling:.5},durationSeconds:10,format:'landscape',preparationId:randomUUID()});
}
function video(file,start){
 const w=192,h=108,n=48,raw=Buffer.alloc(w*h*3*n);
 for(let i=0;i<n;i++){
  const x=8+Math.floor(1.8*(start+i));
  for(let y=0;y<h;y++)for(let c=0;c<w;c++){
   const rgb=(y>=24&&y<83&&c>=x&&c<x+21)||(y>=51&&y<=58&&c>=x+20&&c<x+30)?[240,160,60]:c>=160&&y>8&&y<98?[80,110,140]:[18,27,38];
   const off=((i*h+y)*w+c)*3;
   raw[off]=rgb[0];raw[off+1]=rgb[1];raw[off+2]=rgb[2];
  }
 }
 const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','192x108','-r','24','-i','pipe:0',
 '-c:v','libx264rgb','-crf','0','-preset','ultrafast','-threads','1','-an',file],{input:raw,timeout:18000});
 assert.equal(r.status,0,r.stderr?.toString());
}
const hold=e=>e?.code==='OBIN_VARIABLE_QA_WAITING';

test('approved plan retains spatial marks, cast and wardrobe, emotional progression and distinct background intent',()=>{
 const c=locked().shots[1].continuity;
 assert.equal(c.mode,'continue');
 assert.equal(c.environmentId,'hall');
 assert.equal(c.cameraSide,'left');assert.equal(c.screenDirection,'left to right along hall');
 assert.equal(c.previousEmotion,'determination');
 assert.equal(c.emotion,'relief');
 assert.ok(c.cast.some(x=>x.id==='host'&&x.activity==='Check guest list'));
 const lead=c.cast.find(x=>x.id==='lead');
 assert.equal(lead.wardrobeId,'look-a');assert.deepEqual(lead.start,[2,2]);assert.equal(lead.startProgress,.5);assert.equal(lead.endProgress,1);
 const broken=storyboard();broken.contract.shots[1].continuityFromShotId=shotIds[2];
 assert.throws(()=>locked(broken),/Unsupported continuation/);
 const s=locked(),{reviewDigest,...b}=s;
 b.shots[1].continuity.previousSceneId=shotIds[2];
 assert.throws(()=>requireVariableRenderSnapshot({...b,reviewDigest:fingerprint(b)}),/cinematic continuity changed/i);
 const clips=[{status:'submitted',lastPolledAt:0},{status:'created',variableEndingFrame:true}];
 assert.equal(nextProductionClip({clips},3),clips[0]); clips[0].status='ready';
 assert.equal(nextProductionClip({clips},3),clips[1]);
});

test('worker compares actual predecessor, scopes reset to the affected shot and will not pass corrected bytes on stale pair approval',async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'obin-continuity-worker-')));
 try{
  const previous=join(root,'previous.mp4'),reset=join(root,'reset.mp4'),fixed=join(root,'fixed.mp4');
  video(previous,0);await copyFile(previous,reset);video(fixed,47);
  const baselineHash=digest(await readFile(previous));
  const snapshot=locked();
  const job={id:randomUUID(),variableOrder:{id:randomUUID(),userId:randomUUID()},oacaaVariable:snapshot,
   clips:snapshot.shots.map((s,i)=>({number:i+1,engine:s.engine,pilotId:'minimax:max:'+['previous','reset','unaffected'][i],
    variableRenderKey:s.renderKey,startSeconds:s.startMs/1000,durationSeconds:s.sourceMs/1000,intelligence:{singing:false}}))};
  const reads=[];const adapter={async download(id,dest){reads.push(id);await copyFile(id.endsWith('previous')?previous:id.endsWith('reset')?reset:fixed,dest);}};
  const q=createVariableQuality({root,adapter});
  let r=q.prepare(job);
  await r.download(job.clips[0].pilotId,join(root,'before.mp4'));
  await r.download(job.clips[1].pilotId,join(root,'reset-review.mp4'));
  const rejected=await r.reviewQuality({file:join(root,'reset-review.mp4'),clip:job.clips[1]});
  assert.deepEqual(rejected.issues,['action-continuity']);assert.equal(rejected.boundary.observed,'confirmed-reset');
  assert.equal(rejected.boundary.previousFootageCompared,true);
  const before=await readContinuityState({root,jobId:job.id,shotNumber:2,stateDigest:rejected.boundary.stateDigest});
  assert.equal(before.previous.assetDigest,baselineHash);
  let grant=false,providerSubmits=0;
  const baseDir=join(root,'jobs');
  const coordinator=createPilotOrchestrator({baseDir,adapter:{...adapter,async submit(){providerSubmits++;throw Error('No submit allowed');},async status(){}},
   pricingVerified:true,enginePrices:{minimax:.5},authorizeVariableCorrection:async({issues})=>{
    if(!grant)throw Error('Awaiting exact approval');
    assert.deepEqual(issues,['action-continuity']);
    return {allow:true,code:issues[0],approvalDigest:fingerprint('authorized local fixture')};
   }});
  await mkdir(join(baseDir,job.id),{recursive:true});
  const ready={...job,status:'ready',estimatedUSD:2,maximumEstimatedUSD:2.5,variableCorrectionReserveMicros:500000,
   clips:job.clips.map(c=>({...c,status:'ready',estimatedUSD:.5}))};
  await writeFile(join(baseDir,job.id,'job.json'),JSON.stringify(ready));
  const request={scene:2,pilotId:job.clips[1].pilotId,issues:rejected.issues};
  await assert.rejects(coordinator.retryRejected(job.id,request),hold);
  grant=true;
  const reserved=await coordinator.retryRejected(job.id,request);
  assert.equal(reserved.clips[1].status,'created');
  assert.match(reserved.clips[1].correctionPrompt,/actual preceding ending pose/);
  for(const i of [0,2])assert.deepEqual(reserved.clips[i],ready.clips[i]);
  assert.equal(providerSubmits,0);
  const newJob={...job,clips:[job.clips[0],{...reserved.clips[1],pilotId:'minimax:max:fixed',status:'ready'},job.clips[2]]};
  r=createVariableQuality({root,adapter}).prepare(newJob);
  await r.download(newJob.clips[1].pilotId,join(root,'fixed-review.mp4'));
  const file=join(root,'fixed-review.mp4'),clip=newJob.clips[1];
  await assert.rejects(r.reviewQuality({file,clip}),hold);
  const folder=await q.shotFolder(newJob,clip),name=(await readdir(folder)).find(f=>f.startsWith('continuity-request-'));
  const req=JSON.parse(await readFile(join(folder,name),'utf8'));
  const after=await readContinuityState({root,jobId:job.id,shotNumber:2,stateDigest:req.stateDigest});
  assert.equal(after.observed.status,'no-local-concern');assert.equal(after.semanticQualified,false);
  assert.equal(after.previous.assetDigest,baselineHash);assert.notEqual(after.current.assetDigest,before.current.assetDigest);
  const ticket=JSON.parse(await readFile(join(folder,'quality-request.json'),'utf8'));
  await writeFile(join(folder,'quality-approval.json'),JSON.stringify({...ticket,independentFullFootageReview:true,reviewer:'test-fixture',
   expiresAt:Date.now()+60000,checks:Object.fromEntries(ticket.required.map(d=>[d,'pass']))}),{mode:0o600});
  const pairFile=join(folder,'continuity-approval-'+req.stateDigest+'.json');
  const pair={...req,independentFullBoundaryReview:true,reviewer:'test-fixture',expiresAt:Date.now()+60000,
   checks:Object.fromEntries(req.required.map(d=>[d,'pass']))};
  await writeFile(pairFile,JSON.stringify({...pair,previousAssetDigest:fingerprint('stale predecessor')}),{mode:0o600});
  await assert.rejects(r.reviewQuality({file,clip}),hold);
  await writeFile(pairFile,JSON.stringify(pair),{mode:0o600});
  assert.equal((await r.reviewQuality({file,clip})).verdict,'pass');
  // Prove automatic clearance requires two qualified sources with actual paired
  // coverage, not just two opinions about the outgoing clip. Both are fixtures.
  await rm(pairFile);await rm(join(folder,'quality-approval.json'));
  const bases={identity:'approved-appearance-over-retained-clip',wardrobe:'approved-wardrobe-over-retained-clip',environment:'approved-setting-over-retained-clip',
   camera:'approved-camera-over-retained-clip','human-motion':'human-motion-over-retained-clip','background-purpose':'purpose-and-timing-over-retained-clip',
   'physical-interaction':'interaction-and-contact-over-retained-clip','action-continuity':'action-progression-across-actual-cut',
   'spatial-continuity':'physical-blocking-across-actual-cut','screen-direction':'screen-axis-and-eyelines-across-actual-cut','emotional-progression':'performance-beat-across-actual-cut'};
  const inspectors=exact=>['local-fixture-a','local-fixture-b'].map(id=>({id,lineage:id,mode:'calibrated-full-coverage',
   dimensions:Object.keys(bases),qualification:{status:'operationally-validated',suiteDigest:fingerprint('suite-'+id),expiresAt:Date.now()+60000},
   async inspect({scope,requestDigest,assetDigest,required}){
    assert.equal(scope.previousAssetDigest,baselineHash);
    assert.equal(digest(await readFile(scope.previousFile)),baselineHash);
    return {requestDigest,assetDigest,rows:required.map(d=>({dimension:d,status:'pass',basis:bases[d],
     coverage:exact&&req.required.includes(d)?'exact-adjacent-retained-clips':'exact-retained-clip',
     evidenceDigest:fingerprint([d,id,assetDigest]),absence:null}))};
   }}));
  await assert.rejects(createVariableQuality({root,adapter,inspectors:inspectors(false)}).prepare(newJob).reviewQuality({file,clip}),hold);
  const auto=await createVariableQuality({root,adapter,inspectors:inspectors(true)}).prepare(newJob).reviewQuality({file,clip});
  assert.equal(auto.verdict,'pass');assert.equal(auto.proof,'independent-machine-qualified-exact-required-checks');
  assert.deepEqual(reads,['minimax:max:previous','minimax:max:reset','minimax:max:fixed']);
  assert.equal(newJob.clips[0],job.clips[0]);assert.equal(newJob.clips[2],job.clips[2]);
  console.log(JSON.stringify({kind:'obin-continuity-worker-ab',confirmedResets:[1,0],cutDifference:[before.observed.metrics.openingVsPreviousEnding,after.observed.metrics.openingVsPreviousEnding],
   changedShots:1,preservedReceipts:2,physicalPriorByteCheck:true,staleApprovalBlocked:true,clipOnlyInspectorBlocked:true,boundedCorrectionReservations:1,newExternalCalls:0,independentReviewer:'fixture-not-real'}));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('only the exact reviewed ending-frame bytes can feed the provider canvas conversion',async()=>{
 const root=await mkdtemp(join(tmpdir(),'obin-bound-kling-'));
 try{
  const file=join(root,'frame.png');
  const r=spawnSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=blue:s=96x96','-frames:v','1','-threads','1',file]);
  assert.equal(r.status,0,r.stderr?.toString());
  const bytes=await readFile(file);
  await writeFile(file,bytes,{mode:0o600});
  const {chmod}=await import('node:fs/promises');await chmod(file,0o600);
  const h=digest(bytes);
  const out=await loadProviderImage(file,{canvas:'landscape',expectedSha256:h});
  assert.equal(out.type,'image/jpeg');assert.ok(out.size>500);
  const changed=Buffer.concat([bytes,Buffer.from([0])]);await writeFile(file,changed);
  await assert.rejects(loadProviderImage(file,{canvas:'landscape',expectedSha256:h}),/changed before provider/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('completed continuity media follows the delivery retention boundary, while active work remains',async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'obin-continuity-retention-')));
 try{
  const jobId=randomUUID(),other=randomUUID(),deliveryPath=join(root,'delivery',jobId,'final.mp4');
  await mkdir(join(root,'delivery',jobId),{recursive:true});
  await writeFile(deliveryPath,'fixture');
  const now=Date.now(),expired=new Date(now-8*86400000);await utimes(deliveryPath,expired,expired);
  const dirs=['oacaa-variable-footage','oacaa-continuity-state','oacaa-continuity-start-frames'];
  for(const d of dirs)for(const j of [jobId,other])await mkdir(join(root,d,j),{recursive:true,mode:0o700});
  assert.equal(await cleanupCompletedIntermediates({root,now,orders:{delivered:()=>[{jobId,deliveryPath,id:randomUUID()}]}}),3);
  for(const d of dirs)assert.deepEqual(await readdir(join(root,d)),[other]);
 }finally{await rm(root,{recursive:true,force:true});}
});
