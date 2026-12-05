// Deterministic, low-risk craft validation. No model opinion, lyrics, raw media,
// private project data, copied prompts, or external instructions are accepted.
export const FILM_AUTO_POLICY='detached-beat-alignment-v1';
export const FILM_AUTO_TECHNIQUE='visual-rhythm-performance';
const finiteUnit=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const ms=(x,d)=>Number.isSafeInteger(x)&&x>0&&x<d;
const round=x=>Number(x.toFixed(4));
const validList=(x,d,max)=>Array.isArray(x)&&x.length<=max&&x.every((v,i)=>Number.isSafeInteger(v)&&v>=0&&v<d&&(!i||x[i-1]<v));
function proximity(t,marks,d){
 let lo=0,hi=marks.length;
 while(lo<hi){const mid=(lo+hi)>>1;if(marks[mid]<t)lo=mid+1;else hi=mid;}
 return Math.min(Math.abs(t-(marks[lo]??marks[0]+d)),Math.abs(t-(marks[lo-1]??marks.at(-1)-d)));
}
const rate=(xs,fn)=>xs.filter(fn).length/xs.length;

// Input comes only from the trusted, rights-gated local study service. All
// thresholds are qualification heuristics, not probabilities or claims of intent.
export function evaluateDetachedFilmStudy(report){
 const audio=report?.measurements?.audio, duration=report?.source?.durationMs;
 const beats=audio?.rhythm?.beatMs, boundaries=report?.measurements?.boundaries;
 if(report?.kind!=='oacaa-film-school-study'||!Number.isSafeInteger(duration)||duration<12000||duration>180000||
    audio?.status!=='analyzed-local-track'||!finiteUnit(audio?.rhythm?.tempoConfidence)||audio.rhythm.tempoConfidence<.6||
    !validList(beats,duration,1000)||beats.length<16||!Array.isArray(boundaries)||boundaries.length>2000)
  return Object.freeze({disposition:'insufficient'});
 const cuts=[...new Set(boundaries.filter(x=>x?.used===true&&ms(x.atMs,duration)).map(x=>x.atMs))].sort((a,b)=>a-b);
 const halves=[cuts.filter(x=>x<duration/2),cuts.filter(x=>x>=duration/2)];
 if(cuts.length<12||halves.some(xs=>xs.length<5)||cuts.at(-1)-cuts[0]<duration*.55||
    beats[0]>duration*.12||beats.at(-1)<duration*.88)
  return Object.freeze({disposition:'insufficient'});
 const gaps=beats.slice(1).map((beat,i)=>beat-beats[i]).sort((a,b)=>a-b);
 const tolerance=Math.min(90,Math.max(40,Math.round(gaps[Math.floor(gaps.length/2)]*.18)));
 const aligned=(t)=>proximity(t,beats,duration)<=tolerance;
 // Independent analytical checks are conservative: a full-track circular shift
 // null, and replication in both disjoint halves using an inter-beat midpoint
 // control. A single track remains only one source, regardless of check count.
 const observed=rate(cuts,aligned);
 const shifts=Array.from({length:32},(_,i)=>Math.round(duration*(i+1)/33));
 const control=shifts.reduce((n,shift)=>n+rate(cuts,t=>aligned((t+shift)%duration)),0)/shifts.length;
 const pDuty=2*tolerance*beats.length/duration;
 const halfBeatMarks=beats.slice(1).map((b,i)=>Math.round((b+beats[i])/2));
 const repl=Math.min(...halves.map(xs=>rate(xs,aligned)-rate(xs,t=>proximity(t,halfBeatMarks,duration)<=tolerance)));
 const lift=observed-Math.max(control,pDuty);
 const supports=observed>=.65&&lift>=.26&&repl>=.25;
 // A well-measured failure to reproduce is quarantined, never a new technique
 // teaching OBIN to cut off-beat. Marginal evidence remains unqualified.
 const contrasts=observed<=.3&&repl<=0&&lift<=.06;
 return Object.freeze({disposition:supports?'supports':contrasts?'contradicts':'inconclusive',
   policy:FILM_AUTO_POLICY, cutCount:cuts.length, observed:round(observed),
   comparativeLift:round(lift), splitReplication:round(repl),
   confidence:round(Math.min(audio.rhythm.tempoConfidence,Math.max(0,Math.min(1,(observed+lift+repl)/2))))});
}
