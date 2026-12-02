import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
export async function analyzeStage6Audio(songPath){
 if(process.env.CUTLOOPZ_LIBROSA_ENABLED!=='true')return {status:'DISABLED'};
 try{
 const {stdout}=await run(process.env.CUTLOOPZ_PYTHON||'python3',[fileURLToPath(new URL('./stage6-audio.py',import.meta.url)),songPath],{timeout:120000,maxBuffer:1024*1024,env:{...process.env,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'1',NUMBA_NUM_THREADS:'1'}});
 const data=JSON.parse(stdout);
 if(!Number.isFinite(data.tempoBpm)||!Array.isArray(data.beatSeconds)||!Array.isArray(data.energySegments))throw Error('Invalid audio analysis');
 return {status:'AVAILABLE',...data};
 }catch{return {status:'UNAVAILABLE'};}
}
