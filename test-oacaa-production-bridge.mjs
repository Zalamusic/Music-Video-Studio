import test from 'node:test';
import assert from 'node:assert/strict';
import {compileTimeline} from './intelligence/oacaa/timeline.mjs';
import {qualificationProviderContracts,compileQualificationJob,validateQualificationReceipt} from './intelligence/oacaa/production-bridge.mjs';
import {configuredProductionBudget} from './customer-production-capabilities.mjs';
import {MINIMAX_MODEL} from './cutloopz-minimax-adapter.mjs';
import {LTX_MODEL} from './cutloopz-ltx-adapter.mjs';
import {KLING_MODEL} from './cutloopz-kling-adapter.mjs';

const D='c'.repeat(64);
const brief='Preserve the exact approved creative direction, but keep the private brief out of the projection.';
const now=1_000_000;
function timeline({lens=[7000,5500,5000],engines=['minimax','ltx','kling'],refsCount=1,startLtx=true,review='owner-review-required'}={}){
 let cursor=0;
 const locked=[],board=[],scenes=[];
 for(const [i,duration] of lens.entries()){
  const startMs=cursor,endMs=cursor+duration,id='shot-'+i,generator=engines[i];
  const refs=Array.from({length:i===0?refsCount:1},(_,j)=>'ref-'+j);
  const singing=generator==='ltx',lipSync=singing?'isolated-vocal':'none',mode=i===0?'opening':'cut';
  const first=generator==='kling'||(singing&&startLtx)?refs[0]:null;
  const dt={id,startMs,endMs,sectionId:'s',energy:'medium',vocalActivity:singing?'present':'unknown',singing};
  const edit={transition:'cut',durationMs:0,atMs:startMs};
  locked.push({...dt,firstFrameReferenceId:first,policy:{generator,referenceIds:refs,continuityMode:mode,editTransition:'cut',editDurationMs:0}});
  scenes.push({...dt,generator,edit,enginePrompt:brief+'\n\nKeep the same appearance.',lipSync,
   continuity:{fromSceneId:null,mode,referenceIds:refs},approvedVocalWindows:singing?[{startMs,endMs}]:[]});
  board.push({id,startMs,endMs,referenceIds:refs,approvedOpeningFrameId:first,dependsOnShotId:null,transition:edit,lipSync,inputRevision:D});
  cursor=endMs;
 }
 return compileTimeline({dispatchAllowed:false,previewOnly:true,
  visual:{board,review:{status:review}},
  planningInput:{scenes:locked,music:{durationMs:cursor},creativeBrief:brief,format:'vertical',
   references:['ref-0','ref-1','ref-2'].map(id=>({id}))},
  plan:{scenes,creativeBrief:brief}});
}
function input(options={}){
 return {tenantId:'tenant',projectId:'project',revisionId:'rev',revisionDigest:D,now,ceilingMinor:300,
  timeline:timeline(options),priceBook:{currency:'USD',quoteId:'quote',verifiedAt:now-1,expiresAt:now+1000,
   fixedFeeMinor:9,fiveSecondMinor:{ltx:51,minimax:46,kling:53}},
  assetManifest:{tenantId:'tenant',projectId:'project',revisionDigest:D,
   refs:['ref-0','ref-1','ref-2'].map(id=>({id,sha256:D})),isolatedVocal:{id:'isolated',sha256:D,
    startMs:0,durationMs:18000,sampleRate:24000,kind:'artist-isolated-vocal'}}};
}
const receipt=(job,idx=0,state='IN_QUEUE')=>{const shot=job.shots[idx];return {
 version:1,kind:'oacaa-offline-receipt-fixture',simulated:true,state,requestId:'mock-receipt',contractDigest:job.contractDigest,
 revisionDigest:job.revisionDigest,shotProjectionDigest:shot.shotProjectionDigest,endpoint:shot.endpoint,shotId:shot.shotId};};
