// Offline-only provider contract projection. No HTTP, credentials, URL resolver,
// adapter imports, live submit, status polling, or downloadable media.
import {fingerprint,isObject,sha256,stageId,supportedKeys} from './canonical.mjs';

const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x);
const ms=(x,a=0,b=360000)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const amount=x=>ms(x,0,1_000_000_000);
const exactly=(x,keys)=>supportedKeys(x,keys)&&Object.keys(x).length===keys.length;
const require=(x,code)=>{if(!x)throw Object.assign(Error('OACAA qualification: '+code),{code});};
const urls={
 minimax:'https://fal.ai/models/minimax/h3-max/reference-to-video/api',
 ltx:'https://fal.ai/models/fal-ai/ltx-2.3/audio-to-video/api',
 kling:'https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video/api'
};
export const qualificationProviderContracts=freeze({
 minimax:{endpoint:'minimax/h3-max/reference-to-video',officialSchema:urls.minimax,
  customerSubset:'2–10 seconds in whole seconds for OBIN; at most two owned identity/wardrobe stills and one optional opening image, 768P with no prompt expansion',
  fiveSecondMinorFloor:46},
 ltx:{endpoint:'fal-ai/ltx-2.3/audio-to-video',officialSchema:urls.ltx,
  customerSubset:'2–10 second exact 24 kHz mono PCM interval from an artist-isolated aligned vocal plus approved start still',
  fiveSecondMinorFloor:51},
 kling:{endpoint:'fal-ai/kling-video/v3/standard/image-to-video',officialSchema:urls.kling,
  customerSubset:'exactly five seconds, prepared starting canvas and no native audio, Elements, multishot or added frames',
  fiveSecondMinorFloor:53}
});
const checks=['revisionDigest','contractDigest','shotProjectionDigest','endpoint','shotId'];
const quoteKeys=['currency','quoteId','verifiedAt','expiresAt','fiveSecondMinor','fixedFeeMinor'];
const quoteAgeLimit=7*24*60*60*1000;
function vettedQuote(book,now){
 require(exactly(book,quoteKeys)&&book.currency==='USD'&&stageId(book.quoteId)&&
  ms(now,0,Number.MAX_SAFE_INTEGER)&&ms(book.verifiedAt,0,now)&&
  ms(book.expiresAt,now+1,Number.MAX_SAFE_INTEGER)&&book.expiresAt-book.verifiedAt<=quoteAgeLimit&&
  amount(book.fixedFeeMinor)&&supportedKeys(book.fiveSecondMinor,Object.keys(qualificationProviderContracts)),
  'PRICE_BOOK_MISSING_OR_STALE');
 for(const [engine,rate] of Object.entries(book.fiveSecondMinor)){
  require(amount(rate)&&rate>=qualificationProviderContracts[engine].fiveSecondMinorFloor,'PRICE_BELOW_CUSTOMER_FLOOR');
 }
 return book;
}
function verifiedAssets(manifest,t,p,d){
 require(supportedKeys(manifest,['tenantId','projectId','revisionDigest','refs','isolatedVocal'])&&manifest.tenantId===t&&
  manifest.projectId===p&&manifest.revisionDigest===d&&Array.isArray(manifest.refs)&&manifest.refs.length>0&&manifest.refs.length<=72,
  'ASSET_SCOPE_INVALID');
 const refs=new Map();
 for(const a of manifest.refs){
  require(exactly(a,['id','sha256'])&&validId(a.id)&&sha256(a.sha256)&&!refs.has(a.id),'ASSET_REF_INVALID');
  refs.set(a.id,{id:a.id,sha256:a.sha256});
 }
 const vocal=manifest.isolatedVocal??null;
 if(vocal!==null){
  require(exactly(vocal,['id','sha256','sampleRate','durationMs','startMs','kind'])&&validId(vocal.id)&&
   sha256(vocal.sha256)&&vocal.sampleRate===24000&&vocal.kind==='artist-isolated-vocal'&&vocal.startMs===0&&
   ms(vocal.durationMs,2000,360000)&&!refs.has(vocal.id),'ISOLATED_VOCAL_BINDING_INVALID');
 }
 return {refs,vocal};
}
function scanTimeline(t){
 require(isObject(t)&&t.version===1&&t.kind==='oacaa-variable-timeline'&&t.sendAllowed===false&&t.productionCalls===0&&
  ['vertical','landscape'].includes(t.format)&&ms(t.durationMs,10000)&&Array.isArray(t.shots)&&t.shots.length>=1&&t.shots.length<=72&&
  ['blocked','owner-review-required'].includes(t.visualReview)&&
  t.soundtrack?.preserve===true&&t.soundtrack.startMs===0&&t.soundtrack.endMs===t.durationMs,
  'TIMELINE_CONTEXT_INVALID');
 const {contractFingerprint,...body}=t;
 require(sha256(contractFingerprint)&&fingerprint(body)===contractFingerprint,'TIMELINE_DIGEST_MISMATCH');
 return t;
}
const image=a=>({artifactId:a.id,sha256:a.sha256,resolve:'not-available-in-qualification'});
const ref=(id,refs)=>{const a=refs.get(id);require(a,'MISSING_APPROVED_REFERENCE');return image(a);};
const shotBodyHash=(s,t)=>fingerprint({
 format:t.format,engine:s.engine,source:{sourceMs:s.sourceMs,trimInMs:s.trimInMs},
 boardInputRevision:s.boardInputRevision,frame:s.firstFrameReferenceId,refs:s.referenceIds,prompt:s.generatorPrompt
});

