import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile,lstat,mkdtemp,readFile,realpath,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {compileQualificationJob} from './intelligence/oacaa/production-bridge.mjs';
import {compileTimeline} from './intelligence/oacaa/timeline.mjs';
import {openFutureRenderPort} from './intelligence/oacaa/live-render-port.mjs';

const D='a'.repeat(64),scope={tenantId:'local-tenant',projectId:'test-project'};
const make=(options,out)=>{
 const r=spawnSync('ffmpeg',['-nostdin','-v','error','-y',...options,out],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
};
const pic=(p,c='purple')=>make(['-f','lavfi','-i','color=c='+c+':s=96x128','-frames:v','1','-threads','1'],p);
const vid=(p,d=5)=>make(['-f','lavfi','-i','testsrc2=size=96x128:rate=25:duration='+d,'-c:v','libx264','-threads','1','-pix_fmt','yuv420p'],p);
const hash=async f=>createHash('sha256').update(await readFile(f)).digest('hex');
function timeline(brief){
 const board=[],locked=[],scenes=[];
 for(let i=0;i<2;i++){
  const id='scene-'+i,startMs=i*5000,endMs=startMs+5000,mode=i===0?'opening':'cut',refs=['hero'];
  const d={id,startMs,endMs,sectionId:'score-1',energy:'medium',singing:false,vocalActivity:'absent'};
  const edit={transition:'cut',durationMs:0,atMs:startMs};
  locked.push({...d,firstFrameReferenceId:null,policy:{generator:'minimax',referenceIds:refs,continuityMode:mode,editTransition:'cut',editDurationMs:0}});
  board.push({id,startMs,endMs,referenceIds:refs,approvedOpeningFrameId:null,inputRevision:D,dependsOnShotId:null,transition:edit,lipSync:'none'});
  scenes.push({...d,edit,generator:'minimax',enginePrompt:brief+'\n\nPreserve artist identity and the approved set.',continuity:{referenceIds:refs,mode,fromSceneId:null},lipSync:'none'});
 }
 return compileTimeline({dispatchAllowed:false,previewOnly:true,planningInput:{scenes:locked,music:{durationMs:10000},format:'vertical',references:[{id:'hero'}],creativeBrief:brief},
  visual:{board,review:{status:'owner-review-required'}},plan:{scenes,creativeBrief:brief}});
}
async function withDemo(f){
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'oacaa-recover-test-')));
 let time=10000;const clock=()=>time;
 const roots=[];
 try {
  const still=path.join(root,'micro.png');pic(still);const s=await hash(still);
  const req=(i=0,revisionId='one',brief='Keep the approved artist and setting.',ceiling=130)=>{
   const t=timeline(brief);
   const job=compileQualificationJob({...scope,revisionId,now:clock(),revisionDigest:D,timeline:t,ceilingMinor:ceiling,
    priceBook:{currency:'USD',quoteId:'fake-local',verifiedAt:clock(),expiresAt:clock()+69120000,fixedFeeMinor:0,fiveSecondMinor:{minimax:46}},
    assetManifest:{...scope,revisionDigest:D,refs:[{id:'hero',sha256:s}]}});
   assert.equal(job.blockers.length,0);
   return {job,timeline:t,shotId:job.shots[i].shotId,planDigest:D,approvedAssets:{hero:{kind:'reference',path:still,expectedSha256:s}},approvalHandle:'armed-mock-by-operator'};
  };
  const open=(hybrid,extras={})=>{
   const a=openFutureRenderPort({root,clock,hybrid,
    authorize:async(h,c)=>h==='armed-mock-by-operator'?{authorized:true,mode:'paid-qualified',planDigest:c.planDigest,contractDigest:c.contractDigest,
     shotId:c.shotId,renderKey:c.renderKey,approvalId:'mock-owner-one',providerCapEnforceable:true,retryLimit:0,assetDisclosureApproved:true,
     totalCeilingMinor:120,variableRendererQualified:true,expiresAt:clock()+60000}:null,
    authorizeMonitor:async(h,c)=>h==='read-mock-by-operator'?{authorized:true,mode:'paid-clip-monitor',...c,operator:'owner-fixture',expiresAt:clock()+60000,
     providerReadApproved:true,receiptReconciliationApproved:true,privateClipRetentionApproved:true}:null,...extras});
   roots.push(a);return a;
  };
  await f({root,req,open,clock,advance:n=>{time+=n;}});
 } finally {
  for(const a of roots)try{a.close();}catch{}
  await rm(root,{recursive:true,force:true});
 }
}
const monitor=x=>({...scope,renderKey:x.timeline.shots.find(s=>s.id===x.shotId).renderKey,monitorHandle:'read-mock-by-operator'});

