import {copyFile,chmod,lstat,mkdir,mkdtemp,readFile,realpath,rename,rm,stat,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {performanceMediaFingerprint,verifyVocalSampleGrid,withSeparatedVocals} from './customer-vocal-separation.mjs';
import {transcribeStem} from './intelligence/stage6-transcribe.mjs';
import {analyzeVocalStem} from './customer-vocal-intelligence.mjs';
import {getPerformanceWordTiming} from './customer-performance-word-timing.mjs';

export const maxIsolatedPerformanceSeconds=60;
const safeId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const within=(base,name)=>path.isAbsolute(base||'')&&path.isAbsolute(name||'')&&name.startsWith(base+path.sep);
const stemPath=(root,id)=>path.join(root,'customer-vocals',id,'vocals.wav');
const receiptPath=output=>path.join(path.dirname(output),'alignment.json');
const nullable=async p=>lstat(p).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
const matched=(alignment,d)=>alignment?.status==='zero-offset-verified'&&alignment.sampleCount===d*44100&&
 alignment.sampleRate===44100&&alignment.channels===2&&alignment.startSample===0&&
 alignment.verifiesLeadSingerOrPhonemeAlignment===false&&alignment.reconstructionCorrelation>=.92&&alignment.relativeReconstructionError<=.42;

async function loadReceipt(output){
 const location=receiptPath(output), stat=await nullable(location);
 if(!stat?.isFile()||stat.size<16||stat.size>4096||stat.nlink!==1||(stat.mode&0o077)!==0||
   await realpath(location)!==location)throw Error('Missing or unsafe local vocal verification receipt');
 const receipt=JSON.parse(await readFile(location,'utf8'));
 if(receipt?.version!==2||!sha(receipt.sourceFingerprint)||!sha(receipt.stemFingerprint))
  throw Error('Unsupported local vocal verification receipt');
 return receipt;
}
export function createPerformanceVocals({root,separate=withSeparatedVocals,analyze=analyzeVocalStem,transcribe=transcribeStem,wordTiming=getPerformanceWordTiming,env=process.env}={}){
 if(!path.isAbsolute(root||''))throw Error('Private vocal workspace root required');
 // One CPU separation at a time per process, never one Demucs process per shot.
 let tail=Promise.resolve();
 const prepare=async({id,songPath,durationSeconds,productionStyle,knownLyrics})=>{
  if(['story','short-film'].includes(productionStyle)||durationSeconds>maxIsolatedPerformanceSeconds)return null;
  if(!safeId(id)||!within(root,songPath)||await realpath(root)!==root||await realpath(songPath)!==songPath||
   !Number.isInteger(durationSeconds)||durationSeconds<10)throw Error('Invalid private performance audio input');
  const sourceFingerprint=await performanceMediaFingerprint(songPath),output=stemPath(root,id),dir=path.dirname(output),parent=path.dirname(dir);
  await mkdir(parent,{recursive:true,mode:0o700});
  if(await realpath(parent)!==parent||((await stat(parent)).mode&0o077)!==0)throw Error('Canonical private vocal workspace required');
  const describe=async(info,receipt)=>{
   const wordResult=receipt.alignment&&typeof wordTiming==='function'?await wordTiming({stem:output,...receipt,
    vocalActivity:info.intervals,knownLyrics,env}):null;
   return {...info,...receipt,audioPath:output,transcription:await transcribe(output),wordTiming:wordResult};
  };
  const cached=async()=>{
   const directory=await nullable(dir);
   if(!directory)return null;
   const content=await nullable(output);
   if(!directory.isDirectory()||(directory.mode&0o077)!==0||!content?.isFile()||
    (content.mode&0o077)!==0||await realpath(output)!==output)throw Error('Unsafe cached performance stem');
   const receipt=await loadReceipt(output);
   if(receipt.sourceFingerprint!==sourceFingerprint||receipt.durationSeconds!==durationSeconds||
    await performanceMediaFingerprint(output)!==receipt.stemFingerprint)throw Error('Cached performance stem changed; use a fresh approval revision');
   if(receipt.alignment!==null){
    if(!matched(receipt.alignment,durationSeconds))throw Error('Cached performance alignment receipt does not match');
    await verifyVocalSampleGrid(output,{durationSeconds,env});
   }
   return describe(await analyze(output,{durationSeconds}),receipt);
  };
  const previous=await cached();
  if(previous)return previous;
  return separate({root,songPath,durationSeconds,expectedSourceFingerprint:sourceFingerprint,env},async(stem,info)=>{
   const tmp=await mkdtemp(path.join(parent,'.vocal-pending-')),prepared=path.join(tmp,'vocals.wav');
   const alignment=matched(info?.alignment,durationSeconds)?info.alignment:null;
   try{
    await copyFile(stem,prepared,constants.COPYFILE_EXCL);await chmod(prepared,0o600);
    const stemFingerprint=await performanceMediaFingerprint(prepared);
    if((info?.stemFingerprint!==undefined&&info.stemFingerprint!==stemFingerprint)||
       (info?.sourceFingerprint!==undefined&&info.sourceFingerprint!==sourceFingerprint)||
       await performanceMediaFingerprint(songPath)!==sourceFingerprint)
     throw Error('Soundtrack or vocal stem changed during preparation');
    if(alignment)await verifyVocalSampleGrid(prepared,{durationSeconds,env});
    const receipt={version:2,sourceFingerprint,stemFingerprint,durationSeconds,alignment,model:alignment?info.model:null,privateAudioTransferred:false};
    await writeFile(receiptPath(prepared),JSON.stringify(receipt),{flag:'wx',mode:0o600});
    try{await rename(tmp,dir);}catch(e){if(['EEXIST','ENOTEMPTY'].includes(e.code))return cached();throw e;}
    return describe(info,receipt);
   }finally{await rm(tmp,{force:true,recursive:true});}
  });
 };
 return draft=>{
  const next=tail.then(()=>prepare(draft));
  tail=next.catch(()=>{});
  return next;
 };
}
export async function validatePerformanceAudio(file,{root,expectedSha256,durationSeconds,requireAligned=false,env=process.env}={}){
 if(!within(root,file)||!safeId(path.basename(path.dirname(file)))||file!==stemPath(root,path.basename(path.dirname(file)))||
  await realpath(file)!==file)throw Error('Untrusted isolated vocal media');
 const s=await stat(file);
 if(!s.isFile()||s.size<44||s.size>24*1024*1024)throw Error('Invalid isolated vocal media');
 if(requireAligned){
  if(!Number.isInteger(durationSeconds)||durationSeconds<10||durationSeconds>maxIsolatedPerformanceSeconds||!sha(expectedSha256))
   throw Error('Exact approved isolated performance duration and hash are required');
  const receipt=await loadReceipt(file);
  if(receipt.durationSeconds!==durationSeconds||receipt.stemFingerprint!==expectedSha256||
     !matched(receipt.alignment,durationSeconds)||await performanceMediaFingerprint(file)!==expectedSha256)
   throw Error('Isolated vocal media did not pass independent local alignment checks');
  await verifyVocalSampleGrid(file,{durationSeconds,env});
 }
 return file;
}
