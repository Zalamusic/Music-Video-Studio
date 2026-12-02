import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
export async function classifyGenre(path){
 if(!process.env.CUTLOOPZ_GENRE_MODEL_PATH)return {status:'DISABLED',candidates:[]};
 try{
 const {stdout}=await run(process.env.CUTLOOPZ_PYTHON||'python3',[fileURLToPath(new URL('./stage6-genre.py',import.meta.url)),path],{timeout:120000,maxBuffer:65536,env:{...process.env,OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',HF_HUB_OFFLINE:'1'}});
 const candidates=JSON.parse(stdout);
 if(!Array.isArray(candidates)||!candidates.length||candidates.length>3||candidates.some(c=>typeof c.label!=='string'||c.label.length>100||!Number.isFinite(c.score)||c.score<0||c.score>1))throw Error('Invalid classification');
 return {status:'AVAILABLE',candidates};
 }catch{return {status:'UNAVAILABLE',candidates:[]};}
}