test('lost receipt remains held after reopen, needs bound evidence, then polls and delivers a private fingerprinted clip once',()=>withDemo(async({root,req,open})=>{
 const x=req(),m=monitor(x),clip=path.join(root,'approved-fixture.mp4');vid(clip);
 let submits=0,polls=0,downloads=0;
 const hybrid={
  submit:async()=>{submits++;throw Object.assign(Error('fake lost response'),{providerReceipt:'candidate'});},
  status:async id=>{polls++;assert.equal(id,'minimax:max:confirmed');return {status:'ready'};},
  download:async(id,dest)=>{downloads++;assert.equal(id,'minimax:max:confirmed');await copyFile(clip,dest);}
 };
 const prior=open(hybrid);
 assert.equal((await prior.submitApprovedShot(x)).status,'held-for-reconciliation');
 prior.close();
 const port=open(hybrid,{reconcileProviderAttempt:async(token,c)=>{
  assert.equal(c.unverifiedReceiptHint,'minimax:max:candidate');
  return {independentlyVerified:true,outcome:'accepted',effectDigest:token==='right-evidence'?c.effectDigest:D,endpoint:c.endpoint,receiptId:'minimax:max:confirmed'};
 }});
 const bad={...m,monitorHandle:'wrong'};
 await assert.rejects(port.pollShot(bad),/monitor approval/);
 await assert.rejects(port.downloadShot({...m,tenantId:'other'}),/No exact/);
 assert.equal(polls,0);
 assert.equal((await port.pollShot(m)).status,'held-for-reconciliation');
 assert.equal((await port.recoverShot({...m,reconciliationEvidenceHandle:'mismatch'})).receiptBound,false);
 assert.equal((await port.recoverShot({...m,reconciliationEvidenceHandle:'right-evidence'})).receiptBound,true);
 assert.equal((await port.recoverShot({...m,reconciliationEvidenceHandle:'not-used'})).status,'queued');
 assert.equal((await port.submitApprovedShot(x)).duplicatePrevented,true);assert.equal(submits,1);
 assert.equal((await port.pollShot(m)).status,'ready');assert.equal(polls,1);
 const media=await port.downloadShot({...m,destination:'/non-authoritative.mp4'});
 assert.equal(media.verifiedPrivateClip,true);
 assert.equal(media.creativeQualityVerified,false);
 assert.equal(media.privateMedia.sha256,await hash(clip));
 assert.equal(media.privateMedia.durationMs,5000);
 assert.equal((await lstat(media.privateMedia.path)).mode&0o077,0);
 const again=await port.downloadShot(m);
 assert.equal(again.idempotentReuse,true);assert.equal(downloads,1);
}));

test('grace window and late response cannot overwrite an independently reconciled receipt',()=>withDemo(async({req,open,advance})=>{
 const x=req(),m=monitor(x);
 let wake,start;
 const admitted=new Promise(r=>{start=r;});
 const bridge={submit:async()=>{start();return new Promise(resolve=>{wake=resolve;});},
  status:async id=>{assert.equal(id,'minimax:max:recovered');return {status:'processing'};}};
 const p=open(bridge),r=open(bridge,{reconcileProviderAttempt:async(_h,c)=>({independentlyVerified:true,outcome:'accepted',effectDigest:c.effectDigest,endpoint:c.endpoint,receiptId:'minimax:max:recovered'})});
 const pending=p.submitApprovedShot(x);await admitted;
 try{
  assert.equal((await r.recoverShot({...m,reconciliationEvidenceHandle:'answer'})).monitoring,'submit-may-be-in-progress');
  advance(900001);
  assert.equal((await r.recoverShot({...m,reconciliationEvidenceHandle:'answer'})).status,'queued');
  wake({status:'queued',id:'minimax:max:late-transport-response'});
  assert.equal((await pending).duplicatePrevented,true);
  assert.equal((await r.pollShot(m)).status,'processing');
 }finally{wake?.({status:'queued',id:'minimax:max:late-transport-response'});await pending;}
}));

test('uncertain effect blocks a differently hashed revision of the same logical shot, never grants budget back',()=>withDemo(async({req,open})=>{
 const one=req(),changed=req(0,'two','Same scene, altered cinematography.'),distinct=req(1,'two','Same scene, altered cinematography.');
 let submits=0;
 const p=open({submit:async()=>{submits++;throw Error('unknown');}});
 await p.submitApprovedShot(one);
 assert.equal((await p.submitApprovedShot(changed)).duplicatePrevented,true);
 assert.equal((await p.submitApprovedShot(distinct)).status,'held-for-reconciliation');
 assert.equal(submits,2);
}));

test('a hostile private output path and an undersized downloaded clip cannot qualify',()=>withDemo(async({root,req,open,advance})=>{
 const x=req(),m=monitor(x),fixture=path.join(root,'short.mp4');vid(fixture,2);
 let files=0;
 const p=open({submit:async()=>({status:'queued',id:'minimax:max:matches'}),status:async()=>({status:'ready'}),
  download:async(_id,dest)=>{files++;if(files===1)await symlink(fixture,dest);else await copyFile(fixture,dest);}});
 await p.submitApprovedShot(x);
 await p.pollShot(m);
 assert.equal((await p.downloadShot(m)).monitoring,'private-clip-needs-review');
 assert.equal((await p.downloadShot(m)).monitoring,'private-download-already-held');
 advance(900001);
 assert.equal((await p.downloadShot(m)).verifiedPrivateClip,false);
 assert.equal((await p.inspectShot(m)).status,'ready');
 assert.equal(files,2);
}));
