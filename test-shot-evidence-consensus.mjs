import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createShotEvidenceConsensus} from './intelligence/oacaa/shot-evidence-consensus.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const now=123450000;
const request={requestDigest:sha('versioned customer request'),assetDigest:sha('exact receipt-bound clip bytes'),required:['identity']};
const bases={identity:'approved-appearance-over-retained-clip',wardrobe:'approved-wardrobe-over-retained-clip',
 'artist-lip-sync':'artist-only-timed-audiovisual-alignment','background-purpose':'purpose-and-timing-over-retained-clip',
 editorial:'approved-timeline-in-final-assembly','original-score':'approved-score-in-final-assembly'};
function inspector(tag,overrides={}){
 const {mode='calibrated-full-coverage',lineage=tag,qualification=mode==='sampled-observation'?null:
  {status:'operationally-validated',suiteDigest:sha('fixture-suite-'+tag),expiresAt:now+5000},dimensions=['identity'],status='pass',
  coverage=mode==='sampled-observation'?'sample-set':mode==='measurement'?'whole-approved-assembly':'exact-retained-clip',
  proofId=tag,absence=null,patchReport=x=>x,inspect}=overrides;
 return {id:tag,mode,lineage,qualification,dimensions,inspect:inspect??(async r=>patchReport({
  requestDigest:r.requestDigest,assetDigest:r.assetDigest,rows:r.required.map(d=>({
   dimension:d,status,coverage,basis:bases[d],evidenceDigest:sha('fixture-evidence-'+proofId+'-'+d),absence,
  })),
 }))};
}
const evaluate=(list,req=request,opts)=>createShotEvidenceConsensus({inspectors:list,clock:()=>now,...opts}).evaluate(req);

test('empty or sampled evidence remains held; neither favorable model labels nor wrong coverage count as passes',async()=>{
 assert.equal((await evaluate([])).verdict,'hold');
 const sampleA=inspector('sample-a',{mode:'sampled-observation'});
 const sampleB=inspector('sample-b',{mode:'sampled-observation'});
 const result=await evaluate([sampleA,sampleB]);
 assert.equal(result.verdict,'hold');
 assert.equal(result.checks[0].status,'held');
 assert.equal(result.checks[0].acceptedEvidence.length,0);
 const mislabeled={...sampleB,inspect:r=>inspector('spoof-test').inspect(r)};
 const spoof=await evaluate([sampleA,mislabeled]);
 assert.equal(spoof.verdict,'hold');
 assert.equal(spoof.failures[0].reason,'invalid-or-unavailable-evidence');
});

test('independent validated coverage can complete only the exact requested dimension without human review',async()=>{
 // Simulated previously operationally qualified host adapters, not a real
 // identity verifier. The positive branch qualifies the gate's wiring only.
 const complete=await evaluate([inspector('stack-one'),inspector('stack-two')]);
 assert.equal(complete.verdict,'pass');
 assert.equal(complete.checks[0].status,'qualified');
 assert.equal(complete.scope,'required-checks-only');
 assert.equal(complete.authorizesProviderCalls,false);
 assert.equal(complete.authorizesRegeneration,false);
 assert.equal(complete.authorizesDelivery,false);
 assert.equal(complete.productionQualifiesBeyondRequiredChecks,false);
 assert.match(complete.receiptDigest,/^[a-f0-9]{64}$/);
 const singing=await evaluate([inspector('stack-one'),inspector('stack-two')],{...request,required:['identity','artist-lip-sync']});
 assert.equal(singing.verdict,'hold');
 assert.equal(singing.checks.at(-1).reason,'no-evidence');
});

test('shared evidence, implementation lineage, or qualification dataset does not count twice',async()=>{
 const first=inspector('one');
 for(const other of [
  inspector('second',{lineage:'one'}),
  inspector('second',{proofId:'one'}),
  inspector('second',{qualification:first.qualification}),
 ]){
  const result=await evaluate([first,other]);
  assert.equal(result.verdict,'hold');
  assert.equal(result.checks[0].reason,'insufficient-independent-full-coverage');
 }
});

