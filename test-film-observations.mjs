import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,rm,realpath,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {buildFilmObservationRequest,bindFilmObservationImages,validateFilmObservations} from './intelligence/oacaa/film-observations.mjs';
import {collectMediaEvidence,getApprovedMediaFrame} from './intelligence/oacaa/media-evidence.mjs';
import {estimateLiveInputTokens} from './intelligence/oacaa/live-providers.mjs';

const dimensions=['framing','angle','motion','lighting','color','tone','staging','interaction','background'];
const empty=()=>({observations:Object.fromEntries(dimensions.map(k=>[k,[]]))});
const sha=x=>createHash('sha256').update(x).digest('hex');
const sourceSha256='0'.repeat(64);
const thumbnails=['first-private-thumbnail','second-private-thumbnail'];
const makeBytes=n=>new Uint8Array([255,216,...Array(24).fill(n),255,217]);
const makeImage=(id,n)=>({id,bytes:makeBytes(n),mimeType:'image/jpeg',approved:true});
function fixture({split=false,duplicateBytes=false,gapMs}={}){
 const images=[makeImage(thumbnails[0],1),makeImage(thumbnails[1],duplicateBytes?1:2)];
 const times=[100,gapMs!==undefined?100+gapMs:split?2100:1200];
 const config={referenceId:'private-reference-42',sourceSha256,
  shots:[{id:'private-shot-A',startMs:0,endMs:2000},{id:'private-shot-B',startMs:2000,endMs:4000}],
  frameEvidence:images.map((im,i)=>({id:im.id,shotId:split&&i?'private-shot-B':'private-shot-A',
   requestedMs:times[i],observedMs:times[i],sha256:sha(im.bytes)}))};
 return {images,config};
}
const row=(label,ids=['sample-1'],shotId='shot-1')=>({label,sampleIds:ids,shotId});

test('reference packet sends only opaque slots and relative times; paired observations remain review-only',()=>{
 const {config,images}=fixture(), req=buildFilmObservationRequest(config);
 const packet=JSON.stringify({input:req.input,schema:req.schema});
 for(const secret of [config.referenceId,config.sourceSha256,'private-shot','private-thumbnail',config.frameEvidence[0].sha256])
  assert.ok(!packet.includes(secret),secret);
 assert.deepEqual(req.input.shots,[{shotId:'shot-1',temporalEligible:true}]);
 const bound=bindFilmObservationImages(req,images.reverse());
 assert.deepEqual(bound.map(x=>x.id),['sample-1','sample-2']);
 assert.deepEqual(bound.map(x=>x.bytes[10]),[1,2]);
 bound[0].bytes[10]=9;assert.equal(images[1].bytes[10],1);
 const response=empty();
 response.observations.framing.push(row('medium-like'));
 response.observations.angle.push(row('low-angle-like',['sample-2']));
 response.observations.motion.push(row('sideways-screen-shift-like',['sample-1','sample-2']));
 response.observations.tone.push(row('quiet-mood-like',['sample-2']));
 response.observations.interaction.push(row('apparent-object-contact',['sample-1','sample-2']));
 response.observations.background.push(row('independent-activity-like',['sample-1','sample-2']));
 const result=validateFilmObservations(req,response);
 assert.equal(result.status,'needs-review');
 assert.equal(result.observations.length,6);
 assert.ok(result.observations.every(o=>o.status==='inferred-needs-review'&&o.sourceShotId==='private-shot-A'));
 assert.deepEqual(result.observations.find(o=>o.dimension==='motion').evidence.map(f=>f.observedMs),[100,1200]);
 assert.equal(result.temporalMotionMeasured,false);
 assert.equal(result.reproducibleStyleCopyAuthorized,false);
 assert.equal(result.biometricsMeasured,false);
 assert.equal(result.knowledgePromotionAllowed,false);
 assert.equal(result.licenseVerifiedByModel,false);
 assert.equal(result.dispatchAllowed,false);
});

test('wrong timestamp, cross-cut samples, duplicate source timestamps and overlapping cut intervals are refused',()=>{
 const {config}=fixture();
 for(const edit of [
  x=>{x.frameEvidence[0].observedMs=2000;},
  x=>{x.frameEvidence[0].requestedMs=2000;},
  x=>{x.frameEvidence[0].observedMs=550;},
  x=>{x.frameEvidence[1].observedMs=100;x.frameEvidence[1].requestedMs=100;},
  x=>{x.shots[1].startMs=1999;},
  x=>{x.frameEvidence[0].sha256='not-a-digest';},
  x=>{x.frameEvidence.push({...x.frameEvidence[0],id:'too-many'});},
 ]){
  const bad=structuredClone(config);edit(bad);
  assert.throws(()=>buildFilmObservationRequest(bad),/Film observations:/);
 }
});

