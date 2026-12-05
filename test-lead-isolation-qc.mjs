import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateLeadIsolation} from './customer-lead-isolation-qc.mjs';
const hz=8000,N=16000;
const tracks=()=>Object.fromEntries(['lead','backing','harmonies','adlibs','instrumental'].map((k,i)=>[k,Float32Array.from({length:N},
 (_,n)=>.2*Math.sin(2*Math.PI*[157,211,285,319,91][i]*n/hz))]));
const between=(refs,parts)=>Float32Array.from({length:N},(_,i)=>Object.entries(parts).reduce((s,[k,v])=>s+v*refs[k][i],0));
const run=(referenceTracks,candidate)=>evaluateLeadIsolation({candidate,referenceTracks,independentReferences:true,sameSampleClock:true});
test('measures backing, harmony, ad-lib and instrumental contamination independently',()=>{
 const r=tracks();
 const q=run(r,between(r,{lead:1,backing:.3,harmonies:.25,adlibs:.2,instrumental:.17}));
 assert.equal(q.status,'interference-detected');assert.deepEqual(q.blockers,['backing','harmonies','adlibs','instrumental']);
 assert.ok(Math.abs(q.metricsDbRelativeToLead.backing-20*Math.log10(.3))<.03);
 const cleaner=run(r,between(r,{lead:1,backing:.03,harmonies:.03,adlibs:.02,instrumental:.02}));
 assert.equal(cleaner.leadPurityVerified,true);assert.equal(cleaner.verifiesIdentityOrLyrics,false);
});
test('refuses mixture-only, clock mismatch, missing stems, and correlated source overclaim',()=>{
 const r=tracks();
 assert.equal(evaluateLeadIsolation({candidate:r.lead,referenceTracks:r}).leadPurityVerified,false);
 assert.equal(run({...r,harmonies:r.lead},r.lead).reason,'sources-too-correlated-to-separate');
 const {adlibs,...incomplete}=r;
 assert.equal(run(incomplete,r.lead).reason,'incomplete-reference-window');
 assert.equal(evaluateLeadIsolation({candidate:r.lead,referenceTracks:r,independentReferences:true,sameSampleClock:false}).leadPurityVerified,false);
});
