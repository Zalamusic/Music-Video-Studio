import {copyFile,chmod,mkdir,realpath,rename,rm,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {withSeparatedVocals} from './customer-vocal-separation.mjs';
import {transcribeStem} from './intelligence/stage6-transcribe.mjs';
import {analyzeVocalStem} from './customer-vocal-intelligence.mjs';

export const maxIsolatedPerformanceSeconds=60;
const safeId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const within=(base,name)=>path.isAbsolute(name||'')&&name.startsWith(base+path.sep);
const stemPath=(root,id)=>path.join(root,'customer-vocals',id,'vocals.wav');

export function createPerformanceVocals({root,separate=withSeparatedVocals,analyze=analyzeVocalStem,transcribe=transcribeStem}={}){
 if(!path.isAbsolute(root||''))throw Error('Private vocal workspace root required');
 // One CPU separation at a time per process, never one Demucs process per shot.
 let tail=Promise.resolve();
 const prepare=async({id,songPath,durationSeconds,productionStyle})=>{
  if(productionStyle==='story'||durationSeconds>maxIsolatedPerformanceSeconds)return null;
  if(!safeId(id)||!within(root,songPath)||await realpath(songPath)!==songPath||!Number.isInteger(durationSeconds)||durationSeconds<10)throw Error('Invalid private performance audio input');
  const output=stemPath(root,id),dir=path.dirname(output);
  await mkdir(dir,{recursive:true,mode:0o700});
  if(await realpath(dir)!==dir)throw Error('Canonical vocal workspace required');
  let existing;
  try{existing=await stat(output);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(existing){
   if(!existing.isFile()||await realpath(output)!==output)throw Error('Unsafe performance stem');
   return {...await analyze(output,{durationSeconds}),audioPath:output,transcription:await transcribe(output)};
  }
  return separate({root,songPath,durationSeconds},async(stem,info)=>{
   const temp=output+'.'+randomUUID()+'.tmp';
   try{await copyFile(stem,temp);await chmod(temp,0o600);await rename(temp,output);}
   finally{await rm(temp,{force:true});}
   return {...info,audioPath:output,transcription:await transcribe(output)};
  });
 };
 return draft=>{
  const next=tail.then(()=>prepare(draft));
  tail=next.catch(()=>{});
  return next;
 };
}
export async function validatePerformanceAudio(file,{root}={}){
 if(!within(root,file)||!within(path.join(root,'customer-vocals'),file)||path.basename(file)!=='vocals.wav'||!safeId(path.basename(path.dirname(file)))||await realpath(file)!==file)
  throw Error('Untrusted isolated vocal media');
 const s=await stat(file);if(!s.isFile()||s.size<44||s.size>24*1024*1024)throw Error('Invalid isolated vocal media');
 return file;
}