/** Exact symbolic descriptors only. VerifiedAt binds a trusted curated price
 * book supplied by the private caller; this code cannot verify an invoice, data
 * rights, source pixels, provider revisions, capabilities in real footage, or a
 * hard account cap. A symbolic reference is not a URL or upload authorization.
 */
export function compileQualificationJob({tenantId,projectId,revisionId,revisionDigest,timeline,assetManifest,priceBook,ceilingMinor,now=Date.now()}={}){
 require([tenantId,projectId,revisionId].every(stageId)&&sha256(revisionDigest)&&amount(ceilingMinor),'PROJECT_REVISION_SCOPE_INVALID');
 const tl=scanTimeline(timeline),quote=vettedQuote(priceBook,now),{refs,vocal}=verifiedAssets(assetManifest,tenantId,projectId,revisionDigest);
 const aspect=tl.format==='vertical'?'9:16':'16:9',seen=new Set(),blockers=[];
 if(tl.visualReview==='blocked')blockers.push({code:'PREPRODUCTION_BLOCKED',scope:'project'});
 let at=0,estimate=quote.fixedFeeMinor;
 const shots=tl.shots.map(s=>{
  require(isObject(s)&&validId(s.id)&&!seen.has(s.id)&&ms(s.startMs)&&s.startMs===at&&ms(s.endMs,at+1,tl.durationMs)&&
   ms(s.sourceMs,2000,10000)&&ms(s.trimInMs,0,10000)&&ms(s.trimOutMs,0,10000)&&s.sourceMs===s.endMs-s.startMs+s.trimInMs+s.trimOutMs&&
   Object.hasOwn(qualificationProviderContracts,s.engine)&&Array.isArray(s.referenceIds)&&s.referenceIds.length>=1&&s.referenceIds.length<=12&&
   new Set(s.referenceIds).size===s.referenceIds.length&&s.referenceIds.every(validId)&&
   (s.firstFrameReferenceId===null||s.referenceIds.includes(s.firstFrameReferenceId))&&
   typeof s.generatorPrompt==='string'&&s.generatorPrompt.trim().length>0&&s.generatorPrompt.length<=5000&&
   sha256(s.boardInputRevision)&&sha256(s.renderKey)&&shotBodyHash(s,tl)===s.renderKey&&
   ['none','isolated-vocal'].includes(s.lipSync)&&((s.lipSync==='isolated-vocal')===(s.engine==='ltx'))&&
   (s.continuityFromShotId===null||seen.has(s.continuityFromShotId)),
   'SHOT_CONTRACT_INVALID');
  seen.add(s.id);at=s.endMs;
  const provider=qualificationProviderContracts[s.engine],refsIn=s.referenceIds.map(id=>ref(id,refs)),
   still=s.firstFrameReferenceId===null?null:ref(s.firstFrameReferenceId,refs);
  const add=code=>blockers.push({code,scope:s.id});
  const promptPrefix=s.engine==='minimax'?'Image 1 anchors the lead identity. ':'';
  const promptSha256=fingerprint(promptPrefix+s.generatorPrompt);
  // Keys mirror the supported subset, but values remain typed local bindings;
  // these descriptors are not serializable provider request bodies.
  const prompt={sha256:promptSha256,source:'private-approved-timeline'};
  let symbolicInput,consumerPrep='none',retainedAsReviewOnly=[];
  if(s.engine==='minimax'){
   require(s.sourceMs%1000===0,'MINIMAX_WHOLE_SECOND_POLICY');
   if(refsIn.length>2)add('MINIMAX_REFERENCE_LIMIT');
   symbolicInput={prompt,duration:s.sourceMs/1000,resolution:'768P',aspect_ratio:aspect,
    reference_image_urls:refsIn.slice(0,2),prompt_expansion_mode:'disabled',enable_safety_checker:true,...(still?{image_url:still}:{})};
   retainedAsReviewOnly=refsIn.slice(2);
   consumerPrep='provider-still-aspect-0.4-to-2.5-max-side-1024';
  }else if(s.engine==='kling'){
   require(s.sourceMs===5000,'KLING_FIVE_SECOND_POLICY');
   if(!still)add('KLING_APPROVED_START_FRAME_REQUIRED');
   symbolicInput={prompt,start_image_url:still,duration:'5',generate_audio:false,enable_safety_checker:true};
   retainedAsReviewOnly=refsIn.filter(x=>x.artifactId!==still?.artifactId);
   consumerPrep='same-aspect-canvas-pad-no-crop';
  }else {
   require(s.trimInMs===0&&s.trimOutMs===0,'LTX_EXACT_AUDIO_WINDOW_REQUIRED');
   if(!still)add('LTX_APPROVED_START_FRAME_REQUIRED');
   if(!vocal||vocal.durationMs<s.endMs)add('LTX_ALIGNED_ISOLATED_VOCAL_REQUIRED');
   symbolicInput={prompt,image_url:still,audio_url:vocal?{...image(vocal),sampleRate:24000,channels:1,
    startSample:s.startMs*24,sampleCount:s.sourceMs*24,codec:'pcm_s16le'}:null,aspect_ratio:aspect,enable_safety_checker:true};
   retainedAsReviewOnly=refsIn.filter(x=>x.artifactId!==still?.artifactId);
   consumerPrep='exact-ffmpeg-sample-trim-and-still-normalization';
  }
  if(s.engine!=='minimax'&&retainedAsReviewOnly.length)add('GENERATOR_CAN_ONLY_USE_THE_APPROVED_START_STILL');
  const ceiling=quote.fiveSecondMinor[s.engine];
  if(ceiling===undefined)add('NO_VERIFIED_MODE_RATE');
  const estimatedMinor=ceiling===undefined?null:Math.ceil(s.sourceMs/5000)*ceiling;
  if(estimatedMinor!==null)estimate+=estimatedMinor;
  const body={shotId:s.id,revisionDigest,endpoint:provider.endpoint,renderKey:s.renderKey,
   startMs:s.startMs,endMs:s.endMs,requestedSourceMs:s.sourceMs,trimInMs:s.trimInMs,trimOutMs:s.trimOutMs,
   reviewOnlyReferenceIds:retainedAsReviewOnly.map(x=>x.artifactId),symbolicInput,consumerPrep,
   continuityFromShotId:s.continuityFromShotId,estimatedMinor,providerAudioDiscarded:true};
  return {...body,shotProjectionDigest:fingerprint(body)};
 });
 require(at===tl.durationMs,'TIMELINE_DOES_NOT_COVER_SCORE');
 const incomplete=shots.some(s=>s.estimatedMinor===null);
 require(amount(estimate),'ESTIMATE_OVERFLOW');
 if(incomplete||estimate>ceilingMinor)blockers.push({code:incomplete?'INCOMPLETE_COST_PROJECTION':'ESTIMATED_BUDGET_EXCEEDED',scope:'project'});
 // The staged coordinator normally builds fixed five-second shots. Provider
 // duration flexibility does not qualify variable editorial assembly/dispatch.
 const coordinatorGridCompatible=shots.every(s=>s.requestedSourceMs===5000&&s.startMs%5000===0&&s.endMs-s.startMs===5000&&s.trimInMs===0&&s.trimOutMs===0)&&!(tl.inserts?.length);
 const output={version:1,kind:'oacaa-offline-provider-qualification',tenantId,projectId,revisionId,revisionDigest,
  sourceTimelineDigest:tl.contractFingerprint,format:tl.format,durationMs:tl.durationMs,shots,
  quote:{currency:'USD',quoteId:quote.quoteId,verifiedAt:quote.verifiedAt,expiresAt:quote.expiresAt,priceBookDigest:fingerprint(quote),
   estimatedMinor:incomplete?null:estimate,ceilingMinor,localEstimateOnly:true,actualCostMinor:null,providerCapVerified:false},
  blockers,qualificationStatus:blockers.length?'blocked':'structural-review-only',coordinatorGridCompatible,
  actualRendererQualified:false,sendAllowed:false,liveDispatchAllowed:false,productionCalls:0};
 return freeze({...output,contractDigest:fingerprint(output)});
}

