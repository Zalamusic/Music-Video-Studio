import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const exec=promisify(execFile);
export async function transcribeStem(stem,{run=exec}={}){
 if(process.env.CUTLOOPZ_TRANSCRIPTION_ENABLED!=='true'||!process.env.CUTLOOPZ_WHISPER_MODEL)return null;
 try{
 const {stdout}=await run(process.env.CUTLOOPZ_PYTHON||'python3',[fileURLToPath(new URL('./stage6-transcribe.py',import.meta.url)),stem,process.env.CUTLOOPZ_WHISPER_MODEL],{timeout:180000,maxBuffer:262144});
 const data=JSON.parse(stdout);return typeof data.text==='string'?data.text.trim().slice(0,12000)||null:null;
 }catch{return null;}
}
