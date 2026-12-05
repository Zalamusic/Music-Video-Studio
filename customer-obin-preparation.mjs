import {createPerformanceVocals,validatePerformanceAudio} from './customer-performance-vocals.mjs';
import {nominatePilotVocal,pilotVocalGrant,pilotVocalControls} from './customer-pilot-vocal-approval.mjs';
import {createOacaaEvidence} from './intelligence/oacaa/evidence.mjs';
// No-spend integration with the existing authenticated customer flow.
// This module has no order creation, payment, provider upload or generation authority.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,realpathSync,openSync,closeSync} from 'node:fs';
import {lstat,mkdir,mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {createMediaIntake} from './customer-media-intake.mjs';
import {createDirectProductionPlanner} from './customer-direct-production.mjs';
import {createOcme} from './intelligence/ocme.mjs';
import {productionMode,configuredProductionBudget} from './customer-production-capabilities.mjs';
import {fingerprint,sha256,stageId,supportedKeys} from './intelligence/oacaa/canonical.mjs';
import {startFilmResearchRuntime} from './intelligence/oacaa/film-research-runtime.mjs';
import {attestVariableInputs,makeVariableRenderSnapshot,variableRenderer} from './customer-variable-production.mjs';
import {isSameCustomerOrigin} from './customer-request-origin.mjs';

const run=promisify(execFile), ttl=7*86400000, rateWindow=10*60000;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const pick=(x,n)=>typeof x==='string'?Array.from(x).slice(0,n).join(''):'';
const defaultBrief='Direct a cinematic music video using the approved artist references and the original soundtrack. Keep the artist identity and musical timing.';
const privateHeaders=res=>res.set('Cache-Control','private, no-store');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status,expose:true});};
const keyList=['requestId','songId','photoIds','artistName','title','lyrics','genre','subgenre','vibe','durationSeconds','format',
 'creativeDirectionMode','productionStyle','performanceMode','creativeDirection','wardrobeAssignments','audioRightsConfirmed','obinReview'];
