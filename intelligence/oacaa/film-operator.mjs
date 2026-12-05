// Operator-only extension to the existing OBIN OACAA CLI. Neither customer JSON
// nor model advice can enter this command authority or grant source-media rights.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,realpathSync,openSync,closeSync} from 'node:fs';
import path from 'node:path';
import {readPrivateMusicJson} from '../../customer-advanced-music-direction.mjs';
import {stageId,supportedKeys} from './canonical.mjs';
import {openLiveBudget} from './live-budget.mjs';
import {createLiveCoordinator} from './live-coordinator.mjs';
import {createFilmMemory} from './film-memory.mjs';
import {createFilmCommonsReference} from './film-commons-reference.mjs';
import {createFilmDiscovery} from './film-discovery.mjs';
import {openFilmResearchQueue} from './film-research-queue.mjs';
import {createFilmSchool} from './film-school.mjs';

const operatorCommands=['film-study','film-discover','film-ingest','film-prepare-observation','film-approve-observation',
 'film-observe','film-record-evidence','film-review','film-memory','film-qualification','film-rollback','film-record-discovery',
 'film-queue-enqueue','film-queue-status','film-queue-run','film-commons-inspect','film-commons-fetch'];
export const isFilmCommand=command=>operatorCommands.includes(command);
function reservePublicSearch(root,env){
 const limit=Number(env.OBIN_FILM_SEARCH_DAILY_LIMIT??2);
 if(!Number.isSafeInteger(limit)||limit<1||limit>10)throw Error('Authorized daily metadata-search cap must be 1–10');
 if(!path.isAbsolute(root)||realpathSync(root)!==root||(lstatSync(root).mode&0o077)!==0)throw Error('Private Film School storage required');
 const p=path.join(root,'oacaa-film-discovery-quota.sqlite');
 try{closeSync(openSync(p,'wx',0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const s=lstatSync(p);if(!s.isFile()||s.nlink!==1||(s.mode&0o077)!==0||realpathSync(p)!==p)throw Error('Unsafe metadata quota store');
 const db=new DatabaseSync(p);
 try{
  db.exec('PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA busy_timeout=2000;CREATE TABLE IF NOT EXISTS public_search_quota (day TEXT PRIMARY KEY, used INTEGER);BEGIN IMMEDIATE;');
  const day=new Date().toISOString().slice(0,10);
  const count=db.prepare('SELECT used FROM public_search_quota WHERE day=?').get(day)?.used??0;
  if(count>=limit){db.exec('ROLLBACK;');return false;}
  db.prepare('INSERT INTO public_search_quota VALUES(?,1) ON CONFLICT(day) DO UPDATE SET used=used+1').run(day);
  db.prepare('DELETE FROM public_search_quota WHERE day <?').run(new Date(Date.now()-32*86400000).toISOString().slice(0,10));
  db.exec('COMMIT;');return true;
 }finally{db.close();}
}
export async function runFilmCommand(command,file,{env=process.env}={}){
 if(!isFilmCommand(command)||(!file&&!['film-queue-status','film-queue-run'].includes(command)))throw Error('Film School command and private manifest required');
 const root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 const actor=env.OBIN_OACAA_OPERATOR;
 if(!stageId(actor))throw Error('An authorized private OBIN operator is required');
 const raw=file?await readPrivateMusicJson(root,file):{};
 if(command==='film-commons-inspect'||command==='film-commons-fetch'){
  const vault=createFilmCommonsReference({root,env});
  return command==='film-commons-inspect'?vault.inspect(raw):vault.fetchApproved(raw);
 }
 if(command.startsWith('film-queue-')){
  const queue=openFilmResearchQueue({root,env});
  try{
   if(command==='film-queue-enqueue')return queue.enqueue(raw);
   if(file)throw Error('Queue status and run do not accept customer input');
   if(command==='film-queue-status')return queue.status();
   return await queue.runNext();
  }finally{queue.close();}
 }
 const auth=Symbol('film-study-operator');
 const mode=env.OBIN_OACAA_FILM_MEMORY_MODE??'shadow';
 let ledger;
 try{
  const memory=createFilmMemory({root,mode,authorizeReview:cap=>cap===auth?actor:null});
  const useReasoner=['film-prepare-observation','film-approve-observation','film-observe'].includes(command);
  if(useReasoner)ledger=openLiveBudget(root);
  const reasoner=useReasoner?createLiveCoordinator({env,ledger}):null;
  const film=createFilmSchool({root,memory,reasoner,reasoningLedger:ledger,discoverer:createFilmDiscovery({env,maxRequests:1})});
  if(command==='film-discover'){
   if(!supportedKeys(raw,['discipline','genre','source','creativeCommonsOnly','format','focus','subgenre','style','aesthetic']))throw Error('Discovery needs a controlled public genre and discipline');
   if(env.CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED!=='true'||((raw.source??'youtube')==='youtube'&&!env.YOUTUBE_DATA_API_KEY))return film.discover(raw);
   if(!reservePublicSearch(root,env))return {status:'private-daily-quota-held',items:[],mediaAccessAuthorized:false};
   return film.discover(raw);
  }
  if(command==='film-study')return film.study(raw);
  if(command==='film-ingest')return film.ingest(raw,auth);
  if(command==='film-record-evidence')return memory.ingest(raw,auth);
  if(command==='film-review')return memory.review(raw,auth);
  if(command==='film-record-discovery')return memory.recordDiscovery(raw,auth);
  if(command==='film-rollback')return memory.rollback(raw,auth);
  if(command==='film-qualification')return memory.qualification(raw);
  if(command==='film-memory'){
   if(!supportedKeys(raw,['genre','techniqueIds']))throw Error('Film memory output scope is invalid');
   return memory.retrieve({...raw,eligibleProject:false});
  }
  if(!supportedKeys(raw,['study','shotIds','scope','authorization','approvalId','approvedDigest']))throw Error('Film observation approval manifest is invalid');
  if(command==='film-prepare-observation')return film.prepareObservation(raw.study,raw.shotIds);
  if(command==='film-observe')return film.observeApproved({input:raw.study,shotIds:raw.shotIds,scope:raw.scope,approvalId:raw.approvalId,approvedDigest:raw.approvedDigest});
  const stage=await film.prepareObservation(raw.study,raw.shotIds);
  if(!reasoner.config.enabled||stage.approvedDigest!==raw.approvedDigest||
   !supportedKeys(raw.authorization,['id','limitMicros','maxCalls','providers','allowText','imageIds','expiresAt'])||
   !Array.isArray(raw.authorization.imageIds)||stage.imageIds.length!==raw.authorization.imageIds.length||
   !stage.imageIds.every(id=>raw.authorization.imageIds.includes(id)))throw Error('Review and approve the exact film data disclosure before observation');
  return ledger.approve(raw.scope,{...raw.authorization,digest:stage.approvedDigest,configDigest:reasoner.config.configDigest,operator:actor});
 }finally{ledger?.close();}
}
