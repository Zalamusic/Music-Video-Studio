import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {isAbsolute,join,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';

const filename='obin-cinematic-memory-v1.sqlite3';
const schema={
 technique_v1:'id status endpoint revision format task genre source evidence_count',
 production_event_v1:'tenant event observed_at endpoint revision format task genre outcome issue_codes recipe_ids',
 research_candidate_v1:'digest host discipline recipes imported_at',
 scoped_evidence_v1:'id technique endpoint revision format task genre status evidence_fingerprints approved_at',
};
const blocked=code=>Object.assign(new Error(code),{healthCode:code});
function dir(p) {
 if(typeof p!=='string'||!isAbsolute(p)||realpathSync(p)!==p||!lstatSync(p).isDirectory()) throw blocked('noncanonical-root');
 return lstatSync(p);
}
function safeFile(p,optional=false) {
 let s;
 try{s=lstatSync(p);}catch(e){
  if(e.code==='ENOENT'&&optional)return;
  if(e.code==='ENOENT')throw blocked('ledger-not-found');
  throw e;
 }
 if(!s.isFile()||s.nlink!==1||(s.mode&0o077))throw blocked('unsafe-file-or-sidecar');
 return s;
}
function inspect(root,{expectedMount,snapshot=false}={}) {
 const d=dir(root);
 if(d.mode&0o077)throw blocked('root-not-private');
 if(expectedMount!==undefined){
  const m=dir(expectedMount),r=relative(expectedMount,root);
  if(r==='..'||r.startsWith('../')||isAbsolute(r)||m.dev!==d.dev)throw blocked('configured-volume-mismatch');
 }
 const p=join(root,filename),start=safeFile(p);
 for(const s of ['-wal','-shm','-journal']){
  if(safeFile(p+s,true)&&snapshot)throw blocked('snapshot-has-sidecars');
 }
 // Baselines are sealed offline backup artifacts only; never treat a live DB as immutable.
 const db=new DatabaseSync(snapshot?new URL(pathToFileURL(p).href+'?immutable=1'):p,{readOnly:true});
 try{
  const current=safeFile(p);
  if(current.ino!==start.ino||current.dev!==start.dev)throw blocked('ledger-replaced');
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=500; BEGIN');
  const userVersion=db.prepare('PRAGMA user_version').get().user_version;
  // The deployed adapter has no explicit migration counter. Reject unknown versions.
  if(userVersion!==0)throw blocked('unsupported-migration-version');
  const journal=db.prepare('PRAGMA journal_mode').get().journal_mode;
  if(!snapshot&&journal!=='wal')throw blocked('unexpected-journal-mode');
  for(const [name,cols] of Object.entries(schema)){
   const type=db.prepare('SELECT type FROM sqlite_schema WHERE name=?').get(name)?.type;
   const columns=db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid').all(name).map(x=>x.name).join(' ');
   if(type!=='table'||cols!==columns)throw blocked('unsupported-ledger-schema');
  }
  if(db.prepare('PRAGMA quick_check(1)').get()?.quick_check!=='ok')throw blocked('integrity-check-failed');
  const digest=createHash('sha256');
  let rules=0,evidence=0;
  // No customer-event row is selected or serialized. This digest never leaves the process.
  for(const x of db.prepare("SELECT * FROM technique_v1 WHERE source='operator-reviewed' ORDER BY id,endpoint,revision,format,task,genre").iterate()){
   rules++;digest.update(JSON.stringify(['rule',x])+'\n');
  }
  for(const x of db.prepare('SELECT * FROM scoped_evidence_v1 ORDER BY id').iterate()){
   evidence++;digest.update(JSON.stringify(['evidence',x])+'\n');
  }
  return {journal,userVersion,hasEvidence:rules>0&&evidence>0,digest:digest.digest('hex'),stat:current};
 }finally{db.close();}
}

// Operator/staging CLI, not an HTTP endpoint. Opening a live WAL read-only can use
// shared SQLite sidecars; there are no application data writes, repair or migration.
export function checkOcmeMemoryHealth({root,expectedMount,baselineSnapshotRoot}={}) {
 try{
  const a=inspect(root,{expectedMount});
  let reviewPreservation='not-compared';
  if(baselineSnapshotRoot!==undefined){
   if(baselineSnapshotRoot===root)throw blocked('baseline-must-be-separate');
   const b=inspect(baselineSnapshotRoot,{snapshot:true});
   if(a.stat.dev===b.stat.dev&&a.stat.ino===b.stat.ino)throw blocked('baseline-must-be-separate');
   if(a.digest!==b.digest)throw blocked('reviewed-knowledge-mismatch');
   reviewPreservation=a.hasEvidence?'matched-reviewed-records':'no-reviewed-evidence';
  }
  return {health:'ok',schema:'ocme-ledger-v1',userVersion:a.userVersion,journalMode:a.journal,integrity:'ok',
   reviewPreservation,configuredVolume:expectedMount===undefined?'not-checked':'path-matched',providerPersistence:'unverified'};
 }catch(e){return {health:'blocked',reason:e.healthCode??'ledger-unreadable',providerPersistence:'unverified'};}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [,,root,baselineSnapshotRoot]=process.argv;
 const report=checkOcmeMemoryHealth({root,baselineSnapshotRoot,expectedMount:process.env.OCME_EXPECTED_MOUNT});
 console.log(JSON.stringify(report));
 if(report.health!=='ok')process.exitCode=1;
}