function normalized(body){
 if(!supportedKeys(body,keyList)||!uuid(body.requestId)||!uuid(body.songId)||!Array.isArray(body.photoIds)||body.photoIds.length<1||
  body.photoIds.length>6||!body.photoIds.every(uuid)||new Set(body.photoIds).size!==body.photoIds.length||body.audioRightsConfirmed!==true)
  fail('Select your own soundtrack and photos, and confirm usage rights.');
 const {format='landscape',durationSeconds}=body;
 if(!Number.isInteger(durationSeconds)||durationSeconds<10||durationSeconds>360||durationSeconds%5||
  !['vertical','landscape'].includes(format))fail('Choose a supported production format and duration.');
 const ward=body.wardrobeAssignments??null;
 if(ward!==null&&(!Array.isArray(ward)||ward.length!==durationSeconds/5||Array.from(ward).some(x=>!Number.isInteger(x)||x<0||x>=body.photoIds.length)))
  fail('Wardrobe assignments do not match the selected references and duration.');
 const mode=productionMode(body);
 return {requestId:body.requestId,songId:body.songId,photoIds:[...body.photoIds],format,durationSeconds,...mode,
  artistName:pick(body.artistName,80),title:pick(body.title,120),lyrics:pick(body.lyrics,12000),genre:pick(body.genre,100),
  subgenre:pick(body.subgenre,80),vibe:pick(body.vibe,120),creativeDirection:pick(body.creativeDirection,6000),wardrobeAssignments:ward,audioRightsConfirmed:true};
}
function openStore(root){
 const file=path.join(root,'obin-customer-preparation-v1.sqlite');
 try{closeSync(openSync(file,'wx',0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const st=lstatSync(file);
 if(!st.isFile()||st.nlink!==1||realpathSync(file)!==file||(st.mode&0o077)!==0)throw Error('Unsafe OBIN preparation database');
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS obin_preparation (user TEXT NOT NULL,id TEXT NOT NULL,h TEXT NOT NULL,
  created INTEGER NOT NULL,updated INTEGER NOT NULL,status TEXT NOT NULL,payload TEXT,
  PRIMARY KEY(user,id));
  CREATE INDEX IF NOT EXISTS obin_preparation_recent ON obin_preparation(user,created);`);
 return db;
}
function summary(exec,details,priced){
 const ready=exec?.contract&&exec?.review?.status!=='blocked';
 if(!ready){
  const performance=['performance','hybrid'].includes(details.productionStyle);
  return {status:'held-for-review',timeline:[],durationSeconds:details.durationSeconds,
   message:performance?'OBIN cannot qualify visible singing without an approved aligned vocal. You can still review your choices for the current production renderer.':
   'OBIN could not qualify this variable-shot plan for review. Your draft and the existing renderer are unchanged.',
   quote:null,variableDispatch:false,providerCalls:0};
 }
 const ex=exec.preview, detected=ex?.planningInput?.music;
 const influence=new Map();
 const timeline=exec.contract.shots.map((s,i)=>{
  const initiated=ex.plan.scenes[i];
  const craft=exec.preview?.visual?.board?.[i]?.reviewedMemory;
  const applied=(craft?.filmEvidence??[]).filter(({id})=>craft.education.some(c=>c.id===id&&
    initiated?.executionNotes?.includes(c.instruction)&&initiated?.enginePrompt?.includes(c.instruction)));
  for(const item of applied)influence.set(item.id,{...item,shots:(influence.get(item.id)?.shots??0)+1});
  return {startMs:s.startMs,endMs:s.endMs,task:pick(initiated?.objective,160),
   energy:['low','medium','high','unknown'].includes(s.energy)?s.energy:'unknown',
   edit:s.editorial?.type==='cut'?'cut':'proposed-edit',lipSync:s.lipSync==='isolated-vocal'?'planned':'not-requested'};
 });
 return {status:'planned-for-review',durationSeconds:details.durationSeconds,timeline,
  music:{beats:Array.isArray(detected?.beatsMs)?detected.beatsMs.length:0,
  sections:Array.isArray(detected?.sections)?detected.sections.length:0},briefScope:details.creativeDirection.length>3500?'first-3500-preview-only':'submitted-brief',
  wardrobeScope:details.wardrobeAssignments?'existing-renderer-assignments-not-reinterpreted':'approved-reference-anchors',
  planningProvenance:'local-score-and-ocme',
  cinematicKnowledge:{applied:[...influence.values()],scope:'scene-and-prompt-preparation-only'},
  message:'OBIN prepared a variable-shot preview. The current production renderer uses its existing scene timing.',
  quote:null,pricedPlanningInputs:priced,variableDispatch:false,providerCalls:0};
}
export async function createCustomerObinPreparation({root,env=process.env,clock=Date.now,buildPlanner=createDirectProductionPlanner,preparePilotStem}={}){
 if(!path.isAbsolute(root||'')||await realpath(root)!==root||(await lstat(root)).mode&0o077)throw Error('OBIN preparation requires a private canonical volume');
 const scratch=path.join(root,'obin-preparation-work');
 await mkdir(scratch,{mode:0o700,recursive:true});
 if(await realpath(scratch)!==scratch||((await lstat(scratch)).mode&0o077)!==0)throw Error('Unsafe OBIN work directory');
 return mountStore();
 async function mountStore(){
  const db=openStore(root),active=new Set(),vocalWork=new Map();
  const requireLeadIsolationReview=env.CUTLOOPZ_REQUIRE_PILOT_LEAD_EVIDENCE==='true';
  const requireWordEvidence=env.CUTLOOPZ_REQUIRE_PILOT_WORD_EVIDENCE==='true';
  const pilotOn=env.CUTLOOPZ_OACAA_PILOT_VOCALS_ENABLED==='true'&&env.CUTLOOPZ_LTX_VOCAL_STEM_ENABLED==='true';
  const automaticStem=pilotOn?(preparePilotStem??createPerformanceVocals({root,env})):null;
  let filmResearch;
  try{filmResearch=startFilmResearchRuntime({root,env});}catch{/* Optional research cannot disable customer preparation. */}
  const lookup=db.prepare('SELECT * FROM obin_preparation WHERE user=? AND id=?');
  db.exec('CREATE TABLE IF NOT EXISTS obin_variable_snapshots (user TEXT NOT NULL,id TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(user,id));');
  const executable=db.prepare('SELECT payload FROM obin_variable_snapshots WHERE user=? AND id=?');
  const writeExecutable=db.prepare('INSERT INTO obin_variable_snapshots VALUES(?,?,?) ON CONFLICT(user,id) DO UPDATE SET payload=excluded.payload');
  const update=db.prepare('UPDATE obin_preparation SET status=?,payload=?,updated=? WHERE user=? AND id=?');
  function transaction(work){db.exec('BEGIN IMMEDIATE');try{const r=work();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
  let budget,priced=false;
  try{budget=configuredProductionBudget(env);priced=true;}catch{budget={prices:{minimax:.55},maximumUSD:40};}
  const modelRevisions={minimax:env.CUTLOOPZ_OCME_MINIMAX_REVISION,kling:env.CUTLOOPZ_OCME_KLING_REVISION,ltx:env.CUTLOOPZ_OCME_LTX_REVISION};
  const ocme=createOcme({root,mode:env.CUTLOOPZ_OCME_MODE,modelRevisions});
  const evidence=createOacaaEvidence({root,mode:env.OBIN_OACAA_EVIDENCE_MODE,modelRevisions,ocme});
  const intake=createMediaIntake({root,resolveOwnedAsset:async(user,id)=>{
   if(!stageId(user)||!uuid(id))return null;
   const owners=path.join(root,'customer-assets',user),expected=path.join(owners,id);
   const file=path.join(root,'approved-manifests','assets',user,id+'.json');
   if(await realpath(file)!==file||await realpath(expected)!==expected)return null;
   const manifest=JSON.parse(await readFile(file,'utf8'));
   return manifest?.path===expected?manifest:null;
  }});
  async function prepare(user,body){
   if(!stageId(user?.id))fail('Sign in before preparing a video.',401);
   const x=normalized(body),digest=fingerprint(x),userId=user.id;
   const scopeKey=userId+':'+x.requestId;
   const ownerId=env.CUTLOOPZ_OWNER_USER_ID||env.CUTLOOPZ_NOTIFICATION_OWNER_ID;
   const ownerVariable=ownerId===userId&&env.CUTLOOPZ_OACAA_VARIABLE_RENDERER_ENABLED==='true';
   const wantsPerformance=['hybrid','performance'].includes(x.productionStyle);
   const considerSinging=wantsPerformance||x.productionStyle==='auto';
   const vocalEligibility=!ownerVariable||!considerSinging?'not-requested':
    x.durationSeconds<15||x.durationSeconds>60?'outside-qualified-duration':
    !priced||!Object.hasOwn(budget.prices,'ltx')?'no-verified-audio-driven-route':
    !automaticStem||env.CUTLOOPZ_ISOLATED_STAGING!=='true'?'isolated-vocal-path-disabled':'available';
   const vocalPilot=vocalEligibility==='available';
   const cachedSnapshot=ownerVariable&&considerSinging?executable.get(userId,x.requestId):null;
   const cachedVocalDigest=cachedSnapshot?JSON.parse(cachedSnapshot.payload)?.vocalCandidateDigest:null;
   const canRefreshVocal=vocalPilot&&await pilotVocalGrant({root,ownerId:userId,preparationId:x.requestId,
    ...(sha256(cachedVocalDigest)?{candidate:{candidateDigest:cachedVocalDigest}}:{}),requireLeadIsolationReview,clock});
   const prior=transaction(()=>{
    const t=clock();
    db.prepare('DELETE FROM obin_variable_snapshots WHERE EXISTS (SELECT 1 FROM obin_preparation a WHERE a.user=obin_variable_snapshots.user AND a.id=obin_variable_snapshots.id AND a.updated<?)').run(t-ttl);
    db.prepare('DELETE FROM obin_preparation WHERE updated<?').run(t-ttl);
    const row=lookup.get(userId,x.requestId);
    if(row&&row.h!==digest)fail('These details changed. Start a fresh preparation.',409);
    if(row?.status==='complete'){
     const saved=JSON.parse(row.payload);
     const newlyEligible=vocalPilot&&(!saved.vocalPilot||['no-verified-audio-driven-route','isolated-vocal-path-disabled'].includes(saved.vocalPilot.status));
     const awaitingGrant=canRefreshVocal&&saved.vocalPilot?.status==='lead-and-start-frame-review-required';
     const lostGrant=saved.vocalPilot?.status==='exact-local-stem-window-approved'&&(!vocalPilot||!canRefreshVocal);
     if(!newlyEligible&&!awaitingGrant&&!lostGrant)return saved;
    }
    if(active.has(scopeKey)||active.size>=2)fail('OBIN is preparing another request. Try again shortly.',429);
    const count=db.prepare('SELECT count(*) AS n FROM obin_preparation WHERE user=? AND created>?').get(userId,t-rateWindow).n;
    if(!row&&count>=4)fail('Preparation is temporarily limited. Try again in a few minutes.',429);
    if(row?.status==='working'&&t-row.updated<15*60000)fail('This request is still preparing. Try again shortly.',409);
    if(!row)db.prepare("INSERT INTO obin_preparation VALUES(?,?,?,?,?,'working',NULL)").run(userId,x.requestId,digest,t,t);
    else update.run('working',null,t,userId,x.requestId);
    return null;
   });
   if(prior)return prior;
   active.add(scopeKey);
   let folder,controls,selectedVocal,performanceAudioPath,vocalCandidateDigest;
   let vocalReport=ownerVariable?{status:vocalEligibility}:null;
   try{
    let media;
    try{media=await intake(user,x);}catch{fail('Your files could not be verified. Check the owned audio, photos and selected duration.');}
    if(vocalPilot){
     let pending=vocalWork.get(scopeKey);
     if(!pending){
      if(vocalWork.size>=4)fail('Local vocal work is busy. Please try again shortly.',429);
      pending={status:'working',value:null};
      vocalWork.set(scopeKey,pending);
      Promise.resolve().then(()=>automaticStem({id:x.requestId,songPath:media.songPath,
       durationSeconds:x.durationSeconds,productionStyle:x.productionStyle,knownLyrics:x.lyrics||undefined}))
       .then(stem=>{pending.status='ready';pending.value=stem;})
       .catch(()=>{pending.status='held';})
       .finally(()=>{const timer=setTimeout(()=>{if(vocalWork.get(scopeKey)===pending)vocalWork.delete(scopeKey);},15*60000);timer.unref();});
     }
     if(pending.status==='working'){
      update.run('vocal-pending',null,clock(),userId,x.requestId);
      return {preparationId:x.requestId,status:'vocal-preparing',vocalPilot:{status:'local-cpu-stem-running'},
       timeline:[],durationSeconds:x.durationSeconds,quote:null,variableDispatch:false,providerCalls:0};
     }
     const v=pending.value;
     vocalReport={status:'held-no-verified-vocal-window'};
     if(v?.audioPath){
      try{
       const candidatePath=await validatePerformanceAudio(v.audioPath,{root});
       const proof=await attestVariableInputs(root,{...media,performanceAudioPath:candidatePath});
       if(v.sourceFingerprint!==proof.score||v.stemFingerprint!==proof.isolatedVocal)throw Error('Pilot stem source changed');
       await validatePerformanceAudio(candidatePath,{root,expectedSha256:proof.isolatedVocal,durationSeconds:x.durationSeconds,requireAligned:true,env});
       const candidate=nominatePilotVocal({analysis:v,mediaProof:proof,ownerId:userId,preparationId:x.requestId,durationSeconds:x.durationSeconds,requireWordEvidence});
       if(!candidate&&requireWordEvidence)vocalReport={status:'held-no-reliable-word-evidence'};
       if(candidate){
        if(await pilotVocalGrant({root,ownerId:userId,preparationId:x.requestId,candidate,requireLeadIsolationReview,clock})){
         performanceAudioPath=candidatePath;vocalCandidateDigest=candidate.candidateDigest;selectedVocal=candidate;
         controls={approvedVocalStemPath:candidatePath,...pilotVocalControls(candidate)};
         vocalReport={status:'exact-local-stem-window-approved',window:candidate.window,weKnowLipSync:false};
        }else vocalReport={status:'lead-and-start-frame-review-required',candidateDigest:candidate.candidateDigest,window:candidate.window};
       }
      }catch{/* No verified path: eligible singing remains held. */}
     }
    }
    // Server-owned normalization of rechecked uploads (stored without extensions).
    // Scratch never enters orders, vendor payloads or customer-visible responses.
    if(await realpath(scratch)!==scratch)throw Error('Unsafe scratch directory');
    folder=await mkdtemp(path.join(scratch,'preview-'));
    const renderBudgetUSD=Math.min(40,Math.max(12,x.durationSeconds*.27));
    let exec=null;
    try{
     const songPath=path.join(folder,'score.wav');
     await run('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-i',media.songPath,'-map','0:a:0',
      '-t',String(x.durationSeconds),'-ac','1','-ar','24000','-c:a','pcm_s16le',songPath],{timeout:45000,maxBuffer:80000});
     const photoPaths=[];
     for(const [i,src] of media.photoPaths.entries()){
      const dest=path.join(folder,`anchor-${i+1}.png`);
      await run('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-i',src,'-map','0:v:0',
       '-vf','scale=1024:1024:force_original_aspect_ratio=decrease','-frames:v','1','-threads','1',dest],{timeout:12000,maxBuffer:80000});
      photoPaths.push(dest);
     }
     const safeEnv={...env,CUTLOOPZ_LOCAL_DEMUCS_ENABLED:'false'};
     const planner=buildPlanner({root,env:safeEnv,budget,ocme,oacaaOptions:{evidence},fetchImpl:async()=>{throw Error('No external calls in customer preparation');}});
     exec=await planner.previewOacaa({...(controls?{controls}:{}),order:{id:x.requestId,renderBudgetUSD,plan:{...media,songPath,photoPath:photoPaths[0],photoPaths,
       creativeDirection:pick(x.creativeDirection,3500).trim()||defaultBrief,lyrics:x.lyrics,genre:x.genre,subgenre:x.subgenre,
       vibe:x.vibe,productionStyle:x.productionStyle,creativeDirectionMode:x.creativeDirectionMode}}});
    }catch{ /* Owned input stays safe; explicitly report a held preflight, never a qualified substitute. */ }
    const preview=summary(exec,x,priced);
    const voiced=exec?.contract?.shots?.filter(s=>s.lipSync==='isolated-vocal'||s.engine==='ltx')??[];
    const exactVocal=!!(selectedVocal&&voiced.length===1&&voiced[0].lipSync==='isolated-vocal'&&voiced[0].engine==='ltx'&&
     voiced[0].startMs===selectedVocal.window.startMs&&voiced[0].endMs===selectedVocal.window.endMs&&
     voiced[0].firstFrameReferenceId===selectedVocal.referenceId&&voiced[0].sourceMs===voiced[0].endMs-voiced[0].startMs&&
     voiced[0].trimInMs===0&&voiced[0].trimOutMs===0);
    // An approved window must survive the entire planning path. A known
    // candidate pending approval may not silently become a picture-only quote.
    if(selectedVocal&&!exactVocal)vocalReport={status:'locked-vocal-window-not-in-plan',window:selectedVocal.window};
    const vocalsAllowQuote=(!vocalReport||vocalReport.status!=='lead-and-start-frame-review-required')&&
     (selectedVocal?exactVocal:!wantsPerformance&&!sha256(cachedVocalDigest)&&voiced.length===0);
    let frozenPlan=null;
    if(priced&&exec?.contract&&ownerVariable&&vocalsAllowQuote&&!x.wardrobeAssignments&&x.creativeDirection.length<=3500){
     try{
      const mediaProof=await attestVariableInputs(root,{...media,...(performanceAudioPath?{performanceAudioPath}:{})});
      frozenPlan=makeVariableRenderSnapshot({executive:exec,mediaProof,prices:budget.prices,durationSeconds:x.durationSeconds,
       format:x.format,preparationId:x.requestId,vocalCandidateDigest});
     }catch{/* Unsupported plan remains a preview, never silently converted. */}
    }
    const response={...preview,preparationId:x.requestId,renderer:'existing-fixed-production',
     quoteRequiredForVariable:true,checkReadyForLegacy:true,...(vocalReport?{vocalPilot:{...vocalReport,
      plannedSingingShots:exactVocal?1:0,providerExecutionVerified:false}}:{}),
     ...(frozenPlan?{variableQualification:{renderer:variableRenderer,reviewDigest:frozenPlan.reviewDigest,
      estimatedRenderUSD:frozenPlan.estimatedMicros/1e6,dispatchApproved:false}}:{})};
    transaction(()=>{
     if(frozenPlan)writeExecutable.run(userId,x.requestId,JSON.stringify(frozenPlan));
     else db.prepare('DELETE FROM obin_variable_snapshots WHERE user=? AND id=?').run(userId,x.requestId);
     update.run('complete',JSON.stringify(response),clock(),userId,x.requestId);
    });
    // Keep the response independent of research availability and do not enqueue
    // a request merely because the customer selected an unfamiliar genre.
    if(exec?.preview?.visual&&response.cinematicKnowledge?.applied.length===0&&filmResearch){
     const issues=exec?.review?.issues??exec.preview.visual.review?.issues;
     try{filmResearch.enqueueFor({genre:x.genre,subgenre:x.subgenre,vibe:x.vibe,issues,trigger:'specialist-gap',
      preferences:x.creativeDirectionMode,productionStyle:x.productionStyle});}catch{/* Queue failure never changes a prepared order. */}
    }
    return response;
   }catch(e){update.run('failed',null,clock(),userId,x.requestId);throw e;}
   finally{active.delete(scopeKey);if(folder)await rm(folder,{recursive:true,force:true}).catch(()=>{});}
  }
  function verifyReview(user,body){
   if(!stageId(user?.id))fail('Sign in before continuing.',401);
   const x=normalized(body);
   const proof=body.obinReview;
   if(!supportedKeys(proof,['id','renderer','reviewDigest'])||proof.id!==x.requestId||
     !['existing-fixed-production',variableRenderer].includes(proof.renderer)||
     (proof.renderer==='existing-fixed-production'&&proof.reviewDigest!==undefined))
    fail('Confirm the reviewed renderer and prepare the current inputs.',409);
   const row=lookup.get(user.id,x.requestId);
   if(!row||row.status!=='complete'||row.updated<clock()-ttl||row.h!==fingerprint(x))
    fail('This preparation changed or expired. Open Prepare My Video and review it again.',409);
   if(proof.renderer===variableRenderer){
    const saved=executable.get(user.id,x.requestId);
    const snapshot=saved?JSON.parse(saved.payload):null;
    if(!snapshot||snapshot.reviewDigest!==proof.reviewDigest||JSON.parse(row.payload)?.variableQualification?.reviewDigest!==proof.reviewDigest||
      env.CUTLOOPZ_OACAA_VARIABLE_RENDERER_ENABLED!=='true')
     fail('Variable shot approval is missing or changed. Review this exact production again.',409);
    return {preparationId:x.requestId,acceptedRenderer:proof.renderer,variableTimelineApproved:false,snapshot};
   }
   return {preparationId:x.requestId,acceptedRenderer:proof.renderer,variableTimelineApproved:false};
  }
  return Object.freeze({prepare,verifyReview,researchSignal:input=>filmResearch?.enqueueFor(input),close:()=>{db.close();return filmResearch?.close();}});
 }
}
export function mountCustomerObinPreparation({app,authRouter,service}){
 const auth=async(req,res,next)=>{
  privateHeaders(res);
  try{const user=await authRouter.authenticatedUser(req);if(!user?.id)return res.sendStatus(401);req.obinUser=user;return next();}
  catch{return res.sendStatus(401);}
 };
 app.get('/api/customer/production/preparation',auth,(_req,res)=>res.json({available:true,mode:'private-local-review',paidDispatch:false}));
 app.post('/api/customer/production/preparation',auth,async(req,res)=>{
  if(!isSameCustomerOrigin(req))return res.sendStatus(403);
  if(!req.is('application/json'))return res.sendStatus(415);
  try{const p=await service.prepare(req.obinUser,req.body);return res.status(p.status==='vocal-preparing'?202:200).json(p);}
  catch(e){return res.status(e.expose===true?e.status:503).json({error:e.expose===true?e.message:'OBIN preparation is unavailable. Your draft is safe.'});}
 });
}
