#!/usr/bin/env node
import {copyFile,constants,mkdir,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {withSeparatedVocals} from '../customer-vocal-separation.mjs';

process.umask(0o077);
async function main(){
 const [input,seconds,out,...extra]=process.argv.slice(2);
 const n=Number(seconds);
 if(!input||!out||extra.length||!Number.isFinite(n)||n<1||n>16)
  throw Error('Usage: node scripts/obin-lipsync-isolate.mjs ORIGINAL_MEDIA DURATION_SECONDS PRIVATE_DIR');
 const songPath=await realpath(input);
 const root=path.resolve(out);
 await mkdir(root,{recursive:true,mode:0o700});
 if(await realpath(root)!==root||((await stat(root)).mode&0o077)!==0)throw Error('Use a canonical private directory (chmod 700).');
 await withSeparatedVocals({root,songPath,durationSeconds:n},async(stem,activity)=>{
  const output=path.join(root,'vocals.wav');
  await copyFile(stem,output,constants.COPYFILE_EXCL);
  console.log(JSON.stringify({output,activity,vocalStemReviewed:false,providerSubmitted:false},null,2));
 });
}
main().catch(()=>{console.error('Local vocal extraction failed. Check Demucs/FFmpeg, input duration and available CPU memory; no generation request was submitted.');process.exitCode=1;});
