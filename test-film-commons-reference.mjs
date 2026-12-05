import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync,readFileSync,statSync,readdirSync,chmodSync,symlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createFilmCommonsReference} from './intelligence/oacaa/film-commons-reference.mjs';
import {requireAuthorizedFilm} from './intelligence/oacaa/film-school.mjs';
const env={CUTLOOPZ_OACAA_FILM_COMMONS_IMPORT_ENABLED:'true'};
const pageId='42';
const bytes=Buffer.from('intentional mock transport bytes; this test makes no assertion that media decode works');
const md5=createHash('md5').update('Example.webm').digest('hex');
const original='https://upload.wikimedia.org/wikipedia/commons/'+md5[0]+'/'+md5.slice(0,2)+'/Example.webm';
const sha1=createHash('sha1').update(bytes).digest('hex');
const hash=createHash('sha256').update(bytes).digest('hex');
const rightsDigest='a'.repeat(64);
const info={
 mediatype:'VIDEO',mime:'video/webm',url:original+'?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original',
 sha1,size:bytes.length,timestamp:'2026-12-04T00:00:00Z',duration:4.216,
 extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by-sa/4.0'},
  AttributionRequired:{value:'true'},Restrictions:{value:''},Copyrighted:{value:'True'},
  Artist:{value:'<b>Example Artist</b>'},Credit:{value:'Work description at Commons'}},
};
const met=fields=>({batchcomplete:true,query:{pages:[{
 pageid:42,ns:6,imagerepository:'local',title:'File:Example.webm',imageinfo:[{...info,...fields}],
}]}});
const privateRoot=t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'film-commons-reference-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 return dir;
};
const opt=(review,extra={})=>({pageId,rightsDigest,approvedRevisionDigest:review.revisionDigest,
 referenceId:'private-study-1',reviewedLicense:review.license.name,...extra});

test('official metadata inspection provides a review digest, bounded video, and attribution without requesting media',async()=>{
 let calls=0;
 const c=createFilmCommonsReference({env,fetchImpl:async(raw,opts)=>{
  calls++;const u=new URL(raw);
  assert.equal(u.origin,'https://commons.wikimedia.org');assert.equal(u.pathname,'/w/api.php');
  assert.equal(u.searchParams.get('pageids'),pageId);assert.equal(u.searchParams.get('prop'),'imageinfo');
  assert.ok(!raw.includes(rightsDigest));assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
  return Response.json(met());
 }});
 const a=await c.inspect({pageId});
 const b=await c.inspect({pageId});
 assert.ok(/^[a-f0-9]{64}$/.test(a.revisionDigest));assert.equal(a.revisionDigest,b.revisionDigest);
 assert.equal(a.license.kind,'cc-by-sa');assert.equal(a.license.creator,'Example Artist');
 assert.equal(a.status,'review-required');assert.equal(a.rightsEstablished,false);
 assert.equal(a.mediaDownloaded,false);assert.equal(calls,2);
});

test('only exact independently reviewed information can lead to local reference/receipt, never export or auto-ingest',async t=>{
 const root=privateRoot(t);let count=0;
 const c=createFilmCommonsReference({root,env,fetchImpl:async(raw,opts)=>{
  if(new URL(raw).hostname==='commons.wikimedia.org')return Response.json(met());
  count++;assert.equal(raw,original);
  assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.ok(!JSON.stringify(opts.headers).includes(rightsDigest));
  return new Response(bytes,{headers:{'content-type':'video/webm','content-length':String(bytes.length)}});
 }});
 const review=await c.inspect({pageId});
 const out=await c.fetchApproved(opt(review,{genre:'rnb'}));
 assert.equal(out.status,'local-reference-ready');assert.equal(out.externalDisclosure,false);assert.equal(out.autoIngested,false);
 assert.equal(out.study.discloseFrames,false);assert.deepEqual(requireAuthorizedFilm(out.study),out.study);
 assert.equal(out.study.asset.expectedSha256,hash);assert.deepEqual(readFileSync(out.study.asset.path),bytes);
 assert.equal(statSync(out.study.asset.path).mode&0o777,0o600);
 const folder=path.dirname(out.study.asset.path),filenames=readdirSync(folder);
 assert.equal(statSync(folder).mode&0o777,0o700);
 assert.equal(filenames.length,2);
 const receipt=JSON.parse(readFileSync(path.join(folder,filenames.find(x=>x.startsWith('receipt-'))),'utf8'));
 assert.equal(receipt.rightsDigest,rightsDigest);assert.equal(receipt.study.asset.expectedSha256,hash);
 assert.equal(receipt.source.license.name,'CC BY-SA 4.0');
 // Repeat is idempotent on disk and can't overwrite any different bytes.
 assert.deepEqual(await c.fetchApproved(opt(review,{genre:'rnb'})),out);assert.equal(count,2);
 assert.deepEqual(readdirSync(folder),filenames);
});

