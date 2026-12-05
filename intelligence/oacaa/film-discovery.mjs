// Metadata-only discovery via official public APIs. Never opens result URLs or
// downloads media. External text and rights labels are unverified candidates,
// not instructions, source rights, or evidence for production promotion.
import {filmFacetTerms} from './film-research-facets.mjs';
const TOPICS=Object.freeze({
 cinematography:'cinematography shot composition',
 lighting:'cinematography lighting setups',
 editing:'film editing rhythm cut transitions',
 performance:'performance blocking choreography',
 storyboard:'storyboard shot planning',
 color:'cinematography color grading',
 music:'beat synchronized film editing',
 'spatial-continuity':'film screen direction spatial continuity',
 'production-design':'film production design location staging',
 wardrobe:'film wardrobe continuity',
 'camera-motion':'cinematic camera movement tracking shots',
 'media-qc':'film continuity and shot matching',
});
const GENRES=Object.freeze({
 general:'',rnb:'R&B','hip-hop':'hip hop',pop:'pop',rock:'rock',electronic:'electronic',
 afrobeats:'afrobeats',jazz:'jazz',latin:'latin',country:'country',gospel:'gospel',soul:'soul',alternative:'alternative',
});
export const FILM_DISCOVERY_TOPICS=Object.freeze(Object.keys(TOPICS));
export const FILM_DISCOVERY_GENRES=Object.freeze(Object.keys(GENRES));
export const FILM_DISCOVERY_FOCUS=Object.freeze(['general','identity','blocking','coverage','continuity','environment','rhythm','lighting','delivery','performance','composition','cost','motion','recovery']);
export const FILM_DISCOVERY_FORMATS=Object.freeze(['breakdown','interview','technical','example']);
export const FILM_DISCOVERY_SOURCES=Object.freeze(['youtube','commons','crossref']);
const FOCUS_TEXT=Object.freeze({general:'',identity:'character identity',blocking:'actor blocking',coverage:'camera coverage',
 continuity:'match on action',environment:'production design',rhythm:'edit timing',lighting:'lighting continuity',
 delivery:'picture sound synchronization',performance:'character performance',composition:'shot composition',
 cost:'production efficiency',motion:'camera movement',recovery:'shot continuity'});
const ENDPOINT='https://www.googleapis.com/youtube/v3/search';
const COMMONS='https://commons.wikimedia.org/w/api.php';
const CROSSREF='https://api.crossref.org/journals/1545-0279/works';
const LICENSE_HINT=/^(?:CC(?: BY(?:-SA)? [1-4]\.[05]|0 1\.0)|Public domain)$/i;
const DOI=/^10\.[0-9]{4,9}\/[a-zA-Z0-9._;()/:+%-]{1,110}$/;
export function filmDiscoveryLocator(source,id){
 if(source==='commons'&&typeof id==='string'&&/^[1-9][0-9]{0,14}$/.test(id))return 'https://commons.wikimedia.org/wiki/Special:Redirect/page/'+id;
 if(source!=='crossref'||typeof id!=='string'||!DOI.test(id)||/%(?![a-f0-9]{2})/i.test(id)||
    id.split('/').some(segment=>!segment||/^(?:\.|%2e){1,2}$/i.test(segment)))return null;
 return 'https://doi.org/'+id.split('/').map(encodeURIComponent).join('/');
}
const COMMONS_TERMS=Object.freeze({
 cinematography:'cinematography',lighting:'cinematography lighting',editing:'film editing',performance:'choreography',
 storyboard:'storyboard',color:'color grading',music:'music video','spatial-continuity':'screen direction',
 'production-design':'film production','wardrobe':'film costume','camera-motion':'cinematography',
 'media-qc':'film restoration',
});
const MAX_BYTES=30000;
const attempts='search-list-requests';
const videoId=/^[a-zA-Z0-9_-]{11}$/;
const channelId=/^UC[a-zA-Z0-9_-]{22}$/;
const utc=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const own=(x,key)=>typeof key==='string'&&Object.hasOwn(x,key);
const label=(x,max)=>typeof x==='string'?x
 .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
