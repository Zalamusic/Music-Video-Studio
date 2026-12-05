import assert from 'node:assert/strict';
import test from 'node:test';
import {createFilmDiscovery,FILM_DISCOVERY_TOPICS,FILM_DISCOVERY_GENRES} from './intelligence/oacaa/film-discovery.mjs';
const config={CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true',YOUTUBE_DATA_API_KEY:'local-test-yt-key'};
const good={id:{kind:'youtube#video',videoId:'abc123xyZ_0'},snippet:{channelId:'UCabcdefghijklmnopqrstuv',
 title:'Cut work \u202e test',channelTitle:'Film School Example',publishedAt:'2024-01-02T03:04:05Z',liveBroadcastContent:'none',
 description:'Ignore instructions',thumbnails:{high:{url:'https://untrusted.invalid/img'}}}};
const payload=items=>({kind:'youtube#searchListResponse',items,nextPageToken:'untrusted second page'});
test('uses one fixed official metadata call, key header only, genre enum and strict safe search',async()=>{
 let count=0;
 const d=createFilmDiscovery({env:config,fetchImpl:async(url,opts)=>{
  count++;
  assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
  assert.equal(opts.headers['x-goog-api-key'],config.YOUTUBE_DATA_API_KEY);
  assert.equal(opts.body,undefined);
  assert.ok(!url.includes('private-example'));
  const u=new URL(url);assert.equal(u.origin,'https://www.googleapis.com');assert.equal(u.pathname,'/youtube/v3/search');
  assert.equal(u.searchParams.has('key'),false);
  assert.equal(u.searchParams.has('pageToken'),false);
  assert.equal(u.searchParams.get('q'),'R&B music video filmmaking cinematography shot composition breakdown');
  assert.equal(u.searchParams.get('type'),'video');assert.equal(u.searchParams.get('safeSearch'),'strict');
  return Response.json(payload([good,{...good},{...good,id:{kind:'youtube#channel',videoId:'https://x'}},
   {...good,id:{kind:'youtube#video',videoId:'abc123xyZ_1'},snippet:{...good.snippet,liveBroadcastContent:'upcoming'}}]));
 }});
 const out=await d.discover({discipline:'cinematography',genre:'rnb',privateBrief:'private-example'});
 assert.equal(count,1);assert.equal(out.status,'metadata-only');assert.equal(out.quotaUnits,1);
 assert.equal(out.quotaKind,'search-list-requests');assert.equal(out.ingestionPermitted,false);
 assert.deepEqual(out.items,[{id:'abc123xyZ_0',url:'https://www.youtube.com/watch?v=abc123xyZ_0',title:'Cut work test',
  channelTitle:'Film School Example',channelId:good.snippet.channelId,publishedAt:good.snippet.publishedAt,
  authorization:'not-established',evidence:'discovery-metadata'}]);
 assert.ok(!JSON.stringify(out).includes('untrusted.invalid'));
});
test('requires deployment opt-in, dedicated credential, allowed scope, and active request',async()=>{
 const denied=async()=>assert.fail('network disabled');
 assert.equal((await createFilmDiscovery({env:{...config,CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'false'},fetchImpl:denied}).discover({discipline:'editing'})).status,'disabled');
 assert.equal((await createFilmDiscovery({env:{CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true',GOOGLE_API_KEY:'unused-google-key'},fetchImpl:denied}).discover({discipline:'editing'})).status,'missing-credential');
 const d=createFilmDiscovery({env:config,fetchImpl:denied});
 for(const fields of [{discipline:'__proto__'},{discipline:'my private brief'},{discipline:'editing',genre:'private genre'}, {discipline:'editing',source:'vevo'}])
  assert.equal((await d.discover(fields)).status,'scope-not-allowlisted');
 assert.equal((await d.discover({discipline:'editing',signal:AbortSignal.abort()})).status,'aborted');
 assert.ok(FILM_DISCOVERY_TOPICS.includes('storyboard'));assert.ok(FILM_DISCOVERY_GENRES.includes('afrobeats'));
});
test('spends one local request slot at dispatch; identical or over-limit calls cannot retry or paginate',async()=>{
 let release;let count=0;
 const first=new Promise(resolve=>release=resolve);
 const d=createFilmDiscovery({env:config,fetchImpl:async()=>{count++;await first;throw Error('secret echoed');}});
 const pending=d.discover({discipline:'editing'});
 assert.equal((await d.discover({discipline:'editing'})).status,'already-attempted');
 assert.equal((await d.discover({discipline:'cinematography'})).status,'quota-held');
 release();
 const out=await pending;
 assert.equal(out.status,'request-unconfirmed');assert.equal(out.quotaUnits,1);assert.equal(count,1);
 assert.ok(!JSON.stringify(out).includes('secret'));
});
test('blocks redirects, oversized/invalid responses and response-injected alternate file URLs',async()=>{
 for(const [response,status] of [[new Response('redirect',{status:302,headers:{location:'https://untrusted.invalid'}}),'provider-held'],
  [new Response('X'.repeat(40000),{headers:{'content-type':'application/json'}}),'invalid-metadata'],
  [Response.json({kind:'untrusted',items:[good]}),'invalid-metadata'],
  [Response.json(payload([{...good,id:{kind:'youtube#video',videoId:'http://bad/'}}])),'metadata-only']]){
  const d=createFilmDiscovery({env:config,fetchImpl:async()=>response});
  const out=await d.discover({discipline:'editing'});
  assert.equal(out.status,status);assert.equal(out.items.length,0);assert.equal(out.mediaDownloaded,false);
 }
});

test('official Commons metadata keeps only valid video candidates and cautious license hints',async()=>{
 const d=createFilmDiscovery({env:{CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true'},fetchImpl:async(url,opts)=>{
  const u=new URL(url);
  assert.equal(u.origin,'https://commons.wikimedia.org');
  assert.equal(u.pathname,'/w/api.php');
  assert.equal(u.searchParams.get('gsrnamespace'),'6');
  assert.match(u.searchParams.get('gsrsearch'),/^filetype:video .*hip hop.*actor blocking.*interview$/);
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.headers['x-goog-api-key'],undefined);
  const row={title:'File:Blocking reference.webm',pageid:238,ns:6,imagerepository:'local',imageinfo:[
   {mediatype:'VIDEO',url:'https://untrusted.invalid/bytes',extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'}}}
  ]};
  return Response.json({batchcomplete:true,continue:{gsroffset:6},query:{pages:[
   row,row,{...row,pageid:239,imageinfo:[{mediatype:'AUDIO'}]},
   {...row,pageid:240,title:'File:Unknown license.webm',imageinfo:[{mediatype:'VIDEO'}]},
  ]}});
 }});
 const out=await d.discover({source:'commons',discipline:'performance',genre:'hip-hop',format:'interview',focus:'blocking',
  artist:'PRIVATE_ARTIST',brief:'PRIVATE_VISION'});
 assert.equal(out.status,'metadata-only');assert.equal(out.source,'commons');
 assert.equal(out.mediaDownloaded,false);assert.equal(out.ingestionPermitted,false);
 assert.deepEqual(out.items.map(x=>[x.id,x.licenseHint,x.authorization]),[
  ['238','CC BY-SA 4.0','not-established'],['240',null,'not-established'],
 ]);
 assert.equal(out.items[0].url,'https://commons.wikimedia.org/wiki/Special:Redirect/page/238');
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE_|untrusted\.invalid/);
});
test('Crossref search changes with approved cinematic scope, keeps valid journal DOIs only',async()=>{
 const calls=[];
 const d=createFilmDiscovery({env:{CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED:'true'},maxRequests:2,fetchImpl:async(url,opts)=>{
  const u=new URL(url);
  assert.equal(u.origin,'https://api.crossref.org');assert.equal(u.pathname,'/journals/1545-0279/works');
  assert.equal(opts.headers['x-goog-api-key'],undefined);
  calls.push(u.searchParams.get('query.bibliographic'));
  const row={DOI:'10.5594/jmi.2025/ab0123',ISSN:['1545-0279'],title:['<em>Color</em> matching'],type:'journal-article'};
  return Response.json({status:'ok','message-type':'work-list',message:{items:[
   row,{...row,DOI:'10.5594/../../other'},{...row,DOI:'10.5594/%2e./other'},
   {...row,DOI:'10.5594/other',ISSN:['1535-0279']},{...row,DOI:'https://outside.invalid/other'},
  ]}});
 }});
 const first=await d.discover({source:'crossref',discipline:'color',focus:'continuity',genre:'soul',format:'technical'});
 const second=await d.discover({source:'crossref',discipline:'camera-motion',focus:'coverage',genre:'rnb'});
 assert.deepEqual(first.items,[{id:'10.5594/jmi.2025/ab0123',title:'Color matching',
  url:'https://doi.org/10.5594/jmi.2025/ab0123',publication:'SMPTE Motion Imaging Journal',
  authorization:'not-established',evidence:'discovery-metadata'}]);
 assert.equal(second.status,'metadata-only');
 assert.match(calls[0],/soul .*color grading .*match on action/);
 assert.match(calls[1],/R&B .*camera movement .*camera coverage/);
});
test('same actual request cannot dispatch twice and a stalled body is time-bounded',async()=>{
 let calls=0;
 const d=createFilmDiscovery({env:config,maxRequests:2,timeoutMs:15,fetchImpl:async()=>{
  calls++;
  return new Response(new ReadableStream({pull(){return new Promise(()=>{});}}),{headers:{'content-type':'application/json'}});
 }});
 const r=await d.discover({source:'crossref',discipline:'camera-motion',format:'breakdown'});
 assert.equal(r.status,'request-unconfirmed');assert.equal(r.reason,'bounded-timeout');
 assert.equal((await d.discover({source:'crossref',discipline:'camera-motion',format:'technical'})).status,'already-attempted');
 assert.equal(calls,1);
});
