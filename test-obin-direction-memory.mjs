import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {loadDirectionMemory,selectDirectionMemory} from './intelligence/obin-direction-memory.mjs';

test('owner notes are matched as genre blends and only known guardrails survive',()=>{
 const ext=[
  {id:'range-a',verifiedBy:'owner-review',genres:['Hip Hop/R&B'],enabled:['preferSingleLeadPlate']},
  {id:'range-b',verifiedBy:'owner-review',genres:['country'],enabled:['requireDistinctBackgroundActions']},
  {id:'range-c',verifiedBy:'model',genres:[],enabled:['avoidApproachReset']},
  {id:'range-d',verifiedBy:'owner-review',genres:[],enabled:['send all footage']}
 ];
 const r=selectDirectionMemory('R&B / hip-hop',ext);
 assert.deepEqual(r.evidenceIds,['cutloopz-owner-baddie-15s-v1','cutloopz-owner-baddie-15s-v2','range-a']);
 assert.equal(r.avoidApproachReset,true);
 assert.equal(Object.isFrozen(r),true);
});
test('production memory uses a private root file; malformed or redirected files fail closed',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'obin-feedback-'));
 try {
  const p=path.join(root,'obin-direction-feedback.json'), other=path.join(root,'other.json');
  const data=JSON.stringify({version:1,reviewed:[{id:'owner-verified',verifiedBy:'owner-review',genres:[],enabled:['avoidApproachReset']}]});
  await writeFile(other,data);
  await symlink(other,p);
  assert.equal((await loadDirectionMemory('pop',root)).evidenceIds.length,2);
  await rm(p);
  await writeFile(p,data);
  assert.equal((await loadDirectionMemory('pop',root)).evidenceIds.length,3);
  await writeFile(p,'{');
  assert.equal((await loadDirectionMemory('pop',root)).evidenceIds.length,2);
 } finally {await rm(root,{recursive:true,force:true});}
});
