import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync,backup} from 'node:sqlite';
import {createOcme} from './intelligence/ocme.mjs';
import {checkOcmeMemoryHealth as check} from './intelligence/ocme-v2/memory-health-v21.mjs';

const filename='obin-cinematic-memory-v1.sqlite3';
const context={id:'grounded',engine:'minimax',revision:'health-test-r1',format:'vertical',genre:'R&B',task:'ensemble'};
const endpoint='minimax/h3-max/reference-to-video';
const review=status=>({...context,status,reviewedBy:'operator-reviewed',rightsCleared:true,
 evidence:[1,2,3].map(i=>({projectAlias:'private-value-'+i,receiptAlias:'receipt-key-'+i,endpoint,
  revision:context.revision,format:context.format,task:context.task,reviewed:true,holdout:false,
  outcome:status==='failed'?'negative':'positive'}))});
const fixture=fn=>async()=>{
 const mount=realpathSync(mkdtempSync(join(tmpdir(),'ocme-health-fixture-')));
 const root=join(mount,'live'), baseline=join(mount,'restore');
 try{
  mkdirSync(root,{mode:0o700});mkdirSync(baseline,{mode:0o700});
  const ocme=createOcme({root,mode:'shadow'});
  await fn({mount,root,baseline,ocme});
 }finally{rmSync(mount,{recursive:true,force:true});}
};
async function snapshot(root,baseline){
 const live=new DatabaseSync(join(root,filename),{readOnly:true});
 try{await backup(live,join(baseline,filename));}finally{live.close();}
 chmodSync(join(baseline,filename),0o600);
}
test('checks actual SQLite pragmas and fixture review without surfacing paths, records, digests or false durability',fixture(async ({root,mount,baseline,ocme})=>{
 assert.equal(ocme.reviewTechnique(review('failed')).status,'failed');
 assert.equal(ocme.observe({...context,tenant:'customer-secret-fixture',modelRevision:context.revision,
  eventKey:'job-secret/shot',outcome:'visual_review',issues:['hovering'],recipeIds:['grounded']}),true);
 await snapshot(root,baseline);
 const p=join(root,filename), before=readFileSync(p);
 const out=check({root,expectedMount:mount,baselineSnapshotRoot:baseline});
 assert.deepEqual(out,{health:'ok',schema:'ocme-ledger-v1',userVersion:0,journalMode:'wal',integrity:'ok',
  reviewPreservation:'matched-reviewed-records',configuredVolume:'path-matched',providerPersistence:'unverified'});
 assert.deepEqual(readFileSync(p),before);
 assert.doesNotMatch(JSON.stringify(out),/customer-secret|job-secret|ocme-health-fixture|private-value|[a-f0-9]{64}/);
 const cli=fileURLToPath(new URL('./intelligence/ocme-v2/memory-health-v21.mjs',import.meta.url));
 const run=spawnSync(process.execPath,[cli,root,baseline],{encoding:'utf8',env:{...process.env,OCME_EXPECTED_MOUNT:mount}});
 assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),out);
 assert.equal(ocme.reviewTechnique(review('proven')).status,'proven');
 assert.equal(check({root,baselineSnapshotRoot:baseline}).reason,'reviewed-knowledge-mismatch');
}));
test('fails closed for a missing DB, unsafe root, sidecar symlink or unverified volume path without creating DB',fixture(async({root,baseline,mount,ocme})=>{
 assert.equal(check({root}).reason,'ledger-not-found');
 assert.equal(existsSync(join(root,filename)),false);
 ocme.stats();
 assert.equal(check({root,expectedMount:baseline}).reason,'configured-volume-mismatch');
 chmodSync(root,0o755);
 assert.equal(check({root,expectedMount:mount}).reason,'root-not-private');
 chmodSync(root,0o700);
 const wal=join(root,filename+'-wal');
 symlinkSync(join(root,filename),wal);
 assert.equal(check({root}).reason,'unsafe-file-or-sidecar');
}));
test('an intact empty rehearsal is not evidence of learned-rule preservation; unknown migrations block',fixture(async({root,baseline,ocme})=>{
 ocme.stats();await snapshot(root,baseline);
 assert.equal(check({root,baselineSnapshotRoot:baseline}).reviewPreservation,'no-reviewed-evidence');
 assert.equal(check({root,baselineSnapshotRoot:root}).reason,'baseline-must-be-separate');
 const db=new DatabaseSync(join(root,filename));
 try{db.exec('PRAGMA user_version=5');}finally{db.close();}
 assert.equal(check({root}).reason,'unsupported-migration-version');
}));
