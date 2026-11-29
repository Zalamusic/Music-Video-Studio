import {readFile,mkdir,realpath,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createFramePreparation} from './customer-frame-preparation.mjs';
const key=x=>{if(typeof x!=='string'||!/^[\w-]{1,128}$/.test(x))throw Error('Invalid identifier');return x;};
function url(x){const u=new URL(x);if(u.protocol!=='https:'||!/(^|\.)fal\.media$/.test(u.hostname)||u.username||u.password||u.port)throw Error('Untrusted image URL');return u.href;}
// Explicitly configured fal image-edit endpoint; never silently select a paid model.
export function createFalFrameProvider({fal,endpoint,fetchImpl=fetch}){
 if(!/^fal-ai\/[\w/-]+$/.test(endpoint||'')||!fal?.storage||!fal?.subscribe)throw Error('Image endpoint configuration required');
 return async({prompt,referencePaths,format})=>{
 const image_urls=await Promise.all(referencePaths.map(async p=>{const b=await readFile(p);const type=b[0]===255?'image/jpeg':b[0]===137?'image/png':'image/webp';return url(await fal.storage.upload(new Blob([b],{type})));}));
 const result=await fal.subscribe(endpoint,{input:{prompt:prompt+' Single photorealistic starting frame, preserve artist identity, visible unobstructed mouth.',image_urls,aspect_ratio:format==='vertical'?'9:16':'16:9',num_images:1}});
 const r=await fetchImpl(url(result.data?.images?.[0]?.url),{redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok||!r.body)throw Error('Image download failed');
 const chunks=[];let size=0;for await(const chunk of r.body){size+=chunk.length;if(size>20*1024*1024)throw Error('Image too large');chunks.push(chunk);}return Buffer.concat(chunks);
 };
}
export function mountFrameProvider({app,authRouter,root,fal,env=process.env}){
 app.get('/api/customer/pilot/assets/image/:id',async(req,res)=>{try{const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);const owner=key(u.id),p=path.join(root,'approved-manifests','assets',owner,key(req.params.id)+'.json');if(await realpath(p)!==p)throw Error();const a=JSON.parse(await readFile(p));if(a.userId!==owner||a.kind!=='image'||path.dirname(a.path)!==path.join(root,'customer-assets',owner)||await realpath(a.path)!==a.path)throw Error();const b=await readFile(a.path);res.set('Cache-Control','private, no-store').type(b[0]===255?'image/jpeg':b[0]===137?'image/png':'image/webp').send(b);}catch{res.sendStatus(404);}});
 app.post('/api/customer/pilot/drafts/:id/generate-frames',async(req,res)=>{try{const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);if(env.CUTLOOPZ_FRAME_GENERATION_ENABLED!=='true'||env.ENABLE_PAID_GENERATION!=='true'||!env.FAL_KEY)return res.status(503).json({error:'Frame generation disabled'});const count=req.body?.authorizedFrameCount,price=Number(env.CUTLOOPZ_FRAME_PRICE_USD),budget=Number(env.CUTLOOPZ_FRAME_BUDGET_USD);if(req.body?.paidFramesConfirmed!==true||!Number.isInteger(count)||count<1||!Number.isFinite(price)||price<=0||!Number.isFinite(budget)||count*price>budget||!Number.isFinite(req.body.maxCostUSD)||req.body.maxCostUSD<count*price)return res.sendStatus(400);
 const dir=path.join(root,'frame-generation-locks',key(u.id));await mkdir(dir,{recursive:true,mode:0o700});if(await realpath(dir)!==dir)throw Error();const lock=path.join(dir,key(req.params.id)+'.json');const provider=createFalFrameProvider({fal,endpoint:env.CUTLOOPZ_FRAME_ENDPOINT});let started=false;const prepare=createFramePreparation({root,generateFrame:async args=>{if(!started){await writeFile(lock,JSON.stringify({narrativeId:req.body.narrativeId,count}),{flag:'wx',mode:0o600});started=true;}return provider(args);}});const result=await prepare(u,req.params.id,req.body);res.json(result);
 }catch{res.status(400).json({error:'Frame preparation failed; reconcile any provider charges before retrying.'});}});
}
