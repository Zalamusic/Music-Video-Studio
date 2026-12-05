// Film School research is off the customer request path. Closed, anonymous scope
// descriptors only; discovery is metadata-only, quarantined, and never auto-opened.
import path from 'node:path';
import {lstatSync,realpathSync,openSync,closeSync,constants} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fingerprint,supportedKeys} from './canonical.mjs';
import {filmFacetTerms} from './film-research-facets.mjs';
import {
 createFilmDiscovery,FILM_DISCOVERY_GENRES,FILM_DISCOVERY_TOPICS,FILM_DISCOVERY_SOURCES,
 FILM_DISCOVERY_FORMATS,FILM_DISCOVERY_FOCUS,filmDiscoveryRequestKey,filmDiscoveryLocator,
} from './film-discovery.mjs';

export const FILM_RESEARCH_TRIGGERS=Object.freeze([
 'knowledge-gap','specialist-gap','repeated-quality-failure','generator-capability','revalidation',
]);
const TOPIC_SIGNALS=Object.freeze({
 identity:['performance','identity'], blocking:['performance','blocking'], coverage:['cinematography','coverage'],
 continuity:['spatial-continuity','continuity'], environment:['production-design','environment'],
 rhythm:['editing','rhythm'], lighting:['lighting','lighting'], delivery:['media-qc','delivery'],
 performance:['performance','performance'], composition:['cinematography','composition'],
 cost:['production-design','cost'], motion:['camera-motion','motion'], recovery:['editing','recovery'],
});
const specializedCrossref=new Set(['cinematography','lighting','editing','color','music','media-qc','camera-motion']);
const DEFAULT_PENDING=48,MAX_PENDING=64,MAX_DAYS=60,DEDUPE_DAYS=30,DAY_MS=86400000;
const LEASE_MS=30000,RUN_MS=16000;
const statuses=new Set(['metadata-only','request-unconfirmed','provider-held','invalid-metadata','disabled','missing-credential',
 'aborted','already-attempted','quota-held','scope-not-allowlisted']);
const facetKeys=['subgenre','style','aesthetic'];
const dispatchFields=['genre','discipline','trigger','format','focus','source',...facetKeys];
const contextFields=['genre','visionTags','requirementTags','knowledgeGaps','trigger',...facetKeys];
const validLimit=(raw,otherwise,max)=>{
 const n=Number(raw??otherwise);
 if(!/^[1-9][0-9]{0,2}$/.test(String(raw??otherwise))||n>max)throw Error('Invalid Film School research budget');
 return n;
};
const openEnabled=env=>env.CUTLOOPZ_OACAA_FILM_RESEARCH_QUEUE_ENABLED==='true'&&env.CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED==='true';
const utcDay=now=>new Date(now).toISOString().slice(0,10);

