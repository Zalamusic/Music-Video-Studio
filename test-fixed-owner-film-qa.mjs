import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixedOwnerQualityScope,qualifyFixedOwnerFootage} from './customer-owner-footage-review.mjs';
import {createCustomerWorker} from './customer-worker.mjs';

const sample=()=>{
 const id=randomUUID(),orderId=randomUUID(),userId='fixture-owner-qc';
 const clips=[false,true].map((changeLook,i)=>({number:i+1,startSeconds:i*5,durationSeconds:5,engine:'minimax',
  pilotId:'minimax:max:qa-test-'+i,status:'ready',intelligence:{singing:false,cinematography:{size:i?'CU':'WS'},
   blocking:{lookId:'look-'+i,changeLook,body:i?'Hold the breath and react':'Approach once'}}}));
 const job={id,status:'ready',durationSeconds:10,format:'landscape',strictOwnerFootage:{orderId,userId},clips};
 const order={id:orderId,userId,ownerAuthorization:true,jobId:id,plan:{}};
 return {job,order};
};

test('new fixed-grid QA is owner tied, audit-only, and cannot approve a wardrobe cut from model prose',()=>{
 const {job,order}=sample();
 assert.throws(()=>fixedOwnerQualityScope(job,{...order,userId:'different-owner'}),/boundary/);
 let s=fixedOwnerQualityScope(job,order);
 assert.equal(s.oacaaVariable.kind,'obin-fixed-owner-footage-v1');
 assert.deepEqual(s.clips.map(c=>c.pilotId),job.clips.map(c=>c.pilotId));
 assert.equal(s.oacaaVariable.shots[1].footageQuality.wardrobeTransition,null);
 assert.equal(s.oacaaVariable.shots[1].footageQuality.shotSize,'CU');
 s=fixedOwnerQualityScope(job,{...order,plan:{wardrobeLooks:[{photoIndex:0},{photoIndex:1}]}});
 assert.deepEqual(s.oacaaVariable.shots[1].footageQuality.wardrobeTransition,{from:'look-0',to:'look-1'});
});

test('the strict fixed owner worker holds missing footage review without marking an order delivered or submitting retries',async()=>{
 const {job,order}=sample();
 let finish=0,retry=0,submitted=0;
 const w=createCustomerWorker({enabled:()=>true,orders:{nextWork:()=>order,finish:()=>{finish++;},review(){throw Error('Recoverable gate must hold, not abandon');}},
  coordinator:{read:()=>job,retryRejected(){retry++;}},experience:{tick(){submitted++;}},
  assemble(){throw Object.assign(Error('Awaiting exact footage reviewer'),{code:'OBIN_VARIABLE_QA_WAITING'});}});
 assert.deepEqual(await w.runOnce(),{state:'awaiting-footage-qualification'});
 assert.deepEqual([finish,retry,submitted],[0,0,0]);
 const output=await mkdtemp(join(tmpdir(),'fixed-owner-qa-'));
 try{
  let qjob;
  await assert.rejects(qualifyFixedOwnerFootage({job,order,quality:{prepare(x){qjob=x;throw Error('fixture gate installed');}},output}),/fixture gate/);
  assert.ok(qjob.oacaaVariable.shots.every(x=>x.renderKey.length===64));
  assert.equal(job.oacaaVariable,undefined);
 }finally{await rm(output,{recursive:true,force:true});}
});
