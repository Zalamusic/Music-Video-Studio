// Receipt-bound, private ending-frame handoff for the existing Kling adapter.
// No provider transport and no automatic approval. Prepare yields no file path.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {chmod,lstat,mkdir,mkdtemp,open,realpath,rename,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {fingerprint,sha256,stageId,supportedKeys} from './intelligence/oacaa/canonical.mjs';
import {requireVariableRenderSnapshot} from './customer-variable-production.mjs';

const run=promisify(execFile);
const maxVideo=120*1024*1024,maxImage=20*1024*1024,maxGrantMs=86400000;
const sourceReceipt=x=>typeof x==='string'&&/^(minimax:max:|kling:|ltx:)[A-Za-z0-9_-]{1,160}$/.test(x);
const safe=(x,s)=>{if(!x)throw Error('OBIN continuity frame: '+s);};
const absent=e=>{if(e.code!=='ENOENT')throw e;return null;};
const exists=e=>{if(e.code!=='EEXIST')throw e;};
const exact=(o,keys)=>supportedKeys(o,keys)&&Object.keys(o).length===keys.length;
const statKeys=['dev','ino','size','nlink','mtimeNs','ctimeNs'];
const pngMagic=Buffer.from([137,80,78,71,13,10,26,10]);
const grantKeys=['approved','independentEndingFrameReview','privateDisclosureApproved','provider','candidateDigest','expiresAt'];
async function privateDir(root,parts){
 let dir=root;
 for(const part of ['.',...parts]){
  dir=path.resolve(dir,part);
  if(part!=='.')await mkdir(dir,{mode:0o700}).catch(exists);
  const st=await lstat(dir);
  safe(st.isDirectory()&&(st.mode&0o077)===0&&await realpath(dir)===dir,'unsafe directory');
 }
 return dir;
}
async function checked(file,max,kind='hash',copyTo){
 safe(await realpath(file)===file,'noncanonical evidence file');
 const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 let copy;
 try{
  const st=await f.stat({bigint:true});
  safe(st.isFile()&&st.nlink===1n&&(st.mode&0o077n)===0n&&st.size>0n&&st.size<=BigInt(max),'unsafe evidence file');
  let out;
  if(kind==='json'){
   const bytes=Buffer.alloc(max+1),{bytesRead}=await f.read(bytes,0,max+1,0);
   safe(bytesRead<=max&&BigInt(bytesRead)===st.size,'metadata changed during read');
   out=JSON.parse(bytes.subarray(0,bytesRead).toString('utf8'));
  }
  else{
   if(kind==='png'){
    const header=Buffer.alloc(24);
    const {bytesRead}=await f.read(header,0,24,0);
    safe(bytesRead===24&&header.subarray(0,8).equals(pngMagic)&&header.subarray(12,16).toString()==='IHDR'&&
     header.readUInt32BE(16)>=64&&header.readUInt32BE(16)<=4096&&header.readUInt32BE(20)>=64&&header.readUInt32BE(20)<=4096,
     'invalid extracted still');
   }
   if(copyTo)copy=await open(copyTo,'wx',0o600);
   const hash=createHash('sha256');
   for await(const bytes of f.createReadStream({start:0,autoClose:false})){
    hash.update(bytes);
    if(copy){
     let offset=0;
     while(offset<bytes.length){const {bytesWritten}=await copy.write(bytes,offset,bytes.length-offset);safe(bytesWritten>0,'incomplete source snapshot');offset+=bytesWritten;}
    }
   }
   if(copy)await copy.sync();
   out=hash.digest('hex');
  }
  const now=await f.stat({bigint:true}), atPath=await lstat(file,{bigint:true});
  safe(statKeys.every(k=>st[k]===now[k]&&st[k]===atPath[k]),'media changed during attestation');
  return out;
 }finally{await copy?.close();await f.close();}
}
async function sync(file,flags){
 const f=await open(file,flags|constants.O_NOFOLLOW);
 try{await f.sync();}finally{await f.close();}
}
function scope(root,input){
 const {job,previousFile,previousAssetDigest,targetShotNumber}=input??{};
 safe(stageId(job?.id)&&stageId(job?.variableOrder?.id)&&stageId(job?.variableOrder?.userId)&&sha256(previousAssetDigest)&&
  Number.isSafeInteger(targetShotNumber)&&targetShotNumber>=2&&targetShotNumber<=72,'unbound project or edge');
 const snap=requireVariableRenderSnapshot(job.oacaaVariable);
 const target=snap.shots[targetShotNumber-1],previous=snap.shots[targetShotNumber-2];
 const previousClip=job.clips?.[targetShotNumber-2],targetClip=job.clips?.[targetShotNumber-1];
 safe(target?.engine==='kling'&&target.singing===false&&target.frame!==null&&target.continuity?.mode==='continue'&&
  target.continuity.previousSceneId===previous?.id&&previous.exit==='cut'&&target.entry==='cut'&&target.startMs===previous.endMs&&
  targetClip?.number===targetShotNumber&&targetClip.engine==='kling'&&targetClip.variableRenderKey===target.renderKey&&
  targetClip.status==='created'&&!targetClip.pilotId&&previousClip?.number===targetShotNumber-1&&previousClip.status==='ready'&&
  previousClip.variableRenderKey===previous.renderKey&&sourceReceipt(previousClip.pilotId)&&
  previousClip.startSeconds*1000===previous.startMs&&previousClip.durationSeconds*1000===previous.sourceMs&&
  targetClip.startSeconds*1000===target.startMs&&targetClip.durationSeconds*1000===target.sourceMs,
  'requires a new supported Kling continuation from the exact ready preceding shot');
 const prior={jobId:job.id,orderId:job.variableOrder.id,reviewDigest:snap.reviewDigest,shot:targetShotNumber-1,
  renderKey:previous.renderKey,receipt:previousClip.pilotId};
 const retained=path.join(root,'oacaa-variable-footage',job.id,fingerprint(prior),'render.mp4');
 safe(previousFile===retained,'previous footage must be the receipt-bound retained clip');
 const binding={version:1,kind:'obin-variable-kling-ending-frame',tenantId:job.variableOrder.userId,jobId:job.id,orderId:job.variableOrder.id,
  snapshotDigest:snap.reviewDigest,revisionId:snap.preparationId,previousShotNumber:targetShotNumber-1,previousShotId:previous.id,
  previousRenderKey:previous.renderKey,previousReceipt:previousClip.pilotId,previousAssetDigest,
  previousDurationMs:previous.sourceMs,targetShotNumber,targetShotId:target.id,targetRenderKey:target.renderKey,
  targetStartReferenceDigest:snap.mediaProof.references[target.frame],engine:'kling',provider:'fal'};
 safe(sha256(binding.targetStartReferenceDigest),'no approved target identity reference');
 return {binding,retained,scopeDigest:fingerprint(binding)};
}
function micros(x){
 if(typeof x!=='string'||!/^[-+]?\d{1,6}(?:\.\d{1,6})?$/.test(x))return null;
 const n=Math.round(Number(x)*1e6);return Number.isSafeInteger(n)?n:null;
}
async function decodeFinal(source,output,spanMs){
 const bounded={maxBuffer:512*1024,timeout:15000};
 const {stdout}=await run('ffprobe',['-v','error','-protocol_whitelist','file','-f','mov','-select_streams','v:0','-show_frames',
  '-show_entries','frame=best_effort_timestamp_time','-of','json',source],bounded);
 const frames=JSON.parse(stdout).frames;
 safe(Array.isArray(frames)&&frames.length>=2&&frames.length<=3000,'insufficient bounded visual frames');
 const pts=frames.map(f=>micros(f.best_effort_timestamp_time));
 safe(pts.every((p,i)=>p!==null&&(i===0||p>pts[i-1])),'ambiguous frame clock');
 const start=pts[0],end=start+spanMs*1000;
 const ordinal=pts.findLastIndex(n=>n<end);
 safe(ordinal>=1&&end-pts[ordinal]<=150000,'no ending frame near the approved endpoint');
 await run('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file','-f','mov','-threads','1','-i',source,
  '-map','0:v:0','-an','-sn','-dn','-vf',`select=eq(n\\,${ordinal})`,'-frames:v','1','-threads:v','1','-pix_fmt','rgb24','-c:v','png',output],
  {timeout:20000,maxBuffer:128*1024});
 await chmod(output,0o600);
 return {previousVideoPtsUs:pts[ordinal],previousRelativeUs:pts[ordinal]-start,previousFrameOrdinal:ordinal};
}
export function createVariableContinuityFrames({root,authorize,clock=Date.now}={}){
 safe(path.isAbsolute(root||'')&&path.resolve(root)===root&&typeof clock==='function'&&
  (authorize===undefined||typeof authorize==='function'),'trusted private runtime required');
 async function locate(input){
  const spec=scope(root,input);
  const parent=await privateDir(root,['oacaa-continuity-start-frames',spec.binding.jobId]);
  const folder=path.join(parent,spec.scopeDigest);
  return {...spec,parent,folder,frame:path.join(folder,'ending.png'),metadata:path.join(folder,'candidate.json')};
 }
 async function read(s){
  const data=await checked(s.metadata,8192,'json').catch(absent);
  if(!data)return null;
  const {candidateDigest,...body}=data;
  const keys=['binding','previousVideoPtsUs','previousRelativeUs','previousFrameOrdinal','frameDigest'];
  safe(exact(body,keys)&&fingerprint(body.binding)===s.scopeDigest&&sha256(candidateDigest)&&fingerprint(body)===candidateDigest&&
   Number.isSafeInteger(body.previousVideoPtsUs)&&Number.isSafeInteger(body.previousRelativeUs)&&body.previousRelativeUs>0&&
   s.binding.previousDurationMs*1000-body.previousRelativeUs>0&&s.binding.previousDurationMs*1000-body.previousRelativeUs<=150000&&
   Number.isSafeInteger(body.previousFrameOrdinal)&&body.previousFrameOrdinal>0&&sha256(body.frameDigest)&&
   await checked(s.frame,maxImage,'png')===body.frameDigest,'stored candidate was altered');
  return data;
 }
 async function prepare(input){
  const s=await locate(input);
  const known=await read(s);
  if(known){
   safe(await checked(s.retained,maxVideo)===s.binding.previousAssetDigest,'stored candidate source changed');
   return known;
  }
  const tmp=await mkdtemp(path.join(s.parent,'extract-'));
  try{
   const source=path.join(tmp,'source.mp4'),frame=path.join(tmp,'ending.png'),metadata=path.join(tmp,'candidate.json');
   safe(await checked(s.retained,maxVideo,'hash',source)===s.binding.previousAssetDigest,'previous footage differs from approved receipt digest');
   const timing=await decodeFinal(source,frame,s.binding.previousDurationMs);
   const frameDigest=await checked(frame,maxImage,'png');
   safe(await checked(s.retained,maxVideo)===s.binding.previousAssetDigest,'retained footage changed during decode');
   const body={binding:s.binding,...timing,frameDigest};
   const data={...body,candidateDigest:fingerprint(body)};
   const f=await open(metadata,'wx',0o600);
   try{await f.writeFile(JSON.stringify(data));await f.sync();}finally{await f.close();}
   await rm(source);
   await sync(frame,constants.O_RDONLY);
   await sync(tmp,constants.O_RDONLY|constants.O_DIRECTORY);
   try{await rename(tmp,s.folder);}catch(e){if(!['EEXIST','ENOTEMPTY'].includes(e.code))throw e;}
   await sync(s.parent,constants.O_RDONLY|constants.O_DIRECTORY);
  }finally{await rm(tmp,{recursive:true,force:true});}
  const result=await read(s);
  safe(result,'candidate did not persist');
  return result;
 }
 async function resolve(input,grantHandle){
  safe(typeof authorize==='function'&&grantHandle!==undefined&&grantHandle!==null,'trusted approval is not configured');
  const s=await locate(input);
  const data=await read(s);
  safe(data&&await checked(s.retained,maxVideo)===s.binding.previousAssetDigest,'prepared candidate and exact source required');
  const grant=await authorize(grantHandle,structuredClone(data));
  const now=clock();
  safe(Number.isSafeInteger(now)&&exact(grant,grantKeys)&&grant.approved===true&&grant.independentEndingFrameReview===true&&
   grant.privateDisclosureApproved===true&&grant.provider==='fal'&&grant.candidateDigest===data.candidateDigest&&
   Number.isSafeInteger(grant.expiresAt)&&grant.expiresAt>now&&grant.expiresAt-now<=maxGrantMs,'explicit exact frame review and disclosure approval required');
  const saved=await read(s);
  safe(saved?.candidateDigest===data.candidateDigest&&await checked(s.retained,maxVideo)===s.binding.previousAssetDigest&&
   grant.expiresAt>clock(),'frame or approval changed before handoff');
  return {path:s.frame,candidateDigest:data.candidateDigest,frameDigest:data.frameDigest,previousRelativeUs:data.previousRelativeUs,
   source:'approved-observed-ending-frame'};
 }
 return Object.freeze({prepare,resolve});
}
