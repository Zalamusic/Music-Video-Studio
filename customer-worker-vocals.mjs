import {pilotVocalGrant} from './customer-pilot-vocal-approval.mjs';
// Existing worker's local, restartable pre-dispatch audio step. This module
// cannot authorize a charge, change the shot clock, or substitute the mix.
import path from 'node:path';
import {createPerformanceVocals,validatePerformanceAudio} from './customer-performance-vocals.mjs';
import {attestVariableInputs,requireVariableRenderSnapshot} from './customer-variable-production.mjs';
import {fingerprint,sha256} from './intelligence/oacaa/canonical.mjs';

export function createWorkerVocalPreflight({root,env=process.env,prepareStem,validateStem=validatePerformanceAudio,attest=attestVariableInputs}={}){
 const enabled=env.CUTLOOPZ_LTX_VOCAL_STEM_ENABLED==='true'&&env.CUTLOOPZ_ISOLATED_STAGING==='true';
 const separate=enabled?(prepareStem??createPerformanceVocals({root,env})):null;
 return async function recover(approvedOrder){
  const plan=approvedOrder?.plan;
  if(!plan?.oacaaVariable||!plan.oacaaVariable.shots?.some(q=>q.singing))return null;
  if(!approvedOrder.ownerAuthorization||!separate)throw Error('The approved singing job requires isolated staging with local stem preparation');
  const snap=requireVariableRenderSnapshot(plan.oacaaVariable);
  if(snap.durationSeconds!==plan.durationSeconds||!sha256(snap.mediaProof.isolatedVocal))throw Error('Missing exact approved vocal');
  const requireLeadIsolationReview=env.CUTLOOPZ_REQUIRE_PILOT_LEAD_EVIDENCE==='true';
  if((requireLeadIsolationReview||snap.vocalCandidateDigest)&&
    (!sha256(snap.vocalCandidateDigest)||!await pilotVocalGrant({root,ownerId:approvedOrder.userId,preparationId:snap.preparationId,
     candidate:{candidateDigest:snap.vocalCandidateDigest},requireLeadIsolationReview})))
   throw Error('Exact lead and starting frame approval is absent, changed, or expired');
  const file=path.join(root,'customer-vocals',snap.preparationId,'vocals.wav');
  if(plan.performanceAudioPath!==file)throw Error('Unbound worker vocal path');
  const options={root,expectedSha256:snap.mediaProof.isolatedVocal,durationSeconds:plan.durationSeconds,requireAligned:true,env};
  const score=await attest(root,{songPath:plan.songPath,photoPaths:plan.photoPaths});
  const {isolatedVocal,...baseProof}=snap.mediaProof;
  if(fingerprint(score)!==fingerprint(baseProof))throw Error('Approved mastered soundtrack or references changed');
  try{await validateStem(file,options);}
  catch(error){
   if(error?.code!=='ENOENT')throw error; // tampered/conflicting cache is never overwritten.
   const local=await separate({id:snap.preparationId,songPath:plan.songPath,durationSeconds:plan.durationSeconds,
    productionStyle:plan.productionStyle});
   if(local?.audioPath!==file||local.stemFingerprint!==options.expectedSha256||
    local.sourceFingerprint!==score.score||local.alignment?.status!=='zero-offset-verified')throw Error('Recovered vocal is not the exact approved stem');
   await validateStem(file,options);
  }
  const binding=await attest(root,{...plan,performanceAudioPath:file});
  if(fingerprint(binding)!==fingerprint(snap.mediaProof))throw Error('Private vocal inputs changed after worker qualification');
  return file;
 };
}

export function protectedVocalWindow(job,clip){
 if(!job?.oacaaVariable||clip?.intelligence?.singing!==true)return null;
 const snap=requireVariableRenderSnapshot(job.oacaaVariable);
 const s=snap.shots[clip.number-1];
 if(!s||s.singing!==true||s.engine!=='ltx'||clip.engine!=='ltx'||s.renderKey!==clip.variableRenderKey||
  s.startMs!==clip.startSeconds*1000||s.sourceMs!==clip.durationSeconds*1000||s.endMs!==s.startMs+s.sourceMs||
  !sha256(snap.mediaProof.isolatedVocal))throw Error('Exact signed vocal interval no longer matches this shot');
 return Object.freeze({startMs:s.startMs,endMs:s.endMs,stemSha256:snap.mediaProof.isolatedVocal,scoreSha256:snap.mediaProof.score});
}
