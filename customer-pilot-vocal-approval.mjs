// Owner-only staging bridge to the existing CPU stem and timeline. Mere
// energy, a model output or an HTTP field is never evidence of lead identity.
import path from 'node:path';
import {constants} from 'node:fs';
import {lstat,open,realpath} from 'node:fs/promises';
import {fingerprint,sha256,supportedKeys} from './intelligence/oacaa/canonical.mjs';
const integer=x=>Number.isSafeInteger(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const err=s=>{throw Error(s);};
const fields=['version','ownerId','preparationId','candidateDigest','artistOnlyConfirmed','startReferenceConfirmed','leadIsolationReview','expiresAt'];
const coverage=(intervals,start,end)=>Math.min(1,intervals.reduce((n,[a,b])=>n+Math.max(0,Math.min(b,end)-Math.max(a,start)),0)/(end-start));

/** Nominate at most one readable 5-second performance window using measured
 * aligned stem activity. Caller separately confirms lead and exact starting
 * image for the pilot; no locked window is moved afterwards. **/
export function nominatePilotVocal({analysis,durationSeconds,mediaProof,ownerId,preparationId,referenceIndex=0,requireWordEvidence=false}={}){
 if(!uuid(ownerId)||!uuid(preparationId)||!integer(durationSeconds)||durationSeconds<15||durationSeconds>60||
  !sha256(mediaProof?.score)||!sha256(mediaProof?.isolatedVocal)||!Array.isArray(mediaProof.references)||
  !integer(referenceIndex)||!sha256(mediaProof.references[referenceIndex])||!Array.isArray(analysis?.intervals)||analysis.intervals.length>700)
  return null;
 const a=analysis.alignment;
 if(!a||a.status!=='zero-offset-verified'||a.sampleCount!==44100*durationSeconds)return null;
 const source=analysis.intervals.map(x=>[x.startSeconds,x.endSeconds]).filter(([s,e])=>Number.isFinite(s)&&Number.isFinite(e)&&s>=0&&e>s&&e<=durationSeconds+.02);
 if(source.some((x,i)=>i&&x[0]<source[i-1][1]))return null;
 const timing=analysis.wordTiming;
 const wordEvidence=timing?.status==='provisional-local-word-times'&&timing.sourceFingerprint===mediaProof.score&&
  timing.stemFingerprint===mediaProof.isolatedVocal&&timing.sampleRate===44100&&timing.sampleCount===durationSeconds*44100&&
  Array.isArray(timing.intervals)&&timing.intervals.length<=800
   ?timing.intervals.filter(w=>integer(w?.startSample)&&integer(w.endSample)&&w.startSample>=0&&w.endSample>w.startSample&&
     w.endSample<=timing.sampleCount&&Number.isFinite(w.confidence)&&w.confidence>=.82&&w.confidence<=1):[];
 if(requireWordEvidence&&!wordEvidence.length)return null;
 const choices=[];
 for(let start=3;start+8<=durationSeconds;start++){
  const end=start+5,cov=coverage(source,start,end);
  if(cov<.8||coverage(source,start,start+1)<.45||coverage(source,end-1,end)<.45)continue;
  const startSample=start*44100,endSample=end*44100;
  if(wordEvidence.some(w=>[startSample,endSample].some(t=>w.startSample<t&&t<w.endSample)))continue;
  const wordCount=wordEvidence.filter(w=>w.startSample>=startSample&&w.endSample<=endSample).length;
  if(requireWordEvidence&&wordCount<2)continue;
  choices.push({startMs:start*1000,endMs:end*1000,coverage:Math.round(cov*1000)/1000,
   ...(wordCount?{wordCount,wordTimingStatus:'provisional-not-verified'}:{})});
 }
 choices.sort((a,b)=>b.coverage-a.coverage||a.startMs-b.startMs);
 const window=choices[0];if(!window)return null;
 const record={kind:'pilot-vocal-window-v1',ownerId,preparationId,scoreSha256:mediaProof.score,stemSha256:mediaProof.isolatedVocal,
  referenceSha256:mediaProof.references[referenceIndex],referenceId:'ref-'+(referenceIndex+1),window,...(window.wordCount?{wordTimingDigest:fingerprint({modelRevision:timing.modelRevision??null,sampleRate:timing.sampleRate,sampleCount:timing.sampleCount,
    intervals:wordEvidence.filter(w=>w.startSample>=window.startMs*44.1&&w.endSample<=window.endMs*44.1)})}:{})};
 return {...record,candidateDigest:fingerprint(record)};
}

export async function pilotVocalGrant({root,ownerId,preparationId,candidate,requireLeadIsolationReview=false,clock=Date.now}={}){
 if(!path.isAbsolute(root)||!uuid(ownerId)||!uuid(preparationId)||await realpath(root)!==root)return false;
 const directory=path.join(root,'approved-manifests','pilot-vocal',ownerId);
 let h;
 try{
  const d=await lstat(directory);
  if(!d.isDirectory()||(d.mode&0o077)!==0||await realpath(directory)!==directory)return false;
  h=await open(path.join(directory,preparationId+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const f=await h.stat();if(!f.isFile()||f.nlink!==1||(f.mode&0o077)!==0||f.size>2048)return false;
  const p=JSON.parse(await h.readFile('utf8')),now=clock();
  const review=p.leadIsolationReview;
  const q=['backing','harmonies','adlibs','instrumental'];
  const evidence=!!review&&supportedKeys(review,['scope','checks','evidenceDigest'])&&
    ['independent-audition','independent-aligned-reference-assay'].includes(review.scope)&&sha256(review.evidenceDigest)&&
    supportedKeys(review.checks,q)&&Object.keys(review.checks).length===q.length&&q.every(k=>review.checks[k]==='not-material');
  return (!requireLeadIsolationReview||evidence)&&supportedKeys(p,fields)&&p.version===1&&p.ownerId===ownerId&&p.preparationId===preparationId&&
   sha256(p.candidateDigest)&&(!candidate||p.candidateDigest===candidate.candidateDigest)&&
   p.artistOnlyConfirmed===true&&p.startReferenceConfirmed===true&&integer(p.expiresAt)&&p.expiresAt>now&&p.expiresAt<=now+86400000;
 }catch(e){if(e.code==='ENOENT'||e instanceof SyntaxError)return false;throw e;}
 finally{await h?.close();}
}

export function pilotVocalControls(candidate){
 if(!sha256(candidate?.candidateDigest)||candidate.kind!=='pilot-vocal-window-v1'||!/^ref-[1-6]$/.test(candidate.referenceId)||
  !integer(candidate.window?.startMs)||candidate.window.endMs!==candidate.window.startMs+5000)err('Invalid scoped pilot vocal proposal');
 return {approvedSingingWindows:[{startMs:candidate.window.startMs,endMs:candidate.window.endMs}],pilotVocalFirstFrame:candidate.referenceId};
}
