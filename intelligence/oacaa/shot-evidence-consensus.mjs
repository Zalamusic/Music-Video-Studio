// This gate aggregates server-owned, separately qualified inspectors. It never
// contacts a provider and never accepts user-authored findings or sampled AI
// responses as independent evidence. Spending and publication remain separate.
import {footageBoundaryAbsence} from './footage-quality-policy.mjs';
import {fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';

const dimensions=Object.freeze(['identity','wardrobe','environment','camera','human-motion','background-purpose',
 'physical-interaction','original-score','editorial','artist-lip-sync','action-continuity','spatial-continuity','screen-direction','emotional-progression',
 'lead-uniqueness','wardrobe-continuity','performance-purpose','performance-variety','shot-scale','planned-interaction']);
const boundaryDimensions=new Set(['action-continuity','spatial-continuity','screen-direction','emotional-progression','wardrobe-continuity','performance-variety']);
const semantic=new Set(dimensions.filter(x=>!['original-score','editorial'].includes(x)));
const validModes=new Set(['measurement','calibrated-full-coverage','sampled-observation']);
const clipScopes=new Set(['exact-retained-clip','whole-approved-assembly','exact-adjacent-retained-clips']);
const statuses=new Set(['pass','fail','unknown','not-applicable']);
const minItems=2,maxItems=18;
const keys=(x,names)=>supportedKeys(x,names)&&Object.keys(x).length===names.length;
const boundedUnique=(x,valid,cap)=>Array.isArray(x)&&x.length>0&&x.length<=cap&&new Set(x).size===x.length&&x.every(valid);
const millis=x=>Number.isSafeInteger(x)&&x>0;
const safeTerm=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{0,95}$/.test(x);
const observationMode='sampled-observation', fullMode='calibrated-full-coverage',measurement='measurement';
const qualifiers={
 identity:'approved-appearance-over-retained-clip',
 wardrobe:'approved-wardrobe-over-retained-clip',
 environment:'approved-setting-over-retained-clip',
 camera:'approved-camera-over-retained-clip',
 'human-motion':'human-motion-over-retained-clip',
 'background-purpose':'purpose-and-timing-over-retained-clip',
 'physical-interaction':'interaction-and-contact-over-retained-clip',
 'artist-lip-sync':'artist-only-timed-audiovisual-alignment',
 'original-score':'approved-score-in-final-assembly',
 editorial:'approved-timeline-in-final-assembly',
 'action-continuity':'action-progression-across-actual-cut',
 'spatial-continuity':'physical-blocking-across-actual-cut',
 'screen-direction':'screen-axis-and-eyelines-across-actual-cut',
 'emotional-progression':'performance-beat-across-actual-cut',
 'lead-uniqueness':'physical-lead-instance-count-over-retained-clip',
 'wardrobe-continuity':'approved-wardrobe-transition-across-actual-cut',
 'performance-purpose':'approved-action-and-reaction-over-retained-clip',
 'performance-variety':'entrance-gesture-and-action-variety-across-actual-cut',
 'shot-scale':'approved-subject-scale-over-retained-clip',
 'planned-interaction':'approved-support-interaction-over-retained-clip',
};
const eligible=(d,e)=>{
 if(boundaryDimensions.has(d))return e.mode===fullMode&&e.coverage==='exact-adjacent-retained-clips'&&e.basis===qualifiers[d];
 if(semantic.has(d))return e.mode===fullMode&&e.coverage==='exact-retained-clip'&&e.basis===qualifiers[d];
 return e.mode===measurement&&e.coverage==='whole-approved-assembly'&&e.basis===qualifiers[d];
};
const canBeAbsent=new Set(['background-purpose','physical-interaction',...Object.keys(footageBoundaryAbsence)]);
const applicableAbsence=d=>footageBoundaryAbsence[d]??(d==='background-purpose'?'no-background-characters-in-reviewed-clip':'no-physical-interaction-in-reviewed-clip');
const guidance=Object.freeze({
 identity:'compare-exact-lead-references-and-lock-identity',
 wardrobe:'check-approved-wardrobe-and-intentional-changes',
 environment:'review-established-environment-and-continuity',
 camera:'review-approved-framing-and-screen-direction',
 'human-motion':'review-affected-movement-and-temporal-continuity',
 'background-purpose':'review-background-purpose-timing-and-clearance',
 'physical-interaction':'review-character-clearance-action-and-contact',
 'original-score':'verify-original-score-against-final-assembly',
 editorial:'verify-exact-retained-timeline-and-transitions',
 'action-continuity':'follow-the-preceding-actual-ending-action',
 'spatial-continuity':'compare-existing-marks-and-props-across-cut',
 'screen-direction':'verify-movement-and-eyelines-across-cut',
 'emotional-progression':'check-the-performance-beat-across-cut',
 'lead-uniqueness':'distinguish-physical-duplicate-from-reflection',
 'wardrobe-continuity':'inspect-garment-length-and-only-approved-cut-change',
 'performance-purpose':'compare-observed-performance-to-approved-purpose',
 'performance-variety':'check-for-repeat-entrances-or-filler-across-cut',
 'shot-scale':'compare-actual-framing-to-approved-shot-size',
 'planned-interaction':'verify-approved-cue-and-natural-response',
 'artist-lip-sync':'review-artist-aligned-vocal-and-mouth-with-exact-timing',
});
const fail=msg=>{throw Error('Shot evidence consensus: '+msg);};
function normalizeInspector(registration){
 const allowed=['id','lineage','mode','dimensions','qualification','inspect'];
 if(!keys(registration,allowed)||!stageId(registration.id)||!safeTerm(registration.lineage)||
  !validModes.has(registration.mode)||!boundedUnique(registration.dimensions,d=>dimensions.includes(d),dimensions.length)||
  typeof registration.inspect!=='function')
  fail('invalid server inspector registration');
 if(registration.mode===observationMode?registration.qualification!==null:
  (!keys(registration.qualification,['status','suiteDigest','expiresAt'])||
   registration.qualification.status!=='operationally-validated'||
   !sha256(registration.qualification.suiteDigest)||!millis(registration.qualification.expiresAt)))
  fail('a current operational qualification is required for a non-advisory inspector');
 return Object.freeze({...registration,dimensions:Object.freeze([...registration.dimensions]),qualification:
  registration.qualification===null?null:Object.freeze({...registration.qualification})});
}
function report(value,inspector,request,claimed){
 if(!keys(value,['requestDigest','assetDigest','rows'])||value.requestDigest!==request.requestDigest||value.assetDigest!==request.assetDigest||
  !Array.isArray(value.rows)||value.rows.length>claimed.length)return null;
 const seen=new Set(),evidence=[];
 for(const x of value.rows){
  if(!keys(x,['dimension','status','basis','coverage','evidenceDigest','absence'])||!claimed.includes(x.dimension)||seen.has(x.dimension)||
   !statuses.has(x.status)||!safeTerm(x.basis)||!['sample-set',...clipScopes].includes(x.coverage)||!sha256(x.evidenceDigest)||
   (x.status==='not-applicable'?( !canBeAbsent.has(x.dimension)||x.absence!==applicableAbsence(x.dimension)):x.absence!==null))return null;
  if(inspector.mode===observationMode&&x.coverage!=='sample-set')return null;
  seen.add(x.dimension);
  evidence.push({dimension:x.dimension,status:x.status,basis:x.basis,coverage:x.coverage,evidenceDigest:x.evidenceDigest,
   inspector:inspector.id,lineage:inspector.lineage,mode:inspector.mode,suiteDigest:inspector.qualification?.suiteDigest??null});
 }
 return evidence;
}
// Conservative intersection rather than winner-takes-all voting. Duplicate
// receipts are not independent even if presented by different adapters; methods
// that share a model, corpus, sensor or backing verification use one lineage.
function independent(rows){
 return rows.some((x,i)=>rows.slice(i+1).some(y=>y.lineage!==x.lineage&&y.evidenceDigest!==x.evidenceDigest&&y.suiteDigest!==x.suiteDigest));
}
function adjudicate(d,records){
 const trusted=records.filter(e=>eligible(d,e));
 const pass=trusted.filter(e=>e.status==='pass');
 const fails=trusted.filter(e=>e.status==='fail');
 const absent=trusted.filter(e=>e.status==='not-applicable');
 const sampledConcern=records.some(e=>e.mode===observationMode&&e.status==='fail');
 const anyConcern=records.some(e=>e.status==='fail');
 const affirmative=pass.length>0||absent.length>0;
 const basis=qualifiers[d];
 const finish=(status,reason)=>({dimension:d,status,reason,requiredBasis:basis,guidance:guidance[d],
  acceptedEvidence:trusted.filter(e=>e.status!=='unknown').map(({inspector,lineage,mode,coverage,evidenceDigest,suiteDigest})=>
   ({inspector,lineage,mode,coverage,evidenceDigest,suiteDigest})),
  sampledAdvisoryConcern:sampledConcern});
 if(anyConcern&&affirmative||pass.length&&absent.length)return finish('held','conflicting-evidence');
 if(independent(fails))return finish('rejected','independent-qualified-failures');
 if(anyConcern)return finish('held','unconfirmed-concern');
 if(independent(pass))return finish('qualified','independent-qualified-checks');
 if(independent(absent))return finish('not-applicable','independent-full-coverage-confirmed-absence');
 return finish('held',records.length?'insufficient-independent-full-coverage':'no-evidence');
}
export function createShotEvidenceConsensus({inspectors=[],clock=Date.now,timeoutMs=8000}={}){
 if(!Array.isArray(inspectors)||inspectors.length>maxItems||typeof clock!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<10||timeoutMs>30000)
  fail('invalid bounded server inspection configuration');
 const registry=inspectors.map(normalizeInspector);
 if(new Set(registry.map(x=>x.id)).size!==registry.length)fail('duplicate server inspector ID');
 async function evaluate(request){
  if(!supportedKeys(request,['requestDigest','assetDigest','required','scope','file','clip','job'])||!sha256(request.requestDigest)||!sha256(request.assetDigest)||
   !boundedUnique(request.required,d=>dimensions.includes(d),dimensions.length))
   fail('exact private candidate digests and dimensions are required');
  const {requestDigest,assetDigest}=request;
  const required=Object.freeze([...request.required]);
  const at=clock();
  if(!millis(at))fail('invalid server inspection clock');
  const failures=[];
  const evaluateInspector=async inspector=>{
   const claimed=required.filter(d=>inspector.dimensions.includes(d));
   if(claimed.length===0)return [];
   if(inspector.qualification&&inspector.qualification.expiresAt<=at){
    failures.push({inspector:inspector.id,reason:'qualification-expired'});return [];
   }
   let timer;
   const controller=new AbortController();
   try{
    const response=await Promise.race([Promise.resolve().then(()=>inspector.inspect({...request,requestDigest,assetDigest,
     required:Object.freeze(claimed),signal:controller.signal})),
    new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},timeoutMs);})]);
    const decoded=report(response,inspector,{requestDigest,assetDigest},claimed);
    if(decoded===null)failures.push({inspector:inspector.id,reason:controller.signal.aborted?'deadline-exceeded':'invalid-or-unavailable-evidence'});
    return decoded??[];
   }catch{failures.push({inspector:inspector.id,reason:controller.signal.aborted?'deadline-exceeded':'inspector-unavailable'});return [];}
   finally{clearTimeout(timer);}
  };
  const measurements=(await Promise.all(registry.map(evaluateInspector))).flat();
  const checks=required.map(d=>adjudicate(d,measurements.filter(r=>r.dimension===d)));
  const rejected=checks.filter(x=>x.status==='rejected').map(x=>x.dimension);
  const qualified=registry.length>=minItems&&checks.every(x=>['qualified','not-applicable'].includes(x.status));
  const verdict=rejected.length?'review':qualified?'pass':'hold';
  failures.sort((a,b)=>a.inspector.localeCompare(b.inspector));
  const proof=verdict==='review'?'independent-machine-confirmed-exact-defect':
   verdict==='pass'?'independent-machine-qualified-exact-required-checks':'machine-evidence-incomplete-or-conflicting';
  return {kind:'oacaa-exact-shot-evidence-consensus',version:1,verdict,proof,requestDigest,assetDigest,checks,issues:rejected,
   failures,receiptDigest:fingerprint({requestDigest,assetDigest,verdict,checks,failures}),scope:verdict==='pass'?'required-checks-only':'required-checks-held',
   authorizesProviderCalls:false,authorizesRegeneration:false,authorizesDelivery:false,productionQualifiesBeyondRequiredChecks:false};
 }
 return Object.freeze({evaluate});
}
