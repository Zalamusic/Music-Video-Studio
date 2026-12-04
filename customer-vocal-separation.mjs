import {transcribeStem} from './intelligence/stage6-transcribe.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {analyzeVocalStem} from './customer-vocal-intelligence.mjs';
const exec=promisify(execFile);
// Opt-in local Demucs. No full-mix fallback or automatic singing approval.
export async function withSeparatedVocals({root,songPath,durationSeconds,run=exec},consume){
 if(!path.isAbsolute(root)||!path.isAbsolute(songPath)||!Number.isFinite(durationSeconds)||durationSeconds<1||durationSeconds>360||typeof consume!=='function')throw Error('Invalid local stem preparation');
 const work=await mkdtemp(path.join(root,'vocal-'));
 try{
 const input=path.join(work,'song.wav');
 await run('ffmpeg',['-nostdin','-v','error','-i',songPath,'-map','0:a:0','-vn','-t',String(durationSeconds),'-ac','2','-ar','44100',input],{timeout:60000});
 await run('demucs',['-n','htdemucs','--two-stems','vocals','-d','cpu','-o',work,input],{timeout:900000,maxBuffer:1048576,env:{...process.env,OMP_NUM_THREADS:'2',MKL_NUM_THREADS:'2'}});
 const stem=path.join(work,'htdemucs','song','vocals.wav');
 if(!(await stat(stem)).isFile())throw Error('Missing vocal stem');
 const analysis=await analyzeVocalStem(stem,{durationSeconds});
 return await consume(stem,analysis);
 }finally{await rm(work,{recursive:true,force:true});}
}

export async function separateAndAnalyze(options){
 return withSeparatedVocals(options,async(stem,analysis)=>({...analysis,transcription:await transcribeStem(stem)}));
}