function validateQuery(value) {
 if(!supportedKeys(value,dispatchFields))throw Error('Film research accepts detached cinematic scope only');
 const {genre='general',discipline,trigger='knowledge-gap',format='breakdown',focus='general'}=value;
 const source=value.source??(specializedCrossref.has(discipline)?'crossref':'commons');
 const facets=Object.fromEntries(facetKeys.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
 if(!filmFacetTerms({genre,...facets})||!FILM_DISCOVERY_GENRES.includes(genre)||!FILM_DISCOVERY_TOPICS.includes(discipline)||!FILM_RESEARCH_TRIGGERS.includes(trigger)||
    !FILM_DISCOVERY_SOURCES.includes(source)||!FILM_DISCOVERY_FORMATS.includes(format)||!FILM_DISCOVERY_FOCUS.includes(focus))
  throw Error('Unsupported Film School genre, discipline, trigger, format, focus, or source');
 return {genre,discipline,trigger,format,focus,source,...facets};
}

// Input comes from approved local classifier/catalogue signals, not free-form
// customer words or content from the web. Two highest-priority diverse gaps max.
export function planFilmResearch(value={}){
 if(!supportedKeys(value,contextFields))throw Error('Film research planner needs detached scope signals only');
 const {genre='general',visionTags=[],requirementTags=[],knowledgeGaps=[],trigger='knowledge-gap'}=value;
 const lists=[visionTags,requirementTags,knowledgeGaps];
 const facets=Object.fromEntries(facetKeys.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
 if(!filmFacetTerms({genre,...facets})||!FILM_DISCOVERY_GENRES.includes(genre)||!FILM_RESEARCH_TRIGGERS.includes(trigger)||
    lists.some(list=>!Array.isArray(list)||list.length>8||list.some(x=>typeof x!=='string'||!Object.hasOwn(TOPIC_SIGNALS,x))))
  throw Error('Unsupported Film School context signal');
 // Context cannot create work by itself. Trigger and gap must both be present.
 if(!knowledgeGaps.length)return [];
 const scoreOf=tag=>(requirementTags.includes(tag)?2:0)+(visionTags.includes(tag)?1:0);
 const ranked=[...new Set(knowledgeGaps)].sort((a,b)=>scoreOf(b)-scoreOf(a)||a.localeCompare(b));
 return ranked.slice(0,2).map(tag=>{
  const [discipline,focus]=TOPIC_SIGNALS[tag];
  const format=trigger==='revalidation'||trigger==='generator-capability'?'technical':
   trigger==='specialist-gap'&&visionTags.includes(tag)?'interview':'breakdown';
  return validateQuery({genre,discipline,trigger,format,focus,...facets});
 });
}

function checkPrivateFile(file,required=false){
 try{
  const s=lstatSync(file);
  if(!s.isFile()||s.nlink!==1||(s.mode&0o077)!==0||realpathSync(file)!==file)throw Error('Unsafe Film School research database');
 }catch(e){if(required||e?.code!=='ENOENT')throw e;}
}
function openStore(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||realpathSync(root)!==root)throw Error('Canonical private Film School root required');
 const s=lstatSync(root);
 if(!s.isDirectory()||(s.mode&0o077)!==0)throw Error('Private Film School root required (0700)');
 const file=path.join(root,'oacaa-film-research-queue-v1.sqlite3');
 try{closeSync(openSync(file,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600));}
 catch(e){if(e?.code!=='EEXIST')throw e;}
 checkPrivateFile(file,true);
 for(const suffix of ['-wal','-shm','-journal'])checkPrivateFile(file+suffix);
 const db=new DatabaseSync(file);
 try{
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=500;
  CREATE TABLE IF NOT EXISTS research_jobs (
    id TEXT PRIMARY KEY, qkey TEXT NOT NULL, query TEXT NOT NULL, queued INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','leased','finished','uncertain','expired')),
    deadline INTEGER, claim TEXT, ended INTEGER, summary TEXT
  );
  CREATE INDEX IF NOT EXISTS research_queries ON research_jobs(qkey,queued);
  CREATE INDEX IF NOT EXISTS research_pending ON research_jobs(state,queued);
  CREATE TABLE IF NOT EXISTS research_daily (day TEXT PRIMARY KEY, attempts INTEGER NOT NULL);`);
  return db;
 }catch(e){db.close();throw e;}
}
function tx(db,fn){
 db.exec('BEGIN IMMEDIATE;');
 try{const value=fn();db.exec('COMMIT;');return value;}
 catch(e){try{db.exec('ROLLBACK;');}catch{}throw e;}
}
function maintain(db,now){
 const uncertain=db.prepare(`UPDATE research_jobs SET state='uncertain',ended=?,summary='{"status":"restart-or-timeout","itemCount":0}' 
  WHERE state='leased' AND deadline<=?`).run(now,now).changes;
 db.prepare("UPDATE research_jobs SET state='expired',ended=? WHERE state='pending' AND queued<?").run(now,now-7*DAY_MS);
 db.prepare("DELETE FROM research_jobs WHERE state IN ('expired','finished','uncertain') AND queued<?").run(now-MAX_DAYS*DAY_MS);
 db.prepare('DELETE FROM research_daily WHERE day < ?').run(utcDay(now-MAX_DAYS*DAY_MS));
 return uncertain;
}
function reportSummary(report,source){
 const status=statuses.has(report?.status)?report.status:'invalid-metadata';
 const items=status==='metadata-only'&&Array.isArray(report?.items)?report.items.slice(0,6):[];
 // Durable audit stores official public catalog IDs from the two open metadata
 // APIs only. Titles/descriptions, arbitrary URLs, and YouTube records are not retained.
 const references=source==='youtube'?[]:[...new Set(items.map(x=>x?.id))]
  .map(id=>({id,url:filmDiscoveryLocator(source,id),authorization:'not-established'})).filter(x=>x.url);
 return {status,itemCount:items.length,references};
}
function isUncertain(summary){
 return ['request-unconfirmed','aborted'].includes(summary.status);
}

export function openFilmResearchQueue({root,env=process.env,clock=Date.now}={}){
 const enabled=openEnabled(env);
 const dailyLimit=enabled?validLimit(env.OBIN_FILM_RESEARCH_DAILY_LIMIT,2,10):0;
 const maxPending=enabled?validLimit(env.OBIN_FILM_RESEARCH_MAX_PENDING,DEFAULT_PENDING,MAX_PENDING):0;
 if(typeof clock!=='function')throw Error('Research clock required');
 const now=()=>{const n=clock();if(!Number.isSafeInteger(n)||n<MAX_DAYS*DAY_MS||n>8e15)throw Error('Invalid research clock');return n;};
 const db=enabled?openStore(root):null;
 let closed=false;
 function ready(){
  if(closed)throw Error('Film School research queue closed');
  return enabled;
 }
 function enqueue(value){
  if(!ready())return {status:'disabled'};
  const query=validateQuery(value);
  const {trigger,...basis}=query;
  const qkey=fingerprint(filmDiscoveryRequestKey(basis)),time=now();
  return tx(db,()=>{
   maintain(db,time);
   const previous=db.prepare('SELECT id FROM research_jobs WHERE qkey=? AND queued>=? ORDER BY queued DESC LIMIT 1').get(qkey,time-DEDUPE_DAYS*DAY_MS);
   if(previous)return {status:'duplicate',jobId:previous.id};
   const active=db.prepare("SELECT COUNT(*) AS n FROM research_jobs WHERE state IN ('pending','leased')").get();
   if(active.n>=maxPending)return {status:'capacity-held'};
   const jobId=fingerprint({qkey,time});
   db.prepare("INSERT INTO research_jobs(id,qkey,query,queued,state) VALUES (?,?,?,?,'pending')").run(jobId,qkey,JSON.stringify(query),time);
   return {status:'queued',jobId};
  });
 }
 async function runNext({discoverer,signal}={}){
  if(!ready())return {status:'disabled'};
  if(signal?.aborted)return {status:'busy'};
  const time=now(),day=utcDay(time);
  const next=tx(db,()=>{
   const recovered=maintain(db,time);
   if(db.prepare("SELECT id FROM research_jobs WHERE state='leased' LIMIT 1").get())return {status:'busy',recovered};
   const next=db.prepare("SELECT id,query FROM research_jobs WHERE state='pending' ORDER BY queued,id LIMIT 1").get();
   if(!next)return {status:'idle',recovered};
   const attempts=db.prepare('SELECT attempts FROM research_daily WHERE day=?').get(day)?.attempts??0;
   if(attempts>=dailyLimit)return {status:'budget-held',recovered};
   const claim=fingerprint({jobId:next.id,time});
   db.prepare("UPDATE research_jobs SET state='leased',deadline=?,claim=? WHERE id=?").run(time+LEASE_MS,claim,next.id);
   db.prepare('INSERT INTO research_daily VALUES(?,1) ON CONFLICT(day) DO UPDATE SET attempts=attempts+1').run(day);
   return {status:'dispatch',jobId:next.id,query:JSON.parse(next.query),claim,recovered};
  });
  if(next.status!=='dispatch')return next;
  const adapter=discoverer??createFilmDiscovery({env});
  const timeout=new AbortController();
  const go=signal?AbortSignal.any([timeout.signal,signal]):timeout.signal;
  let timer,abort;
  let report;
  try{
   const {trigger,...scope}=next.query;
   report=await Promise.race([
    Promise.resolve().then(()=>adapter.discover({...scope,signal:go})),
    new Promise(resolve=>{
     abort=()=>resolve({status:'request-unconfirmed'});
     go.addEventListener('abort',abort,{once:true});
     if(go.aborted)abort();
     timer=setTimeout(()=>timeout.abort(),RUN_MS);
    }),
   ]);
  }catch{report={status:'request-unconfirmed'};}
  finally{clearTimeout(timer);if(abort)go.removeEventListener('abort',abort);timeout.abort();}
  const summary=reportSummary(report,next.query.source),state=isUncertain(summary)?'uncertain':'finished';
  if(closed)return {status:'uncertain',jobId:next.jobId,recovered:next.recovered};
  const updated=db.prepare("UPDATE research_jobs SET state=?,ended=?,summary=? WHERE id=? AND claim=? AND state='leased'")
   .run(state,now(),JSON.stringify(summary),next.jobId,next.claim).changes;
  return updated===1?{status:state,jobId:next.jobId,recovered:next.recovered,report:summary,
   items:summary.status==='metadata-only'&&Array.isArray(report?.items)?report.items.slice(0,6):[]}:
   {status:'uncertain',jobId:next.jobId,recovered:next.recovered};
 }
 function status(){
  if(!ready())return {enabled:false,counts:{},dailyUsed:0,dailyLimit,items:[]};
  const time=now();
  return tx(db,()=>{
   maintain(db,time);
   const counts=Object.fromEntries(db.prepare('SELECT state,COUNT(*) AS n FROM research_jobs GROUP BY state').all().map(x=>[x.state,x.n]));
   const dailyUsed=db.prepare('SELECT attempts FROM research_daily WHERE day=?').get(utcDay(time))?.attempts??0;
   const items=db.prepare('SELECT id,query,queued,state,ended,summary FROM research_jobs ORDER BY queued DESC,id LIMIT 20')
    .all().map(({query,summary,...row})=>({...row,query:JSON.parse(query),summary:summary?JSON.parse(summary):null}));
   return {enabled:true,counts,dailyUsed,dailyLimit,items};
  });
 }
 return Object.freeze({enqueue,runNext,status,close(){if(!closed){closed=true;db?.close();}}});
}