/** Checks only a synthetic, already offline envelope. Does not accept raw fal
 * payloads, video URLs/auth data, assert origin, or settle real charges. */
export function validateQualificationReceipt(input,{job,shotId}={}){
 require(job?.kind==='oacaa-offline-provider-qualification'&&job.sendAllowed===false&&job.productionCalls===0,
  'OFFLINE_QUALIFICATION_REQUIRED');
 const {contractDigest,...body}=job;
 require(sha256(contractDigest)&&fingerprint(body)===contractDigest&&Array.isArray(job.shots),'JOB_DIGEST_MISMATCH');
 const shot=job.shots.find(s=>s.shotId===shotId);
 require(shot&&exactly(input,['version','kind',...checks,'requestId','state','simulated'])&&input.version===1&&
  input.kind==='oacaa-offline-receipt-fixture'&&input.simulated===true&&
  input.revisionDigest===job.revisionDigest&&input.contractDigest===contractDigest&&
  input.shotProjectionDigest===shot.shotProjectionDigest&&input.endpoint===shot.endpoint&&input.shotId===shotId&&
  typeof input.requestId==='string'&&/^mock-[A-Za-z0-9_-]{1,72}$/.test(input.requestId)&&
  ['IN_QUEUE','IN_PROGRESS','COMPLETED','UNKNOWN'].includes(input.state),'MATCHED_OFFLINE_RECEIPT_REQUIRED');
 return freeze({kind:'oacaa-fixture-receipt-validation',shotId,requestId:input.requestId,state:input.state,
  action:input.state==='UNKNOWN'?'hold-for-manual-reconciliation':input.state==='COMPLETED'?'require-decoded-media-and-human-QC':'wait-confirmed-fixture',
  contractDigest,shotProjectionDigest:shot.shotProjectionDigest,simulated:true,retryAllowed:false,
  providerOriginVerified:false,renderedMediaVerified:false,actualBillVerified:false,sendAllowed:false});
}
