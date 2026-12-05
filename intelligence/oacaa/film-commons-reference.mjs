// Operator-only import of exact, specifically reviewed Wikimedia Commons
// originals under file-level reuse terms. No browser player, remote user URL,
// thumbnail scrape, signed access bypass, automatic licensing or disclosure.
import {constants} from 'node:fs';
import {lstat,realpath,mkdir,open,link,unlink} from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';
import {FILM_DISCOVERY_GENRES,filmDiscoveryLocator} from './film-discovery.mjs';

const API='https://commons.wikimedia.org/w/api.php';
const maxMeta=32768, maxMedia=24*1024*1024, maxMs=180000;
const sourceTypes=new Map([['video/webm','.webm'],['video/mp4','.mp4'],['video/quicktime','.mov']]);
const clean=(v,n)=>typeof v==='string'?v.replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
const validId=v=>filmDiscoveryLocator('commons',v)!==null;
const flag=v=>typeof v==='string'?v.toLowerCase()==='true'?true:v.toLowerCase()==='false'?false:null:null;
const sh1=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
function stop(code){throw Error('Commons reference held: '+code);}
function metadataURL(pageId){
 const url=new URL(API);
 for(const [key,value] of Object.entries({action:'query',format:'json',formatversion:'2',prop:'imageinfo',
  pageids:pageId,iiprop:'timestamp|url|sha1|size|mime|mediatype|extmetadata',iiextmetadatafilter:'LicenseShortName|LicenseUrl|Restrictions|AttributionRequired|Copyrighted|Artist|Credit',
  iilimit:'1',maxlag:'5'}))url.searchParams.set(key,value);
 return url.href;
}
function originalURL(value,extension){
 if(typeof value!=='string'||value.length>1024)return null;
 let u;
 try{u=new URL(value);}catch{return null;}
 if(u.origin!=='https://upload.wikimedia.org'||u.username||u.password||u.hash)return null;
 // MediaWiki adds documented attribution telemetry to original imageinfo links.
 // Reject any token, unknown query, or changing host/rendition.
 const tracking={utm_source:'commons.wikimedia.org',utm_campaign:'imageinfo',utm_content:'original'};
 const entries=[...u.searchParams.entries()];
 if(entries.length&& (entries.length!==3||new Set(entries.map(([k])=>k)).size!==3||
   entries.some(([k,v])=>!Object.hasOwn(tracking,k)||tracking[k]!==v)))return null;
 const segments=/^\/wikipedia\/commons\/([a-f0-9])\/([a-f0-9]{2})\/([^/]+)$/.exec(u.pathname);
 if(!segments||segments[2][0]!==segments[1])return null;
 let filename;
 try{filename=decodeURIComponent(segments[3]);}catch{return null;}
 if(!filename.toLowerCase().endsWith(extension)||/[\/\\\u0000-\u001f\u007f]/.test(filename)||filename.length>240||
    createHash('md5').update(filename,'utf8').digest('hex').slice(0,2)!==segments[2])return null;
 u.search='';
 return u.href;
}
function rights(info){
 const ext=info.extmetadata;
 const value=k=>ext?.[k]?.value;
 const name=clean(value('LicenseShortName'),40);
 const creator=clean(value('Artist'),240);
 const credit=clean(value('Credit'),240);
 const copyright=flag(value('Copyrighted'));
 const attribution=flag(value('AttributionRequired'));
 const restrictions=value('Restrictions');
 if(![undefined,''].includes(restrictions))return null;
 const link=value('LicenseUrl');
 const pdGuidance='https://commons.wikimedia.org/wiki/Help:Public_domain';
 if(name==='Public domain'&&copyright===false&&attribution===false&&
    (link===undefined||link===pdGuidance||link==='https://creativecommons.org/publicdomain/mark/1.0/'||
     link==='https://creativecommons.org/publicdomain/mark/1.0'))
  return {name,kind:'public-domain',url:pdGuidance,creator,credit,attributionRequired:false};
 if(typeof link!=='string'||link.length>160)return null;
 let parsed;try{parsed=new URL(link);}catch{return null;}
 if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password||parsed.port||parsed.search||parsed.hash)return null;
 if(parsed.hostname!=='creativecommons.org')return null;
 const cc0=['CC0','CC0 1.0'].includes(name)&&/^\/publicdomain\/zero\/1\.0(?:\/deed\.en)?\/?$/.test(parsed.pathname)&&attribution===false;
 if(cc0)return {name,kind:'cc0',url:'https://creativecommons.org/publicdomain/zero/1.0/',creator,credit,attributionRequired:false};
 const cc=name.match(/^CC (BY(?:-SA)?) ([1-4]\.0|2\.5)$/);
 if(!cc)return null;
 const canonical='/licenses/'+cc[1].toLowerCase()+'/'+cc[2];
 if(![canonical,canonical+'/',canonical+'/deed.en'].includes(parsed.pathname)||attribution!==true||!creator||!credit)return null;
 return {name,kind:cc[1]==='BY-SA'?'cc-by-sa':'cc-by',url:'https://creativecommons.org'+canonical+'/',creator,credit,attributionRequired:true};
}
function readMetadata(raw,pageId){
 if(raw?.error||!Array.isArray(raw?.query?.pages)||raw.query.pages.length!==1)stop('invalid metadata');
 const x=raw.query.pages[0],info=x?.imageinfo?.[0];
 if(String(x?.pageid)!==pageId||x.ns!==6||x.imagerepository!=='local'||!/^File:/.test(x.title??'')||x.imageinfo.length!==1||
   info?.mediatype!=='VIDEO'||!sourceTypes.has(info.mime)||!sh1(info.sha1)||!Number.isSafeInteger(info.size)||info.size<1||info.size>maxMedia||
   !Number.isFinite(info.duration)||info.duration<=0||info.duration*1000>maxMs||
   typeof info.timestamp!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(info.timestamp)||!Number.isFinite(Date.parse(info.timestamp)))stop('unsupported video or file bounds');
 const license=rights(info),extension=sourceTypes.get(info.mime),url=originalURL(info.url,extension);
 if(!url||!license)stop('original address or item-level reuse terms require review');
 const description=filmDiscoveryLocator('commons',pageId);
 const record={source:'wikimedia-commons',pageId,title:clean(x.title.slice(5),200),description,revision:info.timestamp,sourceSha1:info.sha1,
  bytes:info.size,durationMs:Math.round(info.duration*1000),mime:info.mime,license};
 return {url,extension,record,revisionDigest:fingerprint({...record,url})};
}
async function boundedRead(fetchImpl,url,{limit,type,length,timeout}){
 const abort=new AbortController();let timer;
 const request=async()=>{
  const r=await fetchImpl(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
   headers:{accept:type,'accept-encoding':'identity','user-agent':'CutLoopzFilmResearch/1.1 (+https://cutloopz.com)'},signal:abort.signal});
  if(r?.status!==200||r?.redirected||(r?.url&&r.url!==url))stop('unconfirmed source response');
  const mime=r.headers?.get('content-type')?.split(';',1)[0].toLowerCase(), size=r.headers?.get('content-length');
  const encoding=r.headers?.get('content-encoding');
  if(mime!==type||(length!==undefined&&encoding&&encoding!=='identity')||!r.body?.getReader||
    (size!==null&&size!==undefined&&(!/^\d{1,10}$/.test(size)||Number(size)>limit||(length!==undefined&&Number(size)!==length))))stop('unexpected content type or length');
  const reader=r.body.getReader(),chunks=[];
  let n=0;
  try{
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(!(value instanceof Uint8Array)||(n+=value.byteLength)>limit)stop('response exceeds bounds');
    chunks.push(value);
   }
   if(length!==undefined&&n!==length)stop('source size changed');
   return Buffer.concat(chunks,n);
  }finally{try{void reader.cancel().catch(()=>{});}catch{}}
 };
 try{
  return await Promise.race([request(),new Promise((_,reject)=>{timer=setTimeout(()=>{
   abort.abort();reject(Error('Commons reference held: deadline'));
  },timeout);})]);
 }catch(e){if(String(e?.message).startsWith('Commons reference held:'))throw e;stop('source unavailable');}
 finally{clearTimeout(timer);abort.abort();}
}
async function privateDirectory(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||await realpath(root)!==root)stop('canonical private root required');
 const st=await lstat(root);
 if(!st.isDirectory()||st.mode&0o077)stop('mode-0700 private root required');
 const out=path.join(root,'obin-commons-references');
 try{await mkdir(out,{mode:0o700});}catch(e){if(e?.code!=='EEXIST')throw e;}
 const d=await lstat(out);
 if(!d.isDirectory()||d.mode&0o077||await realpath(out)!==out)stop('unsafe import directory');
 return out;
}
async function claimExactFile(out,destination,bytes){
 const temp=path.join(out,'.part-'+randomUUID());
 const create=await open(temp,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
 try{
  try{await create.writeFile(bytes);await create.sync();}finally{await create.close();}
  try{await link(temp,destination);}
  catch(e){
   if(e?.code!=='EEXIST')throw e;
   if(await realpath(destination)!==destination)stop('existing import path is unsafe');
   const previous=await open(destination,constants.O_RDONLY|constants.O_NOFOLLOW);
   try{
    const st=await previous.stat();
    if(!st.isFile()||st.nlink>1||(st.mode&0o077)||st.size!==bytes.length||!(await previous.readFile()).equals(bytes))stop('existing import differs');
   }finally{await previous.close();}
  }
 }finally{await unlink(temp).catch(()=>{});}
}
export function createFilmCommonsReference({root,env=process.env,fetchImpl=globalThis.fetch,metadataTimeoutMs=10000,mediaTimeoutMs=20000}={}){
 if(typeof fetchImpl!=='function'||!Number.isSafeInteger(metadataTimeoutMs)||metadataTimeoutMs<1||metadataTimeoutMs>15000||
    !Number.isSafeInteger(mediaTimeoutMs)||mediaTimeoutMs<1||mediaTimeoutMs>30000)stop('invalid import configuration');
 const enabled=()=>env.CUTLOOPZ_OACAA_FILM_COMMONS_IMPORT_ENABLED==='true';
 async function source(pageId){
  const bytes=await boundedRead(fetchImpl,metadataURL(pageId),{type:'application/json',timeout:metadataTimeoutMs,limit:maxMeta});
  let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{stop('invalid metadata encoding');}
  return readMetadata(data,pageId);
 }
 async function inspect(input){
  if(!enabled())return {status:'disabled',mediaDownloaded:false};
  if(!supportedKeys(input,['pageId'])||!validId(input.pageId))stop('use an exact Commons File page ID');
  const current=await source(input.pageId);
  return {status:'review-required',...current.record,revisionDigest:current.revisionDigest,
   rightsEstablished:false,mediaDownloaded:false,reviewScope:'authorized-private-study-only'};
 }
 async function fetchApproved(input){
  if(!enabled())return {status:'disabled',mediaDownloaded:false};
  if(!supportedKeys(input,['pageId','rightsDigest','approvedRevisionDigest','referenceId','reviewedLicense','genre'])||
     !validId(input.pageId)||!sha256(input.rightsDigest)||!sha256(input.approvedRevisionDigest)||!stageId(input.referenceId)||
     typeof input.reviewedLicense!=='string'||input.reviewedLicense.length>40||
     (input.genre!==undefined&&!FILM_DISCOVERY_GENRES.includes(input.genre)))stop('explicit exact revision and item rights review required');
  const current=await source(input.pageId);
  if(input.approvedRevisionDigest!==current.revisionDigest||input.reviewedLicense!==current.record.license.name)stop('metadata revision or reviewed license changed');
  const out=await privateDirectory(root);
  const media=await boundedRead(fetchImpl,current.url,{type:current.record.mime,limit:maxMedia,length:current.record.bytes,timeout:mediaTimeoutMs});
  if(createHash('sha1').update(media).digest('hex')!==current.record.sourceSha1)stop('original hash mismatch');
  const contentSha256=createHash('sha256').update(media).digest('hex');
  const p=path.join(out,contentSha256+current.extension);
  const study={referenceId:input.referenceId,genre:input.genre??'general',source:'licensed-archive',materialBasis:'licensed-source-delivery',
   rightsDigest:input.rightsDigest,discloseFrames:false,asset:{id:input.referenceId,kind:'video',path:p,expectedSha256:contentSha256}};
  const record={version:1,rightsDigest:input.rightsDigest,approvedRevisionDigest:input.approvedRevisionDigest,
   authorization:'operator-reviewed-private-study-only',externalDisclosure:false,autoIngested:false,source:current.record,study};
  await claimExactFile(out,p,media);
  await claimExactFile(out,path.join(out,'receipt-'+fingerprint({referenceId:input.referenceId,genre:study.genre,rightsDigest:input.rightsDigest,
   approvedRevisionDigest:input.approvedRevisionDigest})+'.json'),Buffer.from(JSON.stringify(record)+'\n'));
  return {status:'local-reference-ready',...record,mediaDownloaded:true};
 }
 return Object.freeze({inspect,fetchApproved});
}