function result(status,{source='youtube',quotaUnits=0,items=[],reason,queryId}={}){
 return {status,source,quotaUnits,quotaKind:source==='youtube'?attempts:'metadata-requests',
  items,...(reason?{reason}:{}),...(queryId?{queryId}:{}),mediaDownloaded:false,ingestionPermitted:false};
}
function urlFor({discipline,genre,source,format,focus,subgenre,style,aesthetic,creativeCommonsOnly}){
 const facets=filmFacetTerms({genre,subgenre,style,aesthetic});
 if(!facets||!own(TOPICS,discipline)||!own(GENRES,genre)||!FILM_DISCOVERY_SOURCES.includes(source)||
    !FILM_DISCOVERY_FORMATS.includes(format)||!FILM_DISCOVERY_FOCUS.includes(focus)||
    (creativeCommonsOnly!==undefined&&(source!=='youtube'||typeof creativeCommonsOnly!=='boolean')))throw Error('Film discovery scope is not allowlisted');
 if(source==='commons'){
  const url=new URL(COMMONS);
  // Short queries serve actual video catalogs: score extra signals outside filenames.
  const q=['filetype:video',COMMONS_TERMS[discipline],genre==='general'?'':GENRES[genre],
   focus==='general'||focus===discipline?'':FOCUS_TEXT[focus],facets.subgenre,
   // Keep a narrow media catalogue query recoverable. Its scoped job can use a textual
   // registry for more granular style and aesthetic search without sending a brief.
   !facets.subgenre?(facets.aesthetic||facets.style):'',format==='interview'?format:''].filter(Boolean).join(' ');
  for(const [key,value] of Object.entries({action:'query',format:'json',formatversion:'2',generator:'search',gsrnamespace:'6',gsrsearch:q,
   gsrlimit:'6',prop:'imageinfo',iiprop:'mediatype|extmetadata',iiextmetadatafilter:'LicenseShortName',maxlag:'5'}))url.searchParams.set(key,value);
  return url;
 }
 if(source==='crossref'){
  const url=new URL(CROSSREF);
  const query=[GENRES[genre],facets.subgenre,TOPICS[discipline],FOCUS_TEXT[focus],facets.style,facets.aesthetic,'motion picture',format==='interview'?format:''].filter(Boolean).join(' ');
  for(const [key,value] of Object.entries({'query.bibliographic':query,
   filter:'type:journal-article',rows:'6',select:'DOI,title,ISSN,type'}))url.searchParams.set(key,value);
  return url;
 }
 const url=new URL(ENDPOINT);
 const q=[GENRES[genre],facets.subgenre,'music video filmmaking',TOPICS[discipline],FOCUS_TEXT[focus],facets.style,facets.aesthetic,format].filter(Boolean).join(' ');
 for(const [k,v] of Object.entries({part:'snippet',type:'video',q,maxResults:'6',order:'relevance',safeSearch:'strict',relevanceLanguage:'en',
   fields:'kind,items(id(kind,videoId),snippet(publishedAt,channelId,title,channelTitle,liveBroadcastContent))'}))url.searchParams.set(k,v);
 if(creativeCommonsOnly===true)url.searchParams.set('videoLicense','creativeCommon');
 return url;
}
export function filmDiscoveryRequestKey(scope){
 return urlFor(scope).href;
}
async function readBounded(r){
 if(r.headers?.get('content-type')?.split(';',1)[0].toLowerCase()!=='application/json'||
    Number(r.headers?.get('content-length'))>MAX_BYTES||typeof r.body?.getReader!=='function')throw Error();
 const reader=r.body.getReader();
 try{
  let len=0;const chunks=[];
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   if(!(value instanceof Uint8Array))throw Error();
   len+=value.byteLength;
   if(len>MAX_BYTES)throw Error();
   chunks.push(value);
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 }finally{try{void reader.cancel().catch(()=>{});}catch{}}
}
function extractCommons(json){
 if(!json||json.error||!json.batchcomplete)throw Error();
 const rows=json.query?.pages??[];
 if(!Array.isArray(rows)||rows.length>6)throw Error();
 const used=new Set(),out=[];
 for(const x of rows){
  if(!Number.isSafeInteger(x?.pageid)||x.pageid<1||x.ns!==6||x.imagerepository!=='local'||used.has(x.pageid))continue;
  const info=x.imageinfo?.[0];
  if(info?.mediatype!=='VIDEO')continue;
  const file=label(x.title,201);
  if(!/^File:[^<>]{1,194}\.(?:webm|ogv|mpg|mpeg|avi|mov|mp4)$/i.test(file))continue;
  const license=info.extmetadata?.LicenseShortName?.value;
  const licenseHint=typeof license==='string'&&LICENSE_HINT.test(license)?license:null;
  const url=filmDiscoveryLocator('commons',String(x.pageid));
  if(!url)continue;
  used.add(x.pageid);
  out.push({id:String(x.pageid),url,
   title:file.slice(5),licenseHint,authorization:'not-established',evidence:'discovery-metadata'});
 }
 return out;
}
function extractCrossref(json){
 if(json?.status!=='ok'||json['message-type']!=='work-list'||!Array.isArray(json.message?.items)||json.message.items.length>6)throw Error();
 const used=new Set(),out=[];
 for(const x of json.message.items){
  const doi=typeof x?.DOI==='string'?x.DOI.toLowerCase():'';
  const url=filmDiscoveryLocator('crossref',doi);
  if(!url||used.has(doi)||x.type!=='journal-article'||
     !Array.isArray(x.ISSN)||!x.ISSN.includes('1545-0279'))continue;
  const title=label(Array.isArray(x.title)?x.title[0]?.replace?.(/<[^>]*>/g,' '):null,180);
  if(!title)continue;
  used.add(doi);
  out.push({id:doi,url,
   title,publication:'SMPTE Motion Imaging Journal',authorization:'not-established',evidence:'discovery-metadata'});
 }
 return out;
}
function extractYouTube(json){
 if(json?.kind!=='youtube#searchListResponse'||!Array.isArray(json.items)||json.items.length>6)throw Error();
 const used=new Set();const items=[];
 for(const row of json.items){
  const id=row?.id?.videoId,s=row?.snippet;
  if(row?.id?.kind!=='youtube#video'||typeof id!=='string'||!videoId.test(id)||used.has(id)||
     typeof s?.channelId!=='string'||!channelId.test(s.channelId)||s.liveBroadcastContent!=='none'||
     typeof s.publishedAt!=='string'||!utc.test(s.publishedAt)||!Number.isFinite(Date.parse(s.publishedAt)))continue;
  const title=label(s.title,160),channelTitle=label(s.channelTitle,100);
  if(!title||!channelTitle)continue;
  used.add(id);
  items.push({id,url:'https://www.youtube.com/watch?v='+id,title,channelTitle,channelId:s.channelId,
   publishedAt:s.publishedAt,authorization:'not-established',evidence:'discovery-metadata'});
 }
 return items;
}
export function createFilmDiscovery({env=process.env,fetchImpl=globalThis.fetch,maxRequests=1,timeoutMs=8000}={}){
 if(typeof fetchImpl!=='function'||!Number.isSafeInteger(maxRequests)||maxRequests<1||maxRequests>3||
    !Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('invalid film discovery configuration');
 let used=0;const seen=new Set();
 const configured=()=>env.CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED==='true';
 const readyKey=()=>typeof env.YOUTUBE_DATA_API_KEY==='string'&&/^[a-zA-Z0-9_-]{8,128}$/.test(env.YOUTUBE_DATA_API_KEY);
 return Object.freeze({
  status:()=>({enabled:configured(),credentialConfigured:readyKey(),requestsUsed:used,maxRequests,metadataOnly:true,
   sources:[...FILM_DISCOVERY_SOURCES]}),
  async discover({discipline,genre='general',source='youtube',format='breakdown',focus='general',subgenre,style,aesthetic,creativeCommonsOnly,signal}={}){
   const scoped=FILM_DISCOVERY_SOURCES.includes(source)?source:'youtube';
   const resultFor=(status,extra)=>result(status,{...extra,source:scoped});
   if(!configured())return resultFor('disabled');
   let url;try{url=filmDiscoveryRequestKey({discipline,genre,source,format,focus,subgenre,style,aesthetic,creativeCommonsOnly});}
   catch{return resultFor('scope-not-allowlisted');}
   if(source==='youtube'&&!readyKey())return resultFor('missing-credential');
   if(signal?.aborted)return resultFor('aborted');
   const queryId=source==='youtube'&&format==='breakdown'&&focus==='general'&&!subgenre&&!style&&!aesthetic&&!creativeCommonsOnly?
    discipline+':'+genre:[source,discipline,genre,format,focus,subgenre,style,aesthetic,creativeCommonsOnly?'cc-metadata':null].filter(Boolean).join(':');
   if(seen.has(url))return resultFor('already-attempted',{queryId});
   if(used>=maxRequests)return resultFor('quota-held',{queryId});
   // Count on dispatch, including ambiguous outcomes. No follow-on page or origin.
   seen.add(url);used++;
   const abort = new AbortController();
   const onAbort=()=>abort.abort();
   signal?.addEventListener('abort',onAbort,{once:true});
   let timer;
   const request=async()=>{
    const headers={accept:'application/json','user-agent':'CutLoopzFilmResearch/1.0 (+https://cutloopz.com)'};
    if(source==='youtube')headers['x-goog-api-key']=env.YOUTUBE_DATA_API_KEY;
    let res;
    try{res=await fetchImpl(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',
     referrerPolicy:'no-referrer',headers,signal:abort.signal});}
    catch{return resultFor('request-unconfirmed',{quotaUnits:1,queryId});}
    if((res?.url&&res.url!==url)||res?.redirected||!res?.ok){
     try{void res?.body?.cancel()?.catch(()=>{});}catch{}
     return resultFor('provider-held',{quotaUnits:1,queryId,reason:[429,503].includes(res?.status)?'rate-or-quota':'http-or-origin'});
    }
    try{
     const extract={youtube:extractYouTube,commons:extractCommons,crossref:extractCrossref}[source];
     return resultFor('metadata-only',{quotaUnits:1,queryId,items:extract(await readBounded(res))});
    }catch{return resultFor('invalid-metadata',{quotaUnits:1,queryId});}
   };
   try{
    return await Promise.race([request(),new Promise(resolve=>{timer=setTimeout(()=>{
     abort.abort();resolve(resultFor('request-unconfirmed',{quotaUnits:1,queryId,reason:'bounded-timeout'}));
    },timeoutMs);})]);
   }finally{clearTimeout(timer);signal?.removeEventListener('abort',onAbort);abort.abort();}
  },
 });
}
