// Private owner-approved footage preservation for controlled local qualification.
// This vault neither approves a correction nor has provider, payment or publish authority.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {chmod,link,lstat,mkdir,mkdtemp,open,readFile,realpath,rename,rm} from 'node:fs/promises';
import path from 'node:path';
import {canonicalJson,fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';

const limit=128*1024*1024, totalLimit=768*1024*1024, maxShots=72;
const nameOK=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9_.-]{0,119}\.(?:mp4|wav|flac|m4a|mp3|ogg)$/i.test(s);
const allowed=new Set(['renderKey','generatorPrompt','boardInputRevision']);
const untrusted=(msg)=>{throw Error('OACAA protected baseline: '+msg);};
const fitScope=s=>supportedKeys(s,['tenantId','projectId','baselineVersion'])&&[s.tenantId,s.projectId,s.baselineVersion].every(stageId);
const exactKeys=(o,keys)=>supportedKeys(o,keys)&&Object.keys(o).length===keys.length;
const fresh=(t)=>Number.isSafeInteger(t)&&t>0;
const projected=(x,exclude)=>Object.fromEntries(Object.entries(x).filter(([k])=>!exclude.has(k)));
const exists=async file=>lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
const fingerprintSafe=(x)=>fingerprint(x??null);
async function privateFolder(file,{create=false}={}){
 if(create)await mkdir(file,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
 const st=await lstat(file);
 if(!st.isDirectory()||(st.mode&0o077)!==0||await realpath(file)!==file)untrusted('private canonical folders required');
 return file;
}
async function fileHandle(file){
 if(await realpath(file)!==file)untrusted('canonical files only');
 const h=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const z=await h.stat();
  if(!z.isFile()||z.nlink!==1||!z.size||z.size>limit)untrusted('unsafe or oversized media');
  return {h,z};
 }catch(e){await h.close();throw e;}
}
async function fsyncFile(dir){
 const h=await open(dir,constants.O_RDONLY);
 try{await h.sync();}finally{await h.close();}
}
async function hashOrCopy(source,expected,dest){
 const {h,z}=await fileHandle(source);let out;
 try{
  if(dest)out=await open(dest,'wx',0o600);
  const hsh=createHash('sha256'),buf=Buffer.allocUnsafe(128*1024);
  for(let pos=0;pos<z.size;){
   const {bytesRead:n}=await h.read(buf,0,Math.min(z.size-pos,buf.length),pos);
   if(!n)untrusted('source changed while reading');
   hsh.update(buf.subarray(0,n));
   if(out){
    for(let from=0;from<n;){const {bytesWritten:b}=await out.write(buf,from,n-from,pos+from);if(!b)untrusted('could not preserve bytes');from+=b;}
   }
   pos+=n;
  }
  const end=await h.stat();
  if(end.size!==z.size||end.ctimeMs!==z.ctimeMs||hsh.digest('hex')!==expected)untrusted('media hash changed after approval');
  if(out)await out.sync();
  return z.size;
 }finally{try{await out?.close();}finally{await h.close();}}
}
const verifyContract=t=>{
 if(t?.kind!=='oacaa-variable-timeline'||t.productionCalls!==0||t.sendAllowed!==false||!sha256(t.contractFingerprint)||!Array.isArray(t.shots)||
  !t.shots.length||t.shots.length>maxShots||t.shots.some(s=>!stageId(s?.id)||!sha256(s.renderKey))||
  new Set(t.shots.map(s=>s.id)).size!==t.shots.length)untrusted('valid private variable timeline required');
 const {contractFingerprint,...body}=t;
 if(fingerprint(body)!==contractFingerprint)untrusted('timeline fingerprint invalid');
};
const safeName=(root,file)=>{
 if(typeof file!=='string')untrusted('missing media path');
 const source=path.resolve(root,file),name=path.basename(source);
 if((file!==source&&file!==name)||path.dirname(source)!==root||!nameOK(name))untrusted('existing direct private media only');
 return {source,name};
};
function localBindings(root,prepared,input){
 const ex=prepared?.executive,t=ex?.contract,media=prepared?.mediaEvidence,review=prepared?.footageReview;
 verifyContract(t);
 if(prepared.paidGenerationAllowed!==false||prepared.qualificationOnly!==true||ex.stagingOnly!==true||ex.dispatchAllowed!==false||
  !sha256(prepared.approvalDigest)||!sha256(ex.checkpoint?.revisionDigest)||review?.status==='blocked'||
  review?.timelineFingerprint!==t.contractFingerprint||media?.externalCalls!==0||!Array.isArray(media.assets)||
  !Array.isArray(input?.observedShots)||!Array.isArray(input?.assets)||input.observedShots.length>maxShots)
  untrusted('existing local footprint review required');
 const scoreRow=media.assets.find(a=>a.id==='score'&&a.kind==='audio');
 const scoreInfo=safeName(root,input.planning?.order?.plan?.songPath);
 if(!sha256(scoreRow?.sha256))untrusted('original soundtrack evidence missing');
 const clips=new Map();
 for(const b of input.observedShots){
  if(!exactKeys(b,['shotId','assetId','expectedSha256'])||!t.shots.some(s=>s.id===b.shotId)||clips.has(b.shotId)||!sha256(b.expectedSha256)||
   !media.assets.some(a=>a.id===b.assetId&&a.kind==='video'&&a.sha256===b.expectedSha256))untrusted('clip binding did not reach local review');
  const spec=input.assets.find(a=>a.id===b.assetId&&a.kind==='video');
  const info=safeName(root,spec?.path);
  if(!info.name.endsWith('.mp4'))untrusted('approved clip must be MP4');
  clips.set(b.shotId,{...info,sha256:b.expectedSha256});
 }
 const plan=ex.preview;
 if(!Array.isArray(plan?.plan?.scenes)||!Array.isArray(plan?.visual?.board)||plan.plan.scenes.length!==t.shots.length||
  plan.visual.board.length!==t.shots.length||typeof plan.plan.creativeBrief!=='string'||
  !Array.isArray(plan.planningInput?.references))untrusted('visual approval scope missing');
 const projectLock=fingerprint({brief:plan.plan.creativeBrief,format:t.format,durationMs:t.durationMs,soundtrack:t.soundtrack,
   score:scoreRow.sha256,references:plan.planningInput.references,privateMediaDigest:plan.planningInput?.music?.privateMediaDigest??null,inserts:t.inserts});
 const shots=t.shots.map((s,i)=>{
  const a=plan.plan.scenes[i],b=plan.visual.board[i];
  if(a?.id!==s.id||b?.id!==s.id||b.inputRevision!==s.boardInputRevision)untrusted('visual revision does not match shot');
  const direction=projected(a,new Set(['enginePrompt','objective','executionNotes']));
  const board=projected(b,new Set(['inputRevision','objective','reviewedMemory']));
  return {id:s.id,renderKey:s.renderKey,cont:s.continuityFromShotId,all:fingerprint([s,a,projected(b,new Set(['reviewedMemory']))]),
   hard:fingerprint([projected(s,allowed),direction,board]),isBoardLocked:b.protectedFromSuggestedChange===true};
 });
 return {score:{...scoreInfo,sha256:scoreRow.sha256},projectLock,revisionDigest:ex.checkpoint.revisionDigest,timelineFingerprint:t.contractFingerprint,
  clips,shots,approvalDigest:prepared.approvalDigest};
}

