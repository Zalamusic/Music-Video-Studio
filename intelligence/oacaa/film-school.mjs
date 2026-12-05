// OBIN operator-side audiovisual research. Discovery, local study, and optional
// consented image reasoning are strictly separate; no downloader or player interception.
import {createHash} from 'node:crypto';
import {analyzeFilmShots} from './film-shot-analysis.mjs';
import {analyzeFilmAudio} from './film-audio-analysis.mjs';
import {collectMediaEvidence,getApprovedMediaFrame} from './media-evidence.mjs';
import {buildFilmObservationRequest,bindFilmObservationImages,validateFilmObservations,combineFilmObservationEvidence} from './film-observations.mjs';
import {normalizeFilmGenre} from './film-memory.mjs';
import {fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';

const maxMs=180000;
const sources=['owned','youtube','vevo','publisher','licensed-archive'];
const reasons=['owned-original','licensed-source-delivery','platform-authorized-export'];
const requestKeys=['referenceId','genre','source','materialBasis','rightsDigest','discloseFrames','asset','authorizedVocalCues','authorizedIsolatedVocal','autoValidation'];
export function requireAuthorizedFilm(input){
 if(!supportedKeys(input,requestKeys)||!stageId(input.referenceId)||typeof input.genre!=='string'||input.genre.length>60||
   !sources.includes(input.source)||!reasons.includes(input.materialBasis)||!sha256(input.rightsDigest)||
   (input.discloseFrames!==undefined&&typeof input.discloseFrames!=='boolean')||
   (input.autoValidation!==undefined&&(!supportedKeys(input.autoValidation,['independentSourceDigest'])||
     !sha256(input.autoValidation.independentSourceDigest)))||
   !supportedKeys(input.asset,['id','kind','path','expectedSha256'])||input.asset.id!==input.referenceId||
   input.asset.kind!=='video'||!sha256(input.asset.expectedSha256)||typeof input.asset.path!=='string'||
   /^(?:https?|file|ftp|data):/i.test(input.asset.path)||input.asset.path.includes('\x00')||
   (input.materialBasis==='owned-original'&&input.source!=='owned'))
  throw Error('Film study needs exact locally delivered authorized media and a reviewed rights record; a link or listing is not permission');
 return input;
}
function makeStudyCandidates(shots,audio){
 const out=[];
 if(shots.shots.length>=2)out.push({techniqueId:'visual-bookend-frames',basis:'visual-sampling',observation:'Use contrasting shot boundaries as a cue to compare picture continuity; no inferred editing intention.'});
 if(shots.shots.some(s=>s.composition||s.cameraFrameMotion))out.push({techniqueId:'visual-world-anchor',basis:'visual-sampling',observation:'Check coarse light/framing shifts against motivated geography; no subject or lighting setup identified.'});
 const beats=audio?.rhythm?.beatMs??audio?.beatTimesMs??audio?.beatsMs??audio?.beatMs??audio?.music?.beatTimesMs??audio?.timing?.beatTimesMs??[];
 if(Array.isArray(beats)&&beats.length>=4&&shots.boundaries.filter(b=>b.used===true).length>=2)
  out.push({techniqueId:'visual-rhythm-performance',basis:'audio-timing',observation:'Review the measured proximity between edit candidates and score events, not the original editor’s intent.'});
 return out;
}
export function createFilmSchool({root,memory,reasoner,reasoningLedger,discoverer}={}){
 if(typeof root!=='string'||!root.startsWith('/'))throw Error('Private Film School root required');
 async function study(input){
  const checked=requireAuthorizedFilm(input);
  const envelope=await collectMediaEvidence({root,assets:[checked.asset]});
  const evidence=envelope.assets[0];
  if(evidence.sha256!==checked.asset.expectedSha256||!Number.isFinite(evidence.durationMs)||evidence.durationMs>maxMs)throw Error('Film study clip bytes or bounded duration changed');
  const measuredShots=await analyzeFilmShots({root,asset:{id:checked.asset.id,path:checked.asset.path,expectedSha256:checked.asset.expectedSha256}});
  if(measuredShots.sha256!==evidence.sha256||Math.abs(measuredShots.durationMs-evidence.durationMs)>120||
   !Array.isArray(measuredShots.shots)||!measuredShots.shots.length||!Array.isArray(measuredShots.boundaries))throw Error('Film study evidence disagrees with the approved source');
  const cutsMs=measuredShots.boundaries.filter(b=>b.used===true).map(b=>b.atMs);
   let authorizedIsolatedVocal;
  if(checked.authorizedIsolatedVocal!==undefined){
   const v=checked.authorizedIsolatedVocal;
   if(!supportedKeys(v,['authorized','aligned','rightsDigest','asset','reviewedWordTimes'])||v.authorized!==true||v.aligned!==true||!sha256(v.rightsDigest)||
    !supportedKeys(v.asset,['id','kind','path','expectedSha256'])||v.asset.kind!=='audio'||!stageId(v.asset.id)||
    !sha256(v.asset.expectedSha256)||v.asset.expectedSha256===evidence.sha256)
    throw Error('An independently approved aligned isolated-vocal asset is required');
   const vocalEvidence=await collectMediaEvidence({root,assets:[v.asset]});
   authorizedIsolatedVocal={authorized:true,aligned:true,asset:v.asset,evidence:vocalEvidence,reviewedWordTimes:v.reviewedWordTimes};
  }
  const audio=await analyzeFilmAudio({root,asset:checked.asset,evidence,cutsMs,authorizedVocalCues:checked.authorizedVocalCues,authorizedIsolatedVocal});
  const shots=measuredShots.shots.map((s,i)=>({id:'shot-'+(i+1),...s}));
  const studyDigest=fingerprint({referenceId:checked.referenceId,sha256:evidence.sha256,rightsDigest:checked.rightsDigest,
   genre:checked.genre,source:checked.source,detachedVocal:checked.authorizedIsolatedVocal?{sha256:checked.authorizedIsolatedVocal.asset.expectedSha256,rightsDigest:checked.authorizedIsolatedVocal.rightsDigest}:null,cutsMs,audioTimingDigest:fingerprint(audio),frameDisclosure:checked.discloseFrames===true});
  return {kind:'oacaa-film-school-study',version:1,referenceId:checked.referenceId,genre:checked.genre,studyDigest,
   source:{type:checked.source,sha256:evidence.sha256,rightsDigest:checked.rightsDigest,materialBasis:checked.materialBasis,durationMs:evidence.durationMs},
   evidenceClassification:{picture:'locally measured with sampled boundary/visual proxies',audio:'observed/estimated musical timing; labels and intent are inferred',
    cinematicPrinciples:'research hypotheses; no human or creative comparisons verified'},
   measurements:{boundaries:measuredShots.boundaries,shots,audio,sampling:{count:measuredShots.sampleCount,stepMs:measuredShots.sampleStepMs}},
   proposedLessons:makeStudyCandidates(measuredShots,audio).map(c=>({...c,status:'research-only',eligibleForProduction:false})),
   ai:{status:'not-run',observations:[]},readyForProduction:false,paidGenerationAllowed:false};
 }
 async function ingest(studyInput,capability){
  if(typeof memory?.ingest!=='function')throw Error('Film School memory is disabled');
  const report=await study(studyInput);
  const stored=report.proposedLessons.map(c=>memory.ingest({genre:normalizeFilmGenre(report.genre)??'any',techniqueId:c.techniqueId,kind:'authorized-reference',
   sourceDigest:report.studyDigest,groupDigest:report.source.sha256,
   rights:report.source.materialBasis==='owned-original'?'owned-detached':'public-study-only',
   basis:c.basis,outcome:'observation'},capability));
  // Capability must separately authorize automated measurement recording;
  // authorization of media study is not proof of source independence.
  const autonomousReview=studyInput.autoValidation&&typeof memory.assess==='function'?
   memory.assess({report,independentSourceDigest:studyInput.autoValidation.independentSourceDigest},capability):null;
  return {studyDigest:report.studyDigest,ingested:stored,productionValidated:false,retainedMedia:false,
   ...(autonomousReview?{autonomousReview}:{})};
 }
 async function observationPlan(input,shotIds){
  requireAuthorizedFilm(input);
  if(input.discloseFrames!==true||!Array.isArray(shotIds)||!shotIds.length||shotIds.length>2||
   new Set(shotIds).size!==shotIds.length||shotIds.some(x=>!/^shot-[1-9][0-9]{0,2}$/.test(x)))
   throw Error('Specific local shot and frame disclosure need approval');
  const report=await study(input), frames=[],images=[];
  const targets=shotIds.map(id=>report.measurements.shots.find(s=>s.id===id));
  if(targets.some(s=>!s||s.endMs-s.startMs<150))throw Error('Unknown or inadequate film shot evidence');
  targets.sort((a,b)=>a.startMs-b.startMs);
  const sampling=targets.length===1&&targets[0].endMs-targets[0].startMs>=500?
   [.3,.7].map(f=>({shot:targets[0],fraction:f})):targets.map(shot=>({shot,fraction:.5}));
  for(const [i,{shot,fraction}] of sampling.entries()){
   const t=Math.round(shot.startMs+(shot.endMs-shot.startMs)*fraction);
   const matched=await collectMediaEvidence({root,assets:[{...input.asset,timestampMs:[t]}]});
   const frame=matched.assets[0]?.observed?.frames?.[0];
   if(!frame||frame.observedMs<shot.startMs||frame.observedMs>=shot.endMs)throw Error('Decoded sample is not within the measured shot');
   const picture=await getApprovedMediaFrame({root,asset:{...input.asset,timestampMs:t},evidence:matched});
   const id='sample-'+(i+1);
   const sha=createHash('sha256').update(picture.bytes).digest('hex');
   frames.push({id,shotId:shot.id,requestedMs:t,observedMs:frame.observedMs,sha256:sha});
   images.push({...picture,id});
  }
  const request=buildFilmObservationRequest({referenceId:report.referenceId,sourceSha256:report.source.sha256,shots:targets.map(({id,startMs,endMs})=>({id,startMs,endMs})),frameEvidence:frames,extended:true});
  const approvedDigest=fingerprint({film:report.studyDigest,frames,request:request.input,config:reasoner?.config?.configDigest??null});
  return {report,request,approvedDigest,images:bindFilmObservationImages(request,images)};
 }
 async function prepareObservation(input,shotIds){
  const p=await observationPlan(input,shotIds);
  return {studyDigest:p.report.studyDigest,approvedDigest:p.approvedDigest,scope:'up-to-two-exact-approved-sampled-stills',
    imageIds:p.images.map(x=>x.id),rawFramesInReport:false,paidGenerationAllowed:false};
 }
 async function observeApproved({input,shotIds,scope,approvalId,approvedDigest}={}){
  if(!reasoner?.config?.enabled||!reasoningLedger||!sha256(approvedDigest))throw Error('Approved scoped reasoning account is not enabled');
  const p=await observationPlan(input,shotIds);
  if(p.approvedDigest!==approvedDigest)throw Error('The approved reference frames or provider settings changed');
  const consent=reasoningLedger.use(scope,approvalId,approvedDigest,reasoner.config.configDigest);
  if(!consent.allowText||p.images.some(i=>!consent.imageIds.includes(i.id)))throw Error('These film study frames are not approved for disclosure');
  const result=await reasoner.call({scope,approvalId,approvedDigest,callId:'film-school-observe',input:p.request.input,
   schema:p.request.schema,images:p.images,maxOutputTokens:1400,validate:value=>validateFilmObservations(p.request,value)});
  return {...p.report,ai:{...result,evidenceClass:'sample-bound-ai-observation-not-verified-cinema',
   productionPromoted:false},...(result.status==='accepted'?{comparison:combineFilmObservationEvidence({report:p.report,observation:result.advice})}:{}),readyForProduction:false};
 }
 async function discover(query){
  if(!discoverer?.discover)throw Error('No authorized discovery adapter installed');
  return discoverer.discover(query);
 }
 return Object.freeze({study,ingest,prepareObservation,observeApproved,discover});
}
