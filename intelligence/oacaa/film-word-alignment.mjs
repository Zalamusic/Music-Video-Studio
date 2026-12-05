// Independent timing labels may qualify observed performance timing. They cannot
// certify lexical recognition, identify the singer, or turn Whisper into proof.
import {fingerprint,sha256,supportedKeys} from './canonical.mjs';

const manifestKeys=['schemaVersion','sourceSha256','vocalSha256','reviewDigest','reviewed','intervals'];
const spanKeys=['startMs','endMs'];
const limit=512;
const clamp=(t)=>Math.round(t*10000)/10000;
const valid=(s,d)=>Number.isSafeInteger(s?.startMs)&&Number.isSafeInteger(s?.endMs)&&s.startMs>=0&&s.endMs<=d&&s.endMs>s.startMs;
function validate(input,{sourceSha256,vocalSha256,durationMs}){
 if(!supportedKeys(input,manifestKeys)||input.schemaVersion!==1||input.reviewed!==true||
  ![sourceSha256,vocalSha256,input.reviewDigest].every(sha256)||sourceSha256===vocalSha256||
  input.sourceSha256!==sourceSha256||input.vocalSha256!==vocalSha256||
  !Number.isSafeInteger(durationMs)||durationMs<1||
  !Array.isArray(input.intervals)||!input.intervals.length||input.intervals.length>limit||
  input.intervals.some((s,i)=>!supportedKeys(s,spanKeys)||!valid(s,durationMs)||i>0&&s.startMs<input.intervals[i-1].endMs))
  throw Error('Authorized independently reviewed word times must match the exact source and stem');
}
function mostlyActive(span,activity){
 let overlap=0;
 for(const a of activity){ if(a.startMs>=span.endMs)break;
  overlap+=Math.max(0,Math.min(a.endMs,span.endMs)-Math.max(a.startMs,span.startMs)); }
 return overlap/(span.endMs-span.startMs)>=.6;
}
function matchOrdered(labels,candidates){
 // One-to-one monotone nearest timing under simultaneous start/end gates,
 // not nearest independent lookups that could reuse the same detected word.
 const rows=labels.length,cols=candidates.length,n=cols+1;
 const matrix=new Float64Array((rows+1)*n),action=new Uint8Array((rows+1)*n);
 for(let i=1;i<=rows;i++)for(let j=1;j<=cols;j++){
  const at=i*n+j, left=matrix[at-1],up=matrix[at-n];
  matrix[at]=up;action[at]=1;
  if(left>up){matrix[at]=left;action[at]=2;}
  const a=labels[i-1],b=candidates[j-1];
  const start=Math.abs(a.startMs-b.startMs),end=Math.abs(a.endMs-b.endMs);
  if(Math.max(start,end)>220)continue;
  // Match count first (1000 per match), timing error second (0..0.44).
  const value=matrix[at-n-1]+1000-(start+end)/1000;
  if(value>matrix[at]){matrix[at]=value;action[at]=3;}
 }
 const errors=[];
 for(let i=rows,j=cols;i&&j;){
  const step=action[i*n+j];
  if(step===3){
   const a=labels[--i],b=candidates[--j];
   errors.push(Math.abs(a.startMs-b.startMs),Math.abs(a.endMs-b.endMs));
  }else if(step===2)j--;else i--;
 }
 const sizes=errors.sort((a,b)=>a-b);
 return {matches:sizes.length/2,meanBoundaryErrorMs:sizes.length?clamp(sizes.reduce((a,b)=>a+b,0)/sizes.length):null,
  p90BoundaryErrorMs:sizes.length?sizes[Math.ceil(sizes.length*.9)-1]:null};
}
export function assessReviewedWordTiming({manifest,sourceSha256,vocalSha256,durationMs,timing}={}){
 validate(manifest,{sourceSha256,vocalSha256,durationMs});
 const activity=Array.isArray(timing?.activity?.intervals)?timing.activity.intervals
  .filter((x,i,all)=>valid(x,durationMs)&&(!i||x.startMs>=all[i-1]?.endMs)).slice(0,2048):[];
 const labels=manifest.intervals.filter(span=>mostlyActive(span,activity));
 const candidates=(timing?.status==='provisional-local-word-estimates'&&Array.isArray(timing.intervals)?
  timing.intervals.filter((s,i,a)=>valid(s,durationMs)&&(!i||s.startMs>=a[i-1]?.endMs)&&mostlyActive(s,activity)).slice(0,limit):[]);
 const calibration=matchOrdered(labels,candidates);
 const support=labels.length/manifest.intervals.length,recall=labels.length?calibration.matches/labels.length:0,
  precision=candidates.length?calibration.matches/candidates.length:0;
 const validated=labels.length>=8&&support>=.85&&precision>=.80&&recall>=.80&&
  calibration.meanBoundaryErrorMs<=75&&calibration.p90BoundaryErrorMs<=120;
 return {source:'independent-reviewed-times',reviewDigest:manifest.reviewDigest,bindingDigest:fingerprint(manifest),
  status:labels.length&&support>=.85?'reviewed-word-times-supported-by-stem':'unavailable-insufficient-acoustic-support',
  // Do not apply untested or acoustically contradicted intervals.
  intervals:support>=.85?labels.map(({startMs,endMs})=>({startMs,endMs})):[],
  diagnostics:{annotatedIntervals:manifest.intervals.length,activeLabelCoverage:clamp(support),recognizedIntervals:candidates.length,
   ...calibration,precision:clamp(precision),recall:clamp(recall),
   status:validated?'meets-local-timing-gates-for-this-fixture':candidates.length<8||labels.length<8?
    'insufficient-independent-word-comparison':'failed-local-timing-gates'},
  fallback:labels.length&&support>=.85?'use-reviewed-word-times':activity.length?'use-isolated-vocal-activity-only':'no-qualified-vocal-timing',
  limitation:'Human-supplied timings are tested against isolated-stem activity; local checks do not establish word identity or certify other songs.'};
}
