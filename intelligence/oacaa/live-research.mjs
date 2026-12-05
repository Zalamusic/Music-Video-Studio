// Private operator/scheduler research only. Fixed first-party documents, no
// customer/project fields, dynamic source discovery, media, subscriptions or paid API.
import {createHash} from 'node:crypto';
import {constants,closeSync,lstatSync,openSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {lookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {BlockList,isIPv4} from 'node:net';
import {Readable} from 'node:stream';

const PROTOCOL='oacaa-public-study-v1', RULES='first-party-doc-markers-v1';
const BYTES=768*1024, TIMEOUT=5000, MAX_PER_RUN=2, MAX_DAILY=16;
const uri=(host,route)=>'https://'+host+route;
const source=(id,url,anchor,techniqueId,supports,opposes,reviewTask)=>Object.freeze({
 id,url,anchor,techniqueId,supports,opposes,reviewTask
});
const otio=source('otio-v017-timeline',uri('opentimelineio.readthedocs.io','/en/v0.17.0/tutorials/otio-timeline-structure.html'),
 '#transition','visual-bookend-frames',/overall length of the timeline will not be affected/i,
 /overall length of the timeline will be affected when transitions are ignored/i,
 'Review adjacent picture transition handles separately. Check that the original score duration stays locked.');
const kden=source('kdenlive-editing',uri('docs.kdenlive.org','/en/cutting_and_assembling/editing.html'),
 '#resizing-a-clip','visual-bookend-frames',/frame-level accuracy with this method/i,null,
 'Review starting and closing picture frames at frame resolution before choosing a transition.');
const ocio=source('opencolorio-configuration',uri('opencolorio.readthedocs.io','/en/latest/guides/authoring/authoring.html'),
 '#displays-views','visual-world-anchor',/display and viewing rules|displays\s*(?:&|and)\s*views|which color spaces should be used for common tasks/i,null,
 'In a controlled test, compare reference and shot through one explicitly recorded display transform. Do not change approved lighting.');
const librosa=source('librosa-011-varying-tempo',uri('librosa.org','/doc/0.11.0/auto_examples/plot_dynamic_beat.html'),
 '','visual-rhythm-performance',/extends this algorithm to support different tempo estimates at each time point in the signal/i,
 /cannot support different tempo estimates at each time point in the signal/i,
 'Compare candidate beat boundaries under tempo changes against audio and manual edit cues; never treat estimates as vocals or downbeats.');
const ffprobe=source('ffprobe-format-streams',uri('www.ffmpeg.org','/ffprobe.html'),
 '#Main-options','visual-bookend-frames',/^(?=[\s\S]*?show_format)(?=[\s\S]*?show_streams)/i,null,
 'Review container length and distinct stream timing before declaring picture or audio aligned.');
const adobe=source('adobe-continuity-editing',uri('www.adobe.com','/creativecloud/video/hub/ideas/what-is-continuity-editing-in-film.html'),
 '','visual-portal-handoff',/match on action cut/i,null,
 'Inspect action phase, eyeline and screen direction across the approved cut instead of resetting the move.');
const registry=new Map([['editing',[otio,kden]],['color',[ocio]],['music',[librosa]],['media-qc',[ffprobe]],['cinematography',[adobe,kden]]]);
export const liveResearchTopics=Object.freeze([...registry.keys()]);
const DISCOVERY_HOST='api.crossref.org', DISCOVERY_PATH='/journals/1545-0279/works', DISCOVERY_ROWS=8, MAX_DISCOVERY=5;
const DISCOVERY_ISSN='1545-0279', DISCOVERY_JOURNAL='SMPTE Motion Imaging Journal';
const phraseCatalog=Object.freeze({
 editing:Object.freeze(['motion picture editing','post production','video editing']),
 color:Object.freeze(['color management','color grading','color reproduction']),
 music:Object.freeze(['audio synchronization','music synchronization','soundtrack']),
 'media-qc':Object.freeze(['quality control','frame rate','video timing']),
 cinematography:Object.freeze(['cinematography','camera lenses','camera movement']),
});
export const liveResearchDiscoveryTerms=phraseCatalog;
function discoverySource(topic,term){
 const params=new URLSearchParams({'query.title':term,filter:'type:journal-article',select:'DOI,title,container-title,ISSN,type,issued',rows:String(DISCOVERY_ROWS)});
 return {id:'crossref-smpte-public-metadata',url:uri(DISCOVERY_HOST,DISCOVERY_PATH)+'?'+params.toString(),topic,term,kind:'publisher-metadata-discovery'};
}
const disallowedIPv4=new BlockList();
for(const [address,cidr] of [
 ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],
 ['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3],
])disallowedIPv4.addSubnet(address,cidr,'ipv4');
export const isPublicResearchIPv4=address=>typeof address==='string'&&isIPv4(address)&&!disallowedIPv4.check(address,'ipv4');
async function pinnedPublicDiscovery(url,options){
 const endpoint=new URL(url);
 if(endpoint.protocol!=='https:'||endpoint.hostname!==DISCOVERY_HOST||endpoint.pathname!==DISCOVERY_PATH||endpoint.port||endpoint.username||endpoint.password||endpoint.hash)
  throw Error('Public discovery endpoint refused');
 // Exact host only and one DNS resolution. The resulting public IPv4 address
 // is pinned to this HTTPS request; TLS still validates the original host.
 const addresses=await lookup(DISCOVERY_HOST,{all:true,family:4});
 options.signal.throwIfAborted();
 if(!addresses.length||addresses.length>16||addresses.some(r=>r.family!==4||!isPublicResearchIPv4(r.address)))throw Error('Nonpublic discovery DNS result');
 const {address}=addresses[0];
 return new Promise((resolve,reject)=>{
  const req=httpsRequest(endpoint,{method:'GET',agent:false,family:4,autoSelectFamily:false,servername:DISCOVERY_HOST,
   rejectUnauthorized:true,headers:options.headers,signal:options.signal,
   lookup(host,opts,cb){
    if(host!==DISCOVERY_HOST)return cb(Error('Discovery host changed'));
    if(opts?.all)return cb(null,[{address,family:4}]);
    cb(null,address,4);
   }},res=>{
    const h=new Headers();
    for(const [k,v] of Object.entries(res.headers)){if(typeof v==='string')h.set(k,v);}
    resolve({status:res.statusCode,url,headers:h,body:Readable.toWeb(res)});
   });
  req.once('error',reject);
  req.end();
 });
}
export const liveResearchSourceCatalog=Object.freeze([...new Set([...registry.values()].flat())].map(s=>Object.freeze({
 id:s.id,url:s.url,section:s.anchor||null,techniqueId:s.techniqueId,rights:'public-study-only'
})));
const digest=x=>createHash('sha256').update(x).digest('hex');
const day=x=>new Date(x).toISOString().slice(0,10);
const stamp=x=>new Date(x).toISOString();
const keyRx=/^[A-Za-z0-9][A-Za-z0-9_-]{3,79}$/;
const isKey=x=>typeof x==='string'&&keyRx.test(x);
const own=(o,k)=>Object.hasOwn(o,k);
const plain=x=>typeof x==='object'&&x!==null&&Object.getPrototypeOf(x)===Object.prototype;
const goodClock=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
const asDaily=x=>typeof x==='string'&&/^(?:[1-9]|1[0-6])$/.test(x)?Number(x):null;
const recordId=/^[a-f0-9]{64}$/;
const parseInput=(value)=>{
 const discovery=value?.mode==='discovery';
 if(!plain(value)||!Object.keys(value).every(k=>['topic','limit','runKey','mode','term'].includes(k))||!registry.has(value.topic)||
    !isKey(value.runKey)||(own(value,'mode')&&!['catalog','discovery'].includes(value.mode))||
    (own(value,'limit')&&(!Number.isSafeInteger(value.limit)||value.limit<1||value.limit>(discovery?MAX_DISCOVERY:MAX_PER_RUN)))||
    (own(value,'term')&&(!discovery||!phraseCatalog[value.topic].includes(value.term))))
  throw Error('Use only a supported public research topic, private run key, bounded limit, and allowlisted discovery term');
 return value;
};

function privateFile(p,required){
 try{
  const st=lstatSync(p);
  if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0)throw Error('Unsafe private research file');
 }catch(e){if(required||e?.code!=='ENOENT')throw e;}
}
function open(root,existing=false){
 if(typeof root!=='string'||!path.isAbsolute(root)||realpathSync(root)!==root)throw Error('Canonical private research directory required');
 const info=lstatSync(root);
 if(!info.isDirectory()||(info.mode&0o077)!==0)throw Error('Private research directory required (0700)');
 const p=path.join(root,'oacaa-public-study-quarantine-v1.sqlite3');
 if(!existing){
  try{closeSync(openSync(p,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600));}
  catch(e){if(e?.code!=='EEXIST')throw e;}
 }
 privateFile(p,true);
 for(const suffix of ['-wal','-shm','-journal'])privateFile(p+suffix,false);
 const db=new DatabaseSync(p,existing?{readOnly:true}:{});
 try{
  db.exec('PRAGMA busy_timeout=500;');
  if(!existing)db.exec(`
   PRAGMA journal_mode=WAL;
   CREATE TABLE IF NOT EXISTS public_study_attempts_v1 (
    id TEXT PRIMARY KEY, day TEXT NOT NULL, topic TEXT NOT NULL, units INTEGER NOT NULL,
    reserved_at INTEGER NOT NULL, completed_at INTEGER, report TEXT
   );
   CREATE INDEX IF NOT EXISTS public_study_day_v1 ON public_study_attempts_v1(day);`);
  return db;
 }catch(e){db.close();throw e;}
}
const access=(root,fn,existing)=>{
 const db=open(root,existing);try{return fn(db);}finally{db.close();}
};
function hooks(root,clock){
 return {
  reserve:({runDigest,utcDay,topic,plannedRequests,dailyRequests})=>access(root,db=>{
   db.exec('BEGIN IMMEDIATE');
   try{
    // Preserve a reserved row after a crash or dropped response. No automatic retries.
    // Tombstones and candidate history are bounded to 90 days.
    const now=clock();
    db.prepare('DELETE FROM public_study_attempts_v1 WHERE reserved_at < ?').run(now-90*86400000);
    const used=db.prepare('SELECT COALESCE(SUM(units),0) AS used FROM public_study_attempts_v1 WHERE day=?').get(utcDay).used;
    const accepted=used+plannedRequests<=dailyRequests&&
     db.prepare('INSERT OR IGNORE INTO public_study_attempts_v1(id,day,topic,units,reserved_at) VALUES (?,?,?,?,?)')
      .run(runDigest,utcDay,topic,plannedRequests,now).changes===1;
    db.exec('COMMIT');return accepted;
   }catch(e){try{db.exec('ROLLBACK');}catch{}throw e;}
  }),
  quarantine:({runDigest,report})=>access(root,db=>{
   const body=JSON.stringify(report);
   if(Buffer.byteLength(body)>16000)throw Error('Research report is outside the quarantine size limit');
   return db.prepare('UPDATE public_study_attempts_v1 SET completed_at=?,report=? WHERE id=? AND completed_at IS NULL')
    .run(clock(),body,runDigest).changes===1;
  }),
 };
}
export function readLiveResearchQuarantine({root,limit=10}={}){
 if(!Number.isSafeInteger(limit)||limit<1||limit>64)throw Error('Invalid research review limit');
 try{
  return access(root,db=>db.prepare('SELECT report FROM public_study_attempts_v1 WHERE completed_at IS NOT NULL ORDER BY completed_at DESC,id LIMIT ?')
   .all(limit).map(x=>JSON.parse(x.report)),true);
 }catch(e){if(e?.code==='ENOENT')return [];throw e;}
}
const fixedHeaders=Object.freeze({accept:'text/html', 'user-agent':'CutLoopzPublicCinematicResearch/1.0'});
const faults=Object.freeze({status:'public-document-unavailable',shape:'unsupported-public-document',size:'public-document-too-large',
 redirect:'redirect-not-authorized',timeout:'public-document-timeout',failed:'request-failed-or-unconfirmed'});
class Unavailable extends Error{constructor(code){super(code);this.code=code;}}

async function boundedDocument(fetchImpl,publisher){
 const abort=new AbortController();
 let timer;
 const request=async()=>{
  const json=publisher.kind==='publisher-metadata-discovery';
  const response=await fetchImpl(publisher.url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',
   referrerPolicy:'no-referrer',headers:json?{'accept':'application/json','user-agent':fixedHeaders['user-agent'],'accept-encoding':'identity'}:fixedHeaders,
   signal:abort.signal});
  if(response?.redirected||(response?.url&&response.url!==publisher.url)||
     (Number.isSafeInteger(response?.status)&&response.status>=300&&response.status<400))throw new Unavailable(faults.redirect);
  if(response?.status!==200)throw new Unavailable(faults.status);
  const type=response.headers?.get('content-type')??'', size=response.headers?.get('content-length');
  const allowedType=json?/^application\/(?:json|vnd.crossref-api-message\+json)(?:\s*;|$)/i:/^text\/html(?:\s*;|$)/i;
  if(!allowedType.test(type)||!response.body?.getReader)throw new Unavailable(faults.shape);
  if(size&&(!/^\d{1,10}$/.test(size)||Number(size)>BYTES))throw new Unavailable(faults.size);
  const reader=response.body.getReader(), chunks=[];
  try{
   let n=0;
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(!(value instanceof Uint8Array))throw new Unavailable(faults.shape);
    if((n+=value.byteLength)>BYTES)throw new Unavailable(faults.size);
    chunks.push(value);
   }
   return Buffer.concat(chunks,n);
  }finally{/* cancel on failure without blocking the deadline on a third-party stream */
   try{void reader.cancel().catch(()=>{});}catch{}
  }
 };
 try{
  return await Promise.race([request(),new Promise((_,reject)=>{timer=setTimeout(()=>{
   abort.abort();reject(new Unavailable(faults.timeout));},TIMEOUT);})]);
 }finally{clearTimeout(timer);abort.abort();}
}
function observations(publisher,bytes,now){
 const raw=bytes.toString('utf8');
 // Skip active/comment blocks. No browser, XML parser, link extract, or source prose retained.
 const contents=raw.replace(/<!--[\s\S]*?(?:-->|$)/g,' ').replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,' ')
  .replace(/<[^<>]{0,4096}>/g,' ').replace(/&(?:amp|#38);/gi,'&').replace(/&(?:nbsp|#160);/gi,' ').replace(/\s+/g,' ').trim();
 const supports=publisher.supports.test(contents), opposes=publisher.opposes?.test(contents)===true;
 const outcome=supports&&opposes?'marker-conflict':opposes?'opposing-marker-only':supports?'reference-marker-found':'criteria-not-observed';
 const provenance={sourceId:publisher.id,source:publisher.url,section:publisher.anchor||null,checkedAtUTC:stamp(now),
  publicDocumentSHA256:digest(bytes),classification:'research',rights:'public-study-only',ruleVersion:RULES};
 return {
  evidence:{...provenance,outcome},
  candidate:outcome==='reference-marker-found'?{...provenance,techniqueId:publisher.techniqueId,
   reviewTask:publisher.reviewTask,ownerReviewRequired:true,reusable:false}:null,
  contradiction:outcome==='marker-conflict'?{...provenance,techniqueId:publisher.techniqueId,kind:'opposed-markers-same-document',
   ownerReviewRequired:true,semanticConclusion:false}:null,
 };
}
const titleText=t=>typeof t==='string'&&t.length>4&&t.length<=220&&
 !/[<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(t)&&
 !/(?:https?|data|file):|www\.|ignore.{0,40}(?:instructions|policy|rules)|system prompt|api.?key|private key|execute.{0,30}(?:shell|command)/i.test(t)
 ?t.trim().replace(/\s+/g,' '):null;
const DOI=/^10\.\d{4,9}\/[a-zA-Z0-9._-]{2,120}$/;
function parseDiscovery(publisher,bytes,now,limit){
 let data;try{data=JSON.parse(bytes.toString('utf8'));}catch{throw new Unavailable(faults.shape);}
 if(data?.status!=='ok'||data?.['message-type']!=='work-list'||!Array.isArray(data?.message?.items)||data.message.items.length>DISCOVERY_ROWS)
  throw new Unavailable(faults.shape);
 const docSha=digest(bytes), rows=new Map();
 const words=publisher.term.toLowerCase().split(' ');
 const normalize=t=>t.toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/);
 for(const row of data.message.items){
  const title=Array.isArray(row?.title)&&row.title.length===1?titleText(row.title[0]):null;
  const year=row?.issued?.['date-parts']?.[0]?.[0];
  if(!title||!words.every(w=>normalize(title).includes(w))||
     !Array.isArray(row['container-title'])||!row['container-title'].some(s=>typeof s==='string'&&s.trim().toLowerCase()===DISCOVERY_JOURNAL.toLowerCase())||
     !Array.isArray(row.ISSN)||!row.ISSN.includes(DISCOVERY_ISSN)||row.type!=='journal-article'||
     typeof row.DOI!=='string'||!DOI.test(row.DOI)||row.DOI.endsWith('.')||
     !Number.isInteger(year)||year<1890||year>new Date(now).getUTCFullYear()+1)continue;
  const doi=row.DOI.toLowerCase();
  if(!rows.has(doi))rows.set(doi,{title,doi,year});
 }
 return {evidence:{sourceId:publisher.id,source:publisher.url,checkedAtUTC:stamp(now),publicDocumentSHA256:docSha,
   classification:'discovery-only',rights:'bibliographic-metadata-only',outcome:rows.size?'public-title-metadata-matched':'no-in-scope-title-matched'},
  discoveries:[...rows.values()].slice(0,limit).map(r=>({...r,publisher:DISCOVERY_JOURNAL,issn:DISCOVERY_ISSN,
   classification:'discovery-only',rights:'bibliographic-metadata-only',ownerReviewRequired:true,articleRead:false,
   link:'https://doi.org/'+r.doi,metadataSHA256:docSha}))};
}
const start=(topic,status)=>({version:1,type:PROTOCOL,topic,status,paidAPICalls:0,generationAllowed:false,promoted:false,
  requests:0,reservedRequests:0,observations:[],candidates:[],contradictions:[]});
/**
 * Expose only to the private task/operator. The host must restrict network
 * egress/DNS to the compiled HTTPS publishers. Never log requests with private
 * user fields or give this function a general browser/API connector.
 * Alternative hooks are privileged local storage operators, not LLM callbacks.
 */
export function createLiveResearch({env=process.env,root,fetchImpl,clock=Date.now,reserve,quarantine}={}){
 const stored=root?hooks(root,clock):null;
 const configured=(reserve===undefined&&quarantine===undefined)?stored:
  typeof reserve==='function'&&typeof quarantine==='function'?{reserve,quarantine}:null;
 return async function research(input){
  const {topic,mode='catalog',limit=mode==='discovery'?MAX_DISCOVERY:MAX_PER_RUN,runKey,term=phraseCatalog[topic][0]}=parseInput(input);
  const discover=mode==='discovery';
  const reportFor=status=>({...start(topic,status),...(discover?{mode,discoveries:[]}:{})});
  if(env.CUTLOOPZ_OACAA_RESEARCH_ENABLED!=='true')return reportFor('disabled');
  if(discover&&env.CUTLOOPZ_OACAA_RESEARCH_DISCOVERY_ENABLED!=='true')return reportFor('discovery-disabled');
  const maximum=asDaily(env.CUTLOOPZ_OACAA_RESEARCH_DAILY_REQUESTS);
  const now=clock();
  const transport=fetchImpl??(discover?pinnedPublicDiscovery:fetch);
  if(!maximum||!configured||!goodClock(now)||typeof transport!=='function')return reportFor('research-controls-required');
  const sources=discover?[discoverySource(topic,term)]:registry.get(topic).slice(0,Math.min(limit,maximum));
  const runDigest=digest(JSON.stringify(discover?[PROTOCOL,mode,topic,runKey]:[PROTOCOL,topic,runKey]));
  const ask={topic,runDigest,utcDay:day(now),plannedRequests:sources.length,dailyRequests:maximum};
  try{
   if(await configured.reserve(ask)!==true)return reportFor('quota-or-replay-blocked');
  }catch{return reportFor('research-reservation-unavailable');}
  const report=reportFor(discover?'discovery-review-required':'owner-review-required');
  report.reservedRequests=sources.length;
  for(const publisher of sources){
   report.requests+=1;
   try{
    const bytes=await boundedDocument(transport,publisher);
    if(discover){
     const found=parseDiscovery(publisher,bytes,now,limit);
     report.observations.push(found.evidence);report.discoveries.push(...found.discoveries);
     continue;
    }
    const observed=observations(publisher,bytes,now);
    report.observations.push(observed.evidence);
    if(observed.candidate)report.candidates.push(observed.candidate);
    if(observed.contradiction)report.contradictions.push(observed.contradiction);
   }catch(e){report.observations.push({sourceId:publisher.id,source:publisher.url,checkedAtUTC:stamp(now),
    outcome:e instanceof Unavailable?e.code:faults.failed});}
  }
  if(discover){
   if(!report.discoveries.length)report.status=report.observations.some(x=>x.classification==='discovery-only')?
    'discovery-no-in-scope-title':'discovery-transport-unconfirmed';
  }else if(report.contradictions.length)report.status='research-conflict-held';
  else if(!report.candidates.length)report.status='research-no-reviewed-signal';
  try{if(!recordId.test(runDigest)||await configured.quarantine({runDigest,report:structuredClone(report)})!==true)throw Error('Quarantine receipt missing');}
  catch{return {...reportFor('research-quarantine-unavailable'),requests:report.requests,reservedRequests:report.reservedRequests};}
  return report;
 };
}