export async function openProtectedFootageBaseline({root,authorize,clock=Date.now}={}){
 if(!path.isAbsolute(root??'')||path.resolve(root)!==root||typeof authorize!=='function'||typeof clock!=='function')untrusted('private scope and existing trusted operator authority required');
 await privateFolder(root);
 const scoped=async(scope,create)=>{
  if(!fitScope(scope))untrusted('invalid exact scope');
  let current=root;
  for(const dir of ['oacaa-approved-footage',scope.tenantId,scope.projectId])current=await privateFolder(path.join(current,dir),{create});
  return {parent:current,folder:path.join(current,scope.baselineVersion)};
 };
 async function read(scope,expected){
  if(!sha256(expected))untrusted('exact baseline fingerprint required');
  const {folder}=await scoped(scope,false);await privateFolder(folder);
  const file=path.join(folder,'manifest.json'),state=await lstat(file);
  if(!state.isFile()||state.nlink!==1||(state.mode&0o077)!==0||state.size>200000||await realpath(file)!==file)
   untrusted('unsafe baseline manifest');
  const m=JSON.parse(await readFile(file,'utf8'));
  if(m.version!==1||fingerprint(m)!==expected||fingerprint(m.scope)!==fingerprint(scope))
   untrusted('baseline scope or fingerprint does not match');
  return {m,folder};
 }
 async function approved(approvalHandle,request){
  const approval=await authorize(approvalHandle,Object.freeze(structuredClone(request))),now=clock();
  if(!stageId(approval?.actorId)||approval?.actionDigest!==fingerprint(request)||approval?.authorized!==true||
    !fresh(now)||!fresh(approval.expiresAt)||now>=approval.expiresAt||approval.expiresAt-now>86400000)untrusted('exact operator approval required');
  return {actorId:approval.actorId,now,expiresAt:approval.expiresAt};
 }
 async function capture({scope,prepared,input,protectedShotIds,approvalHandle}={}){
  const v=localBindings(root,prepared,input);
  if(!Array.isArray(protectedShotIds)||!protectedShotIds.length||protectedShotIds.length>maxShots||
   new Set(protectedShotIds).size!==protectedShotIds.length||protectedShotIds.some(id=>!v.clips.has(id))||
   v.shots.some(s=>s.isBoardLocked&&!protectedShotIds.includes(s.id)))
   untrusted('choose exact independently reviewed protected assets, including all board locks');
  const locked=v.shots.filter(s=>protectedShotIds.includes(s.id)).map(s=>({shotId:s.id,sha256:v.clips.get(s.id).sha256}));
  const request={action:'capture',scope,approvalDigest:v.approvalDigest,revisionDigest:v.revisionDigest,protectedClips:locked};
  const a=await approved(approvalHandle,request),{folder,parent}=await scoped(scope,true);
  if(await exists(folder))untrusted('baseline version already exists; use a new version');
  const tmp=await mkdtemp(path.join(parent,'.pending-'));
  try{
   const scoreName='score'+path.extname(v.score.name);
   // Check aggregate size before allocating any data and again after every copied file.
   const sources=[v.score,...locked.map(c=>v.clips.get(c.shotId))];
   let total=0;
   for(const media of sources){
    const {h,z}=await fileHandle(media.source);await h.close();
    total+=z.size;
    if(total>totalLimit)untrusted('snapshot exceeds private storage bound');
   }
   total=await hashOrCopy(v.score.source,v.score.sha256,path.join(tmp,scoreName));
   for(const {shotId,sha256:digest} of locked){
    total+=await hashOrCopy(v.clips.get(shotId).source,digest,path.join(tmp,'shot-'+shotId+'.mp4'));
    if(total>totalLimit)untrusted('snapshot exceeds private storage bound');
   }
   const m={version:1,scope,createdAt:a.now,actorId:a.actorId,revisionDigest:v.revisionDigest,timelineFingerprint:v.timelineFingerprint,
    projectLock:v.projectLock,score:{name:scoreName,sha256:v.score.sha256},shots:v.shots,protected:locked};
   const file=await open(path.join(tmp,'manifest.json'),'wx',0o600);
   try{await file.writeFile(canonicalJson(m));await file.sync();}finally{await file.close();}
   await fsyncFile(tmp);
   if(clock()>=a.expiresAt)untrusted('operator approval expired during preservation');
   // A nonempty published revision cannot be overwritten by rename. No partial
   // manifest is ever returned as a recovery version.
   await rename(tmp,folder);
   await fsyncFile(parent);
   return {baselineDigest:fingerprint(m),version:scope.baselineVersion,protectedShotIds:locked.map(a=>a.shotId),productionCalls:0};
  }finally{await rm(tmp,{recursive:true,force:true});}
 }
 async function checkCorrection({scope,baselineDigest,prepared,input,targetShotIds}={}){
  const {m,folder}=await read(scope,baselineDigest),v=localBindings(root,prepared,input);
  if(!Array.isArray(targetShotIds)||targetShotIds.length>maxShots||new Set(targetShotIds).size!==targetShotIds.length||
   targetShotIds.some(id=>!v.shots.some(s=>s.id===id)||m.protected.some(c=>c.shotId===id)))
   untrusted('protected shots cannot be correction targets');
  if(m.projectLock!==v.projectLock||m.shots.length!==v.shots.length)
   untrusted('brief, score, references or timeline changed');
  for(const [i,s] of v.shots.entries()){
   const old=m.shots[i];
   if(old.id!==s.id||old.hard!==s.hard||(!targetShotIds.includes(s.id)&&s.all!==old.all))
    untrusted('a non-target shot or a locked production decision changed');
  }
  // Recheck both original approval assets and the actual current edit inputs.
  await hashOrCopy(path.join(folder,m.score.name),m.score.sha256);
  await hashOrCopy(v.score.source,m.score.sha256);
  for(const {shotId,sha256:digest} of m.protected){
   const actual=v.clips.get(shotId);
   if(actual?.sha256!==digest)untrusted('protected footage not bound to the candidate timeline');
   await hashOrCopy(path.join(folder,'shot-'+shotId+'.mp4'),digest);
   await hashOrCopy(actual.source,digest);
  }
  return {status:'protected-footage-preserved',baselineDigest,protectedShotIds:m.protected.map(c=>c.shotId),
   targets:[...targetShotIds],productionCalls:0,authorizesRerender:false,creativeQualityVerified:false};
 }
 async function restore({scope,baselineDigest,approvalHandle}={}){
  const {m,folder}=await read(scope,baselineDigest),a=await approved(approvalHandle,{action:'restore',scope,baselineDigest});
  const target=await mkdtemp(path.join(root,'.oacaa-restored-'));
  try{
   await chmod(target,0o700);
   await hashOrCopy(path.join(folder,m.score.name),m.score.sha256,path.join(target,m.score.name));
   for(const c of m.protected){
    const name='shot-'+c.shotId+'.mp4';
    await hashOrCopy(path.join(folder,name),c.sha256,path.join(target,name));
   }
   if(clock()>=a.expiresAt)untrusted('operator approval expired during recovery');
   await fsyncFile(target);
   return {status:'restored-to-private-review',root:target,score:m.score.name,
    clips:m.protected.map(c=>({shotId:c.shotId,name:'shot-'+c.shotId+'.mp4'})),productionCalls:0,published:false};
  }catch(e){await rm(target,{recursive:true,force:true});throw e;}
 }
 return Object.freeze({capture,checkCorrection,restore});
}