test('contradiction is held; two separately verified failures identify only the affected requirement',async()=>{
 const failA=inspector('one-negative',{status:'fail'}),failB=inspector('two-negative',{status:'fail'});
 const contrary=await evaluate([inspector('one-positive'),failA,failB]);
 assert.equal(contrary.verdict,'hold');
 assert.equal(contrary.checks[0].reason,'conflicting-evidence');
 const sampledConcern=await evaluate([inspector('one-positive'),inspector('two-positive'),inspector('sampled-issue',{mode:'sampled-observation',status:'fail'})]);
 assert.equal(sampledConcern.verdict,'hold');
 assert.equal(sampledConcern.checks[0].sampledAdvisoryConcern,true);
 const rejected=await evaluate([failA,failB],{...request,required:['identity','wardrobe']});
 assert.equal(rejected.verdict,'review');
 assert.deepEqual(rejected.issues,['identity']);
 assert.equal(rejected.authorizesRegeneration,false);
});

test('not applicable requires corroborated actual absence, not simply omitted requirements',async()=>{
 const dimensions=['background-purpose'];
 const both=['first-absence','second-absence'].map(x=>inspector(x,{dimensions,status:'not-applicable',absence:'no-background-characters-in-reviewed-clip'}));
 const absent=await evaluate(both,{...request,required:dimensions});
 assert.equal(absent.verdict,'pass');
 assert.equal(absent.checks[0].status,'not-applicable');
 const invented=await evaluate(['invalid-first','invalid-second'].map(x=>inspector(x,{status:'not-applicable',absence:'no-background-characters-in-reviewed-clip'})));
 assert.equal(invented.verdict,'hold');
 assert.equal(invented.failures.length,2);
});

test('expired qualification, unbound receipts, and inspection deadline remain held',async()=>{
 const expired=inspector('expired',{qualification:{status:'operationally-validated',suiteDigest:sha('old-suite'),expiresAt:now}});
 const changed=inspector('changed',{patchReport:x=>({...x,requestDigest:sha('changed-request')})});
 let aborted=false;
 const hung=inspector('hung',{inspect:({signal})=>new Promise(()=>signal.addEventListener('abort',()=>{aborted=true;},{once:true}))});
 const out=await evaluate([expired,changed,hung],request,{timeoutMs:20});
 assert.equal(out.verdict,'hold');
 assert.equal(aborted,true);
 assert.deepEqual(out.failures,[{inspector:'changed',reason:'invalid-or-unavailable-evidence'},{inspector:'expired',reason:'qualification-expired'},
  {inspector:'hung',reason:'deadline-exceeded'}]);
});

test('actual CPU-decoded candidate clip clock does not prove final editorial or original score',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'quality-measurement-'));
 try{
  const mp4=path.join(root,'test.mp4');
  const written=spawnSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=64x64:rate=24:duration=1',
   '-c:v','libx264','-threads','1','-pix_fmt','yuv420p',mp4],{encoding:'utf8'});
  assert.equal(written.status,0,written.stderr);
  const bytes=sha(await readFile(mp4));
  const frameEvidence=spawnSync('ffprobe',['-v','error','-select_streams','v:0','-count_frames',
   '-show_entries','stream=nb_read_frames,avg_frame_rate','-of','json',mp4],{encoding:'utf8'});
  assert.equal(frameEvidence.status,0,frameEvidence.stderr);
  assert.deepEqual(JSON.parse(frameEvidence.stdout).streams,[{avg_frame_rate:'24/1',nb_read_frames:'24'}]);
  const one=inspector('frame-clock',{mode:'measurement',dimensions:['editorial'],inspect:async r=>({
   requestDigest:r.requestDigest,assetDigest:r.assetDigest,rows:[{dimension:'editorial',status:'pass',
    basis:'candidate-exact-frame-clock',coverage:'exact-retained-clip',evidenceDigest:sha(frameEvidence.stdout),absence:null}],
  })});
  const output=await evaluate([one],{...request,assetDigest:bytes,required:['editorial','original-score']});
  assert.equal(output.verdict,'hold');
  assert.ok(output.checks.every(x=>x.status==='held'));
 }finally{await rm(root,{recursive:true,force:true});}
});
