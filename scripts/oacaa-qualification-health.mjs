import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {openLiveBudget} from '../intelligence/oacaa/live-budget.mjs';
import {liveReasoningConfig,publicReasoningStatus} from '../intelligence/oacaa/live-coordinator.mjs';
const env=process.env;
try{
 if(!/^v22\./.test(process.version)||env.CUTLOOPZ_OACAA_QUALIFICATION_SERVICE!=='true')throw Error('Enable only as the independent Node 22 qualification service');
 for(const cmd of ['ffmpeg','ffprobe']){
  const check=spawnSync(cmd,['-protocols'],{encoding:'utf8',timeout:7000,maxBuffer:32768});
  if(check.status!==0||!/^\s*fd\s*$/m.test(check.stdout))throw Error('FFmpeg/FFprobe with local fd support are required');
 }
 const py=env.OBIN_MUSIC_PYTHON??'python3';
 if(spawnSync(py,['-c','import numpy; print(numpy.__version__)'],{encoding:'utf8',timeout:8000}).status!==0)throw Error('The installed CPU audio runtime is incomplete');
 const ledger=openLiveBudget(env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT);
 ledger.close();
 const health=publicReasoningStatus(liveReasoningConfig(env));
 console.log(JSON.stringify({event:'oacaa-qualification-ready',mode:'private-shell-operations-only',needConfiguration:Boolean(health.missing.length),generationEnabled:false}));
 if(process.argv.includes('--check'))process.exit(0);
 const port=Number(env.PORT??3000);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid health port');
 const server=createServer((req,res)=>{
  res.setHeader('content-type','application/json; charset=utf-8');
  res.setHeader('cache-control','no-store');
  if(req.method==='GET'&&req.url==='/healthz')res.end('{"status":"ok","mode":"qualification-only","paidGeneration":false}');
  else {res.statusCode=404;res.end('{"status":"not-found"}');}
 });
 server.listen(port,'0.0.0.0');
 for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>server.close(()=>process.exit(0)));
}catch(e){console.error('OACAA qualification startup refused: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,185));process.exitCode=1;}