/** Stage exact reviewed inputs for one edit, so changing an original path after
 * footage review cannot replace what FFmpeg decodes. Source copies are never
 * exposed to a renderer or made public, and the result cannot replace a cut. */
export async function withAttestedEditorInputs({root,prepared,input,output},assemble){
 if(typeof assemble!=='function'||!path.isAbsolute(root??'')||path.resolve(root)!==root||
   typeof output!=='string'||!nameOK(output)||!output.endsWith('.mp4'))untrusted('valid private editor and output required');
 await privateFolder(root);
 const v=localBindings(root,prepared,input);
 if(v.clips.size!==v.shots.length)untrusted('all local editor clips need an exact bound hash');
 const final=path.join(root,output);
 if(await exists(final))throw Error('Output already exists');
 const scratch=await mkdtemp(path.join(root,'.oacaa-attested-edit-'));
 try{
  let size=0;
  const staged=new Map(),score='reviewed-score'+path.extname(v.score.name);
  const sources=[v.score,...v.clips.values()];
  let predicted=0;
  for(const m of sources){
   const {h,z}=await fileHandle(m.source);await h.close();
   predicted+=z.size;
   if(predicted>totalLimit)untrusted('editor inputs exceed private storage bound');
  }
  size=await hashOrCopy(v.score.source,v.score.sha256,path.join(scratch,score));
  for(const [i,[shot,m]] of [...v.clips].entries()){
   const name='reviewed-clip-'+i+'.mp4';
   size+=await hashOrCopy(m.source,m.sha256,path.join(scratch,name));
   if(size>totalLimit)untrusted('editor inputs exceed private storage bound');
   staged.set(shot,name);
  }
  const stagedOutput='private-attested-result.mp4';
  const result=await assemble({root:scratch,clips:Object.fromEntries(staged),soundtrack:score,output:stagedOutput});
  const file=path.join(scratch,stagedOutput),info=await lstat(file);
  if(!info.isFile()||info.nlink!==1||await realpath(file)!==file)untrusted('editor output not a regular local artifact');
  await chmod(file,0o600);
  await fsyncFile(file);
  try{await link(file,final);}catch(e){if(e.code==='EEXIST')throw Error('Output already exists');throw e;}
  await fsyncFile(root);
  return {...result,output,editorInputsByteVerified:true};
 }finally{await rm(scratch,{recursive:true,force:true});}
}
