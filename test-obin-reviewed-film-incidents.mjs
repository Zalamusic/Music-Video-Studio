import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOcme} from './intelligence/ocme.mjs';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';

const tenant='owner-a', second='owner-b',token=Symbol('trusted'),hash=fingerprint('attached exact production');
const input={tenant,assetDigest:hash,durationMs:60000,source:'owner-reported-and-sampled',findings:[
 {issue:'wardrobe-continuity',assessment:'observed',sampleMs:[5000,15000]},
 {issue:'lead-duplication',assessment:'suspected',sampleMs:[25000]},
 {issue:'singing-route-unverified',assessment:'reported',sampleMs:[]}]};
const open=(root,verify=false)=>createOcme({root,mode:'shadow',authorizeFilmIncident:(cap,r)=>cap===token&&[tenant,second].includes(r.tenant)&&
 (r.command==='list-incidents'||r.command==='record-incident'&&r.assetDigest===hash||
  verify&&r.command==='record-verified-correction'&&r.proofDigest===fingerprint('independent-review-attestation'))});
test('real-film incident classes are tenant scoped, durable, idempotent, erasable and never promoted',async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'obin-incidents-')));
 try{
  const a=open(root),result=a.recordFilmIncident(input,token);
  assert.equal(result.sharedPromotion,false);assert.deepEqual(a.recordFilmIncident(input,token),result);
  const b=open(root);
  assert.equal(b.listFilmIncidents(tenant,token).length,1);
  assert.deepEqual(b.listFilmIncidents(tenant,token)[0].issues,input.findings);
  assert.equal(b.listFilmIncidents(second,token).length,0);
  assert.throws(()=>b.listFilmIncidents(tenant,false),/authorization/);
  assert.throws(()=>b.recordFilmIncident({...input,source:'owner-reported'},token),/masquerade/);
  assert.throws(()=>b.recordFilmIncident({...input,findings:[{issue:'singing-route-unverified',assessment:'observed',sampleMs:[5000]}]},token),/cannot prove provider/);
  assert.equal((await readFile(join(root,'obin-cinematic-memory-v1.sqlite3'))).includes(Buffer.from(hash)),false);
  assert.equal(b.clearTenant(tenant),1);
  assert.deepEqual(open(root).listFilmIncidents(tenant,token),[]);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('only separately authorized independent corrected-film evidence can be recorded, never proven for shared use',async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),'obin-correction-')));
 try{
  const a=open(root),incidentId=a.recordFilmIncident(input,token).id;
  const c={tenant,incidentId,issue:'wardrobe-continuity',proofDigest:fingerprint('independent-review-attestation'),
   assessment:'independently-verified-actual-correction',protectedFootage:true,testedProduction:true};
  assert.throws(()=>a.recordFilmCorrection(c,token),/authorization/);
  const b=open(root,true);
  assert.throws(()=>b.recordFilmCorrection({...c,testedProduction:false},token),/actual-production/);
  assert.throws(()=>b.recordFilmCorrection({...c,tenant:second},token),/no matching/);
  assert.throws(()=>b.recordFilmCorrection({...c,issue:'shot-scale'},token),/proof required/);
  const qualified=b.recordFilmCorrection(c,token);
  assert.equal(qualified.status,'verified-for-this-production-only');
  assert.equal(qualified.sharedPromotion,false);
  assert.deepEqual(open(root,true).recordFilmCorrection(c,token),qualified);
  assert.deepEqual(b.stats(),a.stats());
 }finally{await rm(root,{recursive:true,force:true});}
});
