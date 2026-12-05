import {compileQualificationJob} from './production-bridge.mjs';
import {assembleLocalCut} from './local-cut.mjs';
import {withAttestedEditorInputs} from './live-baseline.mjs';
import {fingerprint,supportedKeys} from './canonical.mjs';

export function projectProviderQualification(prepared,priceBook,scope){
 const ex=prepared?.executive, media=prepared?.mediaEvidence;
 if(!ex?.contract||!media||prepared.paidGenerationAllowed!==false||
  !supportedKeys(scope,['tenantId','projectId','revisionId'])||typeof priceBook!=='object')throw Error('Prepared private controlled job, fresh quote and scope are required');
 const revisionDigest=ex.checkpoint.revisionDigest;
 const refs=ex.preview.planningInput.references.map(r=>{
  const a=media.assets.find(x=>x.id===r.id&&x.kind==='reference'&&x.sha256===r.privateFingerprint);
  if(!a)throw Error('Approved reference binding does not match measured bytes');
  return {id:a.id,sha256:a.sha256};
 });
 const stem=media.assets.find(x=>x.id==='isolated-lead'&&x.kind==='audio'&&x.sha256===ex.preview.planningInput.music.privateMediaDigest?.isolatedLeadStem);
 // Source sampling may differ; the existing LTX adapter prepares a verified 24 kHz mono window, not the full mix.
 const assetManifest={tenantId:scope.tenantId,projectId:scope.projectId,revisionDigest,refs,
  ...(stem?{isolatedVocal:{id:stem.id,sha256:stem.sha256,sampleRate:24000,durationMs:stem.durationMs,startMs:0,kind:'artist-isolated-vocal'}}:{})};
 const job=compileQualificationJob({...scope,revisionDigest,timeline:ex.contract,assetManifest,priceBook,ceilingMinor:ex.checkpoint.ceilingMinor});
 return {job,executiveReviewStatus:ex.review.status,creativeReviewRequired:true,providerQualificationOnly:true,
   executableRenderer:false,paidGenerationAllowed:false};
}
export async function editPreparedFootage({root,prepared,input,output,protection}={}){
 const ex=prepared?.executive, review=prepared?.footageReview;
 if(!ex?.contract||!review||review.status==='blocked'||review.coverage.structurallyCheckedShots!==ex.contract.shots.length||
  !Array.isArray(input?.observedShots)||!Array.isArray(input.assets)||ex.contract.inserts?.length)
  throw Error('Exact structurally checked local footage and a supported edit are required');
 let baseline;
 if(protection!==undefined){
  if(!supportedKeys(protection,['vault','scope','baselineDigest','targetShotIds'])||
   typeof protection.vault?.checkCorrection!=='function')throw Error('Existing protected footage vault is required');
  baseline=await protection.vault.checkCorrection({scope:protection.scope,baselineDigest:protection.baselineDigest,
   targetShotIds:protection.targetShotIds,prepared,input});
 }
 const scenes=ex.contract.shots.map(s=>{
  if(!['cut','match-cut','fade-out','dissolve'].includes(s.editorial.type))throw Error('Unsupported exact picture edit');
  const d=s.editorial,transition=d.type==='fade-out'?'fade':d.type==='dissolve'?'dissolve':'cut';
  const durationMs=transition==='cut'?0:d.endMs-d.startMs;
  if(transition!=='cut'&&(d.endMs!==s.startMs||durationMs<250||durationMs>1000||durationMs*24%1000||
     (transition==='dissolve'&&d.incomingSourceStartMs!==s.trimInMs-durationMs)))throw Error('This exact transition lacks supported local handles');
  return {id:s.id,startMs:s.startMs,endMs:s.endMs,trimInMs:s.trimInMs,singing:s.lipSync==='isolated-vocal',
   edit:{transition,durationMs,...(transition==='cut'?{}:{anchor:'before'})}};
 });
 const out=await withAttestedEditorInputs({root,prepared,input,output},
  attested=>assembleLocalCut({...attested,plan:{scenes},format:ex.contract.format}));
 return {...out,studyDigest:fingerprint([prepared.approvalDigest,ex.contract.contractFingerprint]),
  ...(baseline?{protectedFootage:baseline}:{}),contract:'private-cinema-mp4-export-for-review',requiresVisualApproval:true,paidGenerationAllowed:false,published:false};
}
