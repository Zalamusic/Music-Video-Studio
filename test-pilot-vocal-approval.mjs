import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {nominatePilotVocal,pilotVocalControls,pilotVocalGrant} from './customer-pilot-vocal-approval.mjs';

const ids={ownerId:randomUUID(),preparationId:randomUUID()},durationSeconds=60;
const mediaProof={score:fingerprint('fixture score'),isolatedVocal:fingerprint('fixture stem'),references:[fingerprint('fixture reference')]};
const measured={alignment:{status:'zero-offset-verified',sampleCount:44100*60},intervals:[{startSeconds:12,endSeconds:18},{startSeconds:31,endSeconds:38}]};
const make=(overrides={})=>nominatePilotVocal({analysis:measured,...ids,durationSeconds,mediaProof,...overrides});
test('one exactly aligned candidate is derived locally; wrong length, short phrases or uncertain clocks cannot request singing',()=>{
 const candidate=make();assert.deepEqual(candidate.window,{startMs:12000,endMs:17000,coverage:1});
 assert.deepEqual(pilotVocalControls(candidate),{approvedSingingWindows:[{startMs:12000,endMs:17000}],pilotVocalFirstFrame:'ref-1'});
 assert.equal(make({analysis:{...measured,alignment:{...measured.alignment,status:'unknown'}}}),null);
 assert.equal(make({analysis:{...measured,alignment:{...measured.alignment,sampleCount:0}}}),null);
 assert.equal(make({analysis:{...measured,intervals:[{startSeconds:2,endSeconds:3.5}]}}),null);
 assert.notEqual(make({mediaProof:{...mediaProof,score:fingerprint('changed')}}).candidateDigest,candidate.candidateDigest);
});
test('private staging approval requires exact owner, candidate, image/lead attestation and TTL',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'obin-stage-pilot-vocal-'));const candidate=make();
 try{
  const dir=path.join(root,'approved-manifests','pilot-vocal',ids.ownerId);await mkdir(dir,{recursive:true,mode:0o700});
  const now=2000000000000,clock=()=>now;
  const target=path.join(dir,ids.preparationId+'.json');
  const grant={version:1,...ids,candidateDigest:candidate.candidateDigest,artistOnlyConfirmed:true,startReferenceConfirmed:true,expiresAt:now+600000};
  assert.equal(await pilotVocalGrant({root,...ids,candidate,clock}),false);
  await writeFile(target,JSON.stringify(grant),{mode:0o600});
  assert.equal(await pilotVocalGrant({root,...ids,candidate,clock}),true);
  assert.equal(await pilotVocalGrant({root,...ids,candidate,clock,requireLeadIsolationReview:true}),false);
  await writeFile(target,JSON.stringify({...grant,leadIsolationReview:{scope:'independent-audition',
   evidenceDigest:fingerprint('fixture explicit lead assessment'),checks:{backing:'not-material',harmonies:'not-material',adlibs:'not-material',instrumental:'not-material'}}}),{mode:0o600});
  assert.equal(await pilotVocalGrant({root,...ids,candidate,clock,requireLeadIsolationReview:true}),true);
  assert.equal(await pilotVocalGrant({root,...ids,candidate:{...candidate,candidateDigest:fingerprint('wrong')},clock}),false);
  assert.equal(await pilotVocalGrant({root,...ids,candidate,clock:()=>now+600000}),false);
  await writeFile(target,JSON.stringify({...grant,artistOnlyConfirmed:false}),{mode:0o600});
  assert.equal(await pilotVocalGrant({root,...ids,candidate,clock}),false);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('no automatic word or lead claim from mixed/unchecked audio; exact independent approval is still required',()=>{
 const wrong=make({requireWordEvidence:true});
 assert.equal(wrong,null);
 const wordTiming={status:'provisional-local-word-times',sourceFingerprint:mediaProof.score,stemFingerprint:mediaProof.isolatedVocal,
  sampleRate:44100,sampleCount:60*44100,intervals:[{startSample:12.4*44100,endSample:12.8*44100,confidence:.95},
   {startSample:13*44100,endSample:13.2*44100,confidence:.9}]};
 const r=make({requireWordEvidence:true,analysis:{...measured,wordTiming}});
 assert.ok(r?.wordTimingDigest);assert.equal(r.window.wordTimingStatus,'provisional-not-verified');
 assert.equal(make({requireWordEvidence:true,analysis:{...measured,wordTiming:{...wordTiming,sourceFingerprint:fingerprint('wrong')}}}),null);
});