test('shared endpoint labels and production price floors agree with existing adapters',()=>{
 assert.deepEqual(['minimax','ltx','kling'].map(x=>qualificationProviderContracts[x].endpoint),[MINIMAX_MODEL,LTX_MODEL,KLING_MODEL]);
 const env={CUTLOOPZ_PRICING_VERIFIED:'true',CUTLOOPZ_MINIMAX_5S_USD:'0.46',CUTLOOPZ_LTX_5S_USD:'0.51',CUTLOOPZ_KLING_5S_USD:'0.53'};
 const actual=configuredProductionBudget(env).prices;
 for(const [model,config] of Object.entries(qualificationProviderContracts))assert.equal(config.fiveSecondMinorFloor,Math.round(actual[model]*100));
});
test('variable clean timeline projects three model-specific symbolic forms with exact audio samples, no real calls',()=>{
 const in_=input(),j=compileQualificationJob(in_),[m,l,k]=j.shots;
 assert.equal(j.quote.estimatedMinor,9+46*2+51*2+53);
 assert.equal(m.endpoint,MINIMAX_MODEL);
 assert.equal(m.symbolicInput.duration,7);
 assert.equal(m.symbolicInput.resolution,'768P');
 assert.equal(m.symbolicInput.prompt_expansion_mode,'disabled');
 assert.equal(m.symbolicInput.reference_image_urls[0].artifactId,'ref-0');
 assert.equal(l.endpoint,LTX_MODEL);
 assert.equal(l.symbolicInput.aspect_ratio,'9:16');
 assert.equal(l.symbolicInput.audio_url.startSample,168000);
 assert.equal(l.symbolicInput.audio_url.sampleCount,132000);
 assert.ok(!Object.hasOwn(l.symbolicInput,'duration'));
 assert.equal(k.endpoint,KLING_MODEL);
 assert.equal(k.symbolicInput.duration,'5');
 assert.equal(k.symbolicInput.start_image_url.artifactId,'ref-0');
 assert.equal(k.symbolicInput.generate_audio,false);
 assert.equal(j.qualificationStatus,'structural-review-only');
 assert.equal(j.sendAllowed,false);
 assert.equal(j.liveDispatchAllowed,false);
 assert.equal(j.productionCalls,0);
 assert.equal(j.actualRendererQualified,false);
 assert.equal(j.coordinatorGridCompatible,false);
 assert.equal(j.quote.actualCostMinor,null);
 assert.equal(j.quote.providerCapVerified,false);
 assert.equal(compileQualificationJob(in_).contractDigest,j.contractDigest);
 assert.ok(!JSON.stringify(j).includes(brief));
 assert.throws(()=>{l.symbolicInput.audio_url.sampleRate=1;},TypeError);
});
test('five-second grid fit does not create renderer qualification or dispatch permission',()=>{
 const j=compileQualificationJob(input({lens:[5000,5000,5000]}));
 assert.equal(j.coordinatorGridCompatible,true);
 assert.equal(j.actualRendererQualified,false);
 assert.equal(j.sendAllowed,false);
});
test('budget is based on all source milliseconds, keeps unknown charge explicit and blocks stale/missing prices',()=>{
 const q=input();
 assert.throws(()=>compileQualificationJob({...q,now:1001001}),{code:'PRICE_BOOK_MISSING_OR_STALE'});
 assert.throws(()=>compileQualificationJob({...q,priceBook:{...q.priceBook,fiveSecondMinor:{ltx:50}}}),{code:'PRICE_BELOW_CUSTOMER_FLOOR'});
 const u=compileQualificationJob({...q,priceBook:{...q.priceBook,fiveSecondMinor:{kling:53,minimax:46}}});
 assert.equal(u.quote.estimatedMinor,null);
 assert.ok(u.blockers.some(b=>b.code==='INCOMPLETE_COST_PROJECTION'));
 const b=compileQualificationJob({...q,ceilingMinor:250});
 assert.ok(b.blockers.some(x=>x.code==='ESTIMATED_BUDGET_EXCEEDED'));
 assert.equal(b.qualificationStatus,'blocked');
});
test('preserves review blockers and does not substitute unapproved fields, vocal tracks or refs',()=>{
 const q=input({refsCount:3,startLtx:false,review:'blocked'});
 const j=compileQualificationJob({...q,assetManifest:{...q.assetManifest,isolatedVocal:null}});
 for(const code of ['PREPRODUCTION_BLOCKED','MINIMAX_REFERENCE_LIMIT','LTX_APPROVED_START_FRAME_REQUIRED','LTX_ALIGNED_ISOLATED_VOCAL_REQUIRED'])
  assert.ok(j.blockers.some(b=>b.code===code));
 assert.deepEqual(j.shots[0].reviewOnlyReferenceIds,['ref-2']);
 assert.throws(()=>compileQualificationJob({...q,assetManifest:{...q.assetManifest,tenantId:'other'}}),{code:'ASSET_SCOPE_INVALID'});
 assert.throws(()=>compileQualificationJob({...q,assetManifest:{...q.assetManifest,refs:[]}}),{code:'ASSET_SCOPE_INVALID'});
 assert.throws(()=>compileQualificationJob({...q,assetManifest:{...q.assetManifest,refs:[{id:'ref-0',sha256:D,url:'https://private.invalid'}]}}),{code:'ASSET_REF_INVALID'});
 assert.throws(()=>compileQualificationJob({...q,timeline:{...q.timeline,durationMs:q.timeline.durationMs+1}}),{code:'TIMELINE_CONTEXT_INVALID'});
});
test('synthetic receipts bound to immutable job and shot permit neither retry nor provider origin claims',()=>{
 const j=compileQualificationJob(input());
 const check=r=>validateQualificationReceipt(r,{job:j,shotId:'shot-0'});
 const unknown=check(receipt(j,0,'UNKNOWN'));
 assert.equal(unknown.action,'hold-for-manual-reconciliation');
 assert.equal(unknown.retryAllowed,false);
 assert.equal(unknown.providerOriginVerified,false);
 assert.equal(check(receipt(j,0,'COMPLETED')).action,'require-decoded-media-and-human-QC');
 for(const x of [{requestId:'real-opaque'},{shotId:'shot-1'},{simulated:false},{videoUrl:'https://private.invalid'},{endpoint:KLING_MODEL},{contractDigest:D}]){
  assert.throws(()=>check({...receipt(j),...x}),{code:'MATCHED_OFFLINE_RECEIPT_REQUIRED'});
 }
 assert.throws(()=>validateQualificationReceipt(receipt(j),{job:{...j,actualRendererQualified:true},shotId:'shot-0'}),{code:'JOB_DIGEST_MISMATCH'});
});
