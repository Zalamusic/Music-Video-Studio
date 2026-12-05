// Objective leakage assay only against independent same-clock references.
// A Demucs vocals channel is never used as ground truth for itself.
const kinds=['lead','backing','harmonies','adlibs','instrumental'];
const levels={backing:-18,harmonies:-18,adlibs:-22,instrumental:-25,residue:-16};
const bad=(why)=>({status:'indeterminate',reason:why,leadPurityVerified:false});
const signal=(x,n)=>x instanceof Float32Array&&x.length===n;
function center(a){
 let sum=0;
 for(const v of a){if(!Number.isFinite(v)||Math.abs(v)>4)return null;sum+=v;}
 const mean=sum/a.length;
 let e=0;
 const x=Float64Array.from(a,v=>v-mean);
 for(const v of x)e+=v*v;
 return {x,e};
}
function dot(a,b){let n=0;for(let i=0;i<a.length;i++)n+=a[i]*b[i];return n;}
function solve(a,b){
 const n=b.length,m=a.map((r,i)=>[...r,b[i]]);
 for(let i=0;i<n;i++){
  let p=i;for(let j=i+1;j<n;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;
  if(Math.abs(m[p][i])<.08)return null;
  [m[i],m[p]]=[m[p],m[i]];
  const d=m[i][i];for(let j=i;j<=n;j++)m[i][j]/=d;
  for(let k=0;k<n;k++)if(k!==i){const u=m[k][i];for(let j=i;j<=n;j++)m[k][j]-=u*m[i][j];}
 }
 return m.map(r=>r[n]);
}
export function evaluateLeadIsolation({candidate,referenceTracks,independentReferences=false,sameSampleClock=false,sampleRate=8000}={}){
 const n=candidate?.length;
 if(independentReferences!==true||sameSampleClock!==true)return bad('independent-aligned-source-stems-required');
 if(sampleRate!==8000||!Number.isSafeInteger(n)||n<8000||n>80000||!signal(candidate,n)||
   !referenceTracks||Object.keys(referenceTracks).length!==kinds.length||kinds.some(k=>!signal(referenceTracks[k],n)))
  return bad('incomplete-reference-window');
 const y=center(candidate),refs=kinds.map(k=>center(referenceTracks[k]));
 if(!y||refs.some(x=>!x)||y.e/n<1e-7||refs[0].e/n<1e-7)return bad('no-measurable-lead');
 // Silence in a trusted nonlead track is allowed, but a not-provided
 // reference is not a silent track. Normalize for conditioning before fit.
 const active=kinds.map((k,i)=>({...refs[i],k})).filter(x=>x.e/n>=1e-9);
 const basis=active.map(x=>Float64Array.from(x.x,v=>v/Math.sqrt(x.e)));
 const cross=basis.map(a=>basis.map(b=>dot(a,b)));
 if(cross.some((row,i)=>row.some((v,j)=>i!==j&&Math.abs(v)>.92)))return bad('sources-too-correlated-to-separate');
 const weights=solve(cross,basis.map(a=>dot(a,y.x)));
 if(!weights||!Number.isFinite(weights[0])||weights[0]<=0||weights[0]**2/y.e<.65)return bad('candidate-lead-not-anchored');
 let residue=0;
 for(let i=0;i<n;i++){
  const rest=y.x[i]-basis.reduce((x,b,j)=>x+weights[j]*b[i],0);
  residue+=rest*rest;
 }
 const db=x=>Math.max(-100,Number((10*Math.log10(Math.max(1e-10,x/weights[0]**2))).toFixed(2)));
 const metrics=Object.fromEntries(kinds.slice(1).map(k=>{
  const i=active.findIndex(x=>x.k===k);
  return [k,i<0?null:db(weights[i]**2)];
 }));
 metrics.residue=db(residue);
 const blockers=Object.keys(levels).filter(k=>metrics[k]!==null&&metrics[k]>levels[k]);
 return {status:blockers.length?'interference-detected':'passed-against-independent-references',
  metricsDbRelativeToLead:metrics,thresholdsDbRelativeToLead:levels,blockers,
  leadPurityVerified:blockers.length===0,scope:'this-window-and-reference-set-only',verifiesIdentityOrLyrics:false};
}

/** Load exact prepared raw mono Float32LE, one private mode-0600 file per
 * aligned research track. No external tools, URLs or training assets. */
export async function assessPrivateLeadIsolation({root,manifest}={}){
 const [{open,realpath}, {constants}, {createHash}, {default:path}] = await Promise.all([
  import('node:fs/promises'),import('node:fs'),import('node:crypto'),import('node:path')]);
 const eligible=typeof root==='string'&&path.isAbsolute(root)&&await realpath(root)===root&&manifest?.version===1&&
  manifest.reviewedIndependentSources===true&&manifest.reviewedSampleClock===true&&manifest.sampleRate===8000&&
  Number.isSafeInteger(manifest.startSample)&&manifest.startSample>=0&&manifest.startSample<=8000*360;
 if(!eligible)return bad('private-source-independence-or-clock-unattested');
 const use=async spec=>{
  if(!spec||typeof spec.path!=='string'||!spec.path.startsWith(root+path.sep)||await realpath(spec.path)!==spec.path||
    !/^[0-9a-f]{64}$/.test(spec.sha256??''))throw Error('Candidate and references need exact private files');
  const f=await open(spec.path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const st=await f.stat();
   if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||st.size<32000||st.size>320000||st.size%4)throw Error('Invalid private sample file');
   const raw=await f.readFile();
   if(raw.length!==st.size||createHash('sha256').update(raw).digest('hex')!==spec.sha256)throw Error('Sample digest changed');
   return Float32Array.from({length:raw.length/4},(_,i)=>raw.readFloatLE(i*4));
  }finally{await f.close();}
 };
 const candidate=await use(manifest.candidate), refs=manifest.referenceTracks;
 if(!refs||Object.keys(refs).length!==kinds.length||kinds.some(k=>!refs[k]))return bad('all-five-independent-reference-tracks-required');
 if(new Set([manifest.candidate.sha256,...kinds.map(k=>refs[k].sha256)]).size<2)return bad('candidate-cannot-be-its-own-reference');
 const signals=await Promise.all(kinds.map(k=>use(refs[k])));
 const assessment=evaluateLeadIsolation({candidate,referenceTracks:Object.fromEntries(kinds.map((k,i)=>[k,signals[i]])),
  independentReferences:true,sameSampleClock:true});
 const evidence={...assessment,window:{startSample:manifest.startSample,count:candidate.length,sampleRate:8000},
  bindingDigest:createHash('sha256').update([manifest.candidate.sha256,...kinds.map(k=>refs[k].sha256),manifest.startSample].join(':')).digest('hex'),
  disclosesRawMedia:false};
 return evidence;
}