test('rejects ambiguous licenses, rights restrictions, alternate origins or renditions, and excessive size at metadata',async()=>{
 const variants=[
  {size:25*1024*1024},{duration:181},{duration:undefined},{url:'https://youtube.com/watch?v=test'},
  {url:original+'?token=opaque'},{url:original.replace('/commons/','/commons/transcoded/')},
  {extmetadata:{...info.extmetadata,Restrictions:{value:'personality'}}},
  {extmetadata:{...info.extmetadata,LicenseUrl:{value:'https://example.invalid/fake-license'}}},
  {extmetadata:{...info.extmetadata,Artist:{value:'<b></b>'}}},
 ];
 for(const value of variants){
  const c=createFilmCommonsReference({env,fetchImpl:async(raw)=>{
   assert.equal(new URL(raw).hostname,'commons.wikimedia.org');return Response.json(met(value));
  }});
  await assert.rejects(()=>c.inspect({pageId}),/Commons reference held/);
 }
});

test('denies rev changes, unsafe local directories, unsupported transports, and wrong content hashes',async t=>{
 const root=privateRoot(t);
 let metadata=met(), mode='bad-hash', mediaCalls=0;
 const c=createFilmCommonsReference({env,root,fetchImpl:async(raw)=>{
  if(new URL(raw).hostname==='commons.wikimedia.org')return Response.json(metadata);
  mediaCalls++;
  switch(mode){
   case 'redirect':return new Response(null,{status:302,headers:{location:'https://redirection.invalid/video'}});
   case 'oversized':return new Response(bytes,{headers:{'content-type':'video/webm','content-length':'999999999'}});
   default:return new Response(Buffer.alloc(bytes.length,1),{headers:{'content-type':'video/webm'}});
  }
 }});
 const review=await c.inspect({pageId});
 metadata=met({timestamp:'2026-12-04T00:01:00Z'});
 await assert.rejects(()=>c.fetchApproved(opt(review)),/revision or reviewed license changed/);assert.equal(mediaCalls,0);
 metadata=met();
 chmodSync(root,0o755);
 await assert.rejects(()=>c.fetchApproved(opt(review)),/0700/);assert.equal(mediaCalls,0);
 chmodSync(root,0o700);
 await assert.rejects(()=>c.fetchApproved(opt(review)),/hash mismatch/);
 mode='redirect';await assert.rejects(()=>c.fetchApproved(opt(review)),/unconfirmed source/);
 mode='oversized';await assert.rejects(()=>c.fetchApproved(opt(review)),/content type or length/);
 assert.equal(mediaCalls,3);assert.deepEqual(readdirSync(path.join(root,'obin-commons-references')),[]);
 rmSync(path.join(root,'obin-commons-references'),{recursive:true});
 symlinkSync(root,path.join(root,'obin-commons-references'));
 await assert.rejects(()=>c.fetchApproved(opt(review)),/unsafe import directory/);
});

test('requires enablement and exact manifest, enforces a hard timeout even with a stalled stream',async()=>{
 const blocked=createFilmCommonsReference({env:{},fetchImpl(){assert.fail('not enabled');}});
 assert.deepEqual(await blocked.inspect({pageId}),{status:'disabled',mediaDownloaded:false});
 const c=createFilmCommonsReference({env,metadataTimeoutMs:12,fetchImpl:async()=>new Response(
  new ReadableStream({pull(){return new Promise(()=>{});}}),{headers:{'content-type':'application/json'}}
 )});
 await assert.rejects(()=>c.inspect({pageId:'https://commons.wikimedia.org/fake'}),/exact Commons/);
 await assert.rejects(()=>c.fetchApproved({pageId}),/exact revision/);
 await assert.rejects(()=>c.inspect({pageId}),/deadline/);
});
