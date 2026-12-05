import test from 'node:test';
import assert from 'node:assert/strict';
import {cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const childScript = String.raw`
import assert from 'node:assert/strict';
import {DatabaseSync, backup} from 'node:sqlite';
import {chmodSync} from 'node:fs';
import {createOcme} from '__MODULE__';
const [root, action, snapshot] = process.argv.slice(1);
const clock = () => 1800000000000;
const ocme = createOcme({root, mode:'apply', clock});
const scene = {engine:'minimax', modelRevision:'offline-persistence-fixture-r1',
  format:'vertical', genre:'R&B', task:'ensemble', authorization:'obin', singing:false,
  shotText:'The lead walks one step; guests react.', hasRequestedExtras:true};
const base = 'The artist wears a black jacket inside an amber club. Left profile, static camera.';
const endpoint = 'minimax/h3-max/reference-to-video';
if (action === 'write') {
  assert.ok(ocme.consider(base, scene).proposedRecipeIds.includes('grounded'));
  const reviewed = ocme.reviewTechnique({id:'grounded', engine:scene.engine, revision:scene.modelRevision,
    format:scene.format, task:scene.task, genre:scene.genre, status:'failed', reviewedBy:'operator-reviewed',
    rightsCleared:true, evidence:[1,2,3].map(i=>({projectAlias:'fixture-work-'+i, receiptAlias:'fixture-receipt-'+i,
    endpoint, revision:scene.modelRevision, format:scene.format, task:scene.task, reviewed:true, holdout:false, outcome:'negative'}))});
  assert.equal(reviewed?.status, 'failed');
  assert.equal(ocme.observe({tenant:'fixture-A',eventKey:'fixture-job/shot-1',...scene,outcome:'visual_review',
    issues:['hovering'],recipeIds:['grounded']}),true);
} else if (action === 'backup') {
  const live = new DatabaseSync(root+'/obin-cinematic-memory-v1.sqlite3', {readOnly:true});
  try {
    await backup(live, snapshot);
    chmodSync(snapshot,0o600);
  } finally { live.close(); }
} else {
  const newerRevision = {...scene, modelRevision:'offline-persistence-fixture-r2'};
  assert.ok(!ocme.consider(base, scene).proposedRecipeIds.includes('grounded'));
  assert.ok(ocme.consider(base, newerRevision).proposedRecipeIds.includes('grounded'));
  const privateEvents = ocme.listTenantEvents('fixture-A');
  assert.equal(privateEvents.length, 1);
  assert.deepEqual(privateEvents[0].issue_codes, ['hovering']);
  assert.deepEqual(ocme.listTenantEvents('fixture-B'), []);
  if (action === 'restore') {
    const db = new DatabaseSync(root+'/obin-cinematic-memory-v1.sqlite3', {readOnly:true});
    try { assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); }
    finally { db.close(); }
  }
}
console.log(action + ' check passed');
`;

test('reviewed rules and isolated observations survive independent Node processes, code replacement, and backup restore', () => {
  const t = realpathSync(mkdtempSync(join(tmpdir(), 'ocme-v2-release-check-')));
  const previous = process.env.OCME_PREVIOUS_RELEASE_ROOT ? resolve(process.env.OCME_PREVIOUS_RELEASE_ROOT) : here;
  const relA = join(t,'release-a'), relB = join(t,'release-b'), volume = join(t,'volume'), restored = join(t,'restored');
  const db = 'obin-cinematic-memory-v1.sqlite3';
  function stage(source,dest) {
    mkdirSync(dest,{mode:0o700});
    cpSync(join(source,'intelligence'),join(dest,'intelligence'),{recursive:true});
  }
  function run(release, root, action, target='') {
    const script = childScript.replace('__MODULE__',pathToFileURL(join(release,'intelligence','ocme.mjs')).href);
    const child = spawnSync(process.execPath,['--input-type=module','-e',script,root,action,target],{encoding:'utf8',timeout:15000});
    assert.equal(child.error,undefined);
    assert.equal(child.status,0,child.stdout+child.stderr);
    assert.match(child.stdout, /check passed/);
  }
  try {
    mkdirSync(volume,{mode:0o700}); mkdirSync(restored,{mode:0o700});
    stage(previous,relA);
    run(relA,volume,'write');
    run(relA,volume,'restart');
    rmSync(relA,{recursive:true});
    stage(here,relB);
    run(relB,volume,'replacement');
    run(relB,volume,'backup',join(restored,db));
    assert.equal(statSync(join(restored,db)).mode & 0o777,0o600);
    run(relB,restored,'restore');
  } finally { rmSync(t,{recursive:true,force:true}); }
});
