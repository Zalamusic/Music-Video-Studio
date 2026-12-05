#!/usr/bin/env node
import {mkdir,readFile,realpath,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createFalLipsyncBenchmark,quoteLipsync,advanceBenchmark,prepareBenchmarkMedia} from '../customer-lipsync-benchmark.mjs';
import {createMuseTalkLipsyncBenchmark} from '../customer-musetalk-benchmark.mjs';

function usage(){return 'node scripts/obin-lipsync-benchmark.mjs quote|prepare|advance MANIFEST.json PRIVATE_WORK_DIR [QUOTE_ID APPROVED_CENTS]';}
async function main(){
 const [command,manifestPath,working,approvedId,approvedCents,...extra]=process.argv.slice(2);
 if(!['quote','prepare','advance'].includes(command)||!manifestPath||!working||extra.length||
    (command==='advance'&&(!approvedId||!/^\d+$/.test(approvedCents||'')))||(command!=='advance'&&(approvedId||approvedCents)))throw Error(usage());
 process.umask(0o077);
 const dir=path.resolve(working);
 await mkdir(dir,{recursive:true,mode:0o700});
 if(await realpath(dir)!==dir||(await stat(dir)).mode&0o077)throw Error('Work directory must be private and canonical (chmod 700).');
 // --no-fork preserves the lock across CPU decode and provider calls. Kernel
 // releases it automatically on crash. Never delete the guard file.
 if(command!=='quote'&&process.env.OBIN_BENCHMARK_FLOCK!==dir){
  const p=spawnSync('flock',['--no-fork','--nonblock',path.join(dir,'benchmark.guard'),process.execPath,fileURLToPath(import.meta.url),...process.argv.slice(2)],{
   env:{...process.env,OBIN_BENCHMARK_FLOCK:dir},stdio:'inherit'
  });
  if(p.error)throw Error('OS flock is required.');
  process.exitCode=p.status??1;return;
 }
 const manifest=await realpath(manifestPath);
 if((await stat(manifest)).size>16384)throw Error('Manifest too large.');
 const spec=JSON.parse(await readFile(manifest,'utf8'));
 if(typeof spec.video!=='string'||typeof spec.vocals!=='string'||spec.ownedMedia!==true||spec.approvedLeadVocalStem!==true)
  throw Error('Owner must confirm media rights and an aligned lead-only vocal stem.');
 const media={video:path.resolve(path.dirname(manifest),spec.video),vocals:path.resolve(path.dirname(manifest),spec.vocals),segments:spec.segments,provider:spec.provider,deadlineSeconds:spec.deadlineSeconds};
 const quote=await quoteLipsync({...media,workDir:dir});
 if(command==='quote'){console.log(JSON.stringify(quote,null,2));return;}
 const tasks=await prepareBenchmarkMedia({...media,dir,quote});
 if(command==='prepare'){
  for(const [i,r] of quote.ranges.entries())await tasks.prepare(i,r);
  console.log(JSON.stringify({quoteId:quote.quoteId,estimatedUSD:quote.dollars,status:'local-media-prepared',providerSubmitted:false}));return;
 }
 if(quote.quoteId!==approvedId||quote.estimatedCents!==Number(approvedCents))throw Error('Approved ID and exact estimate no longer match. Read the current quote before approving.');
 if(spec.approvedPrivateProviderUpload!==true)throw Error('Private media leaves this machine. Confirm this explicitly in the manifest.');
 let transport;
 if(quote.provider==='musetalk-1.5'){
  transport=createMuseTalkLipsyncBenchmark({token:process.env.REPLICATE_API_TOKEN,deadlineSeconds:quote.deadlineSeconds,
   maxRateUSD:spec.verifiedReplicateUSDPerComputeSecond,termsReviewed:spec.replicateResearchTermsReviewed===true});
 }else{
  if(!process.env.FAL_KEY)throw Error('FAL_KEY is required for this explicitly approved action.');
  const {createClient}=await import('@fal-ai/client');
  transport=createFalLipsyncBenchmark({apiKey:process.env.FAL_KEY,fal:createClient({credentials:process.env.FAL_KEY})});
 }
 const state=await advanceBenchmark({dir,quote,approval:{quoteId:approvedId,maximumCents:Number(approvedCents),approvePaidMedia:true},transport,...tasks});
 console.log(JSON.stringify(state,null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