test('approved frame hashes bind image bytes in order; no inference on unbound, stale or forged request',()=>{
 const {config,images}=fixture(), req=buildFilmObservationRequest(config);
 assert.throws(()=>validateFilmObservations(req,empty()),/unbound/);
 assert.throws(()=>bindFilmObservationImages(structuredClone(req),images),/issued/);
 const bad=structuredClone(images);bad[0].bytes[10]=5;
 assert.throws(()=>bindFilmObservationImages(req,bad),/checksum/);
 assert.throws(()=>bindFilmObservationImages(req,[{...images[0],approved:false},images[1]]),/unapproved/);
 const reversed=images.map((x,i)=>({...x,id:'sample-'+(2-i)}));
 assert.throws(()=>bindFilmObservationImages(req,reversed),/checksum/);
 bindFilmObservationImages(req,images);
 assert.equal(validateFilmObservations(req,empty()).status,'abstained');
});

test('temporal claims require two separated, materially distinct, same-shot samples',()=>{
 for(const use of [{split:true},{duplicateBytes:true},{gapMs:50}]){
  const {config,images}=fixture(use), req=buildFilmObservationRequest(config);
  bindFilmObservationImages(req,images);
  assert.equal(req.input.shots[0].temporalEligible,false);
  const a=empty();
  a.observations.interaction.push(row('apparent-person-contact',['sample-1','sample-2']));
  assert.throws(()=>validateFilmObservations(req,a),/cross-shot|temporal/);
 }
 const {config,images}=fixture(),req=buildFilmObservationRequest(config);
 bindFilmObservationImages(req,images);
 const single=empty();single.observations.motion.push(row('angle-shift-like'));
 assert.throws(()=>validateFilmObservations(req,single),/two distinct/);
 const backward=empty();backward.observations.motion.push(row('angle-shift-like',['sample-2','sample-1']));
 assert.throws(()=>validateFilmObservations(req,backward),/temporal order/);
});
test('rejects free-form style, identity/licensing claims, duplicate/cross-shot categories and arbitrary render/tool advice',()=>{
 const {config,images}=fixture({split:true}),req=buildFilmObservationRequest(config);
 bindFilmObservationImages(req,images);
 for(const alter of [
  (x)=>{x.observations.framing.push({...row('close-like'),artist:'Known musician'});},
  (x)=>{x.observations.framing.push(row('exact frame from famous music video'));},
  (x)=>{x.observations.biometrics=[{identity:'known'}];},
  (x)=>{x.observations.license=[{license:'creative commons'}];},
  (x)=>{x.observations.motion.push(row('actual-dolly-and-85mm-lens',['sample-1','sample-2']));},
  (x)=>{x.observations.framing.push(row('wide-like'),row('close-like'));},
  (x)=>{x.observations.color.push(row('warm-dominant-like',['sample-2']));},
  (x)=>{x.observations.color.push(row('warm-dominant-like',['sample-1'],'private-shot-A'));},
  (x)=>{x.tools=['render'];},
 ]){
  const r=empty();alter(r);assert.throws(()=>validateFilmObservations(req,r),/Film observations:/);
 }
});

test('two actual decoder-bound JPEGs fit the existing provider schema without a provider request',async()=>{
 const folder=await realpath(await mkdtemp(join(tmpdir(),'film-observation-')));
 try{
  const file=join(folder,'synthetic.mp4');
  const ff=spawnSync('ffmpeg',['-nostdin','-v','error','-y','-f','lavfi','-i','testsrc2=size=96x128:rate=24:duration=2',
   '-c:v','libx264','-pix_fmt','yuv420p','-threads','1',file],{encoding:'utf8'});
  assert.equal(ff.status,0,ff.stderr);
  await chmod(file,0o600);
  const times=[250,1250];
  const proof=await collectMediaEvidence({root:folder,assets:[{id:'authorized-video',kind:'video',path:file,timestampMs:times}]});
  const asset=proof.assets[0];
  const evidence=asset.observed.frames;
  const images=await Promise.all(evidence.map(async (f,i)=>{
   const image=await getApprovedMediaFrame({root:folder,asset:{id:asset.id,path:file,kind:'video',
    expectedSha256:asset.sha256,timestampMs:f.requestedMs},evidence:asset});
   return {...image,id:'shot-thumb-'+i};
  }));
  const req=buildFilmObservationRequest({referenceId:asset.id,sourceSha256:asset.sha256,shots:[{id:'detected-shot-1',startMs:0,endMs:2000}],
   frameEvidence:evidence.map((f,i)=>({id:images[i].id,shotId:'detected-shot-1',requestedMs:f.requestedMs,observedMs:f.observedMs,sha256:sha(images[i].bytes)}))});
  const bound=bindFilmObservationImages(req,images);
  assert.ok(estimateLiveInputTokens({input:req.input,schema:req.schema,images:bound})>0);
  assert.equal(validateFilmObservations(req,empty()).status,'abstained');
  assert.equal(req.input.shots[0].temporalEligible,true);
 }finally{await rm(folder,{recursive:true,force:true});}
});
