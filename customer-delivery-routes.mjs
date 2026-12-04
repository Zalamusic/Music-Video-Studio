import {customerDelivery} from './customer-assembly.mjs';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
export function mountCustomerDelivery(app,{orders,root,authenticate}){
 if(!path.isAbsolute(root)||typeof authenticate!=='function')throw Error('Invalid delivery configuration');
 for(const mode of ['play','download'])app.get(`/api/customer/videos/:id/${mode}`,authenticate,async(req,res)=>{
 let file;try{const v=await customerDelivery({orders,user:req.user,id:req.params.id,root});file=await fs.open(v.path,'r');const s=await file.stat();if(!s.isFile()||s.size<1||Date.now()-s.mtimeMs>=7*86400000)throw Error('Unavailable');
 res.set({'Cache-Control':'private, no-store','Content-Type':'video/mp4','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff','Content-Disposition':`${mode==='download'?'attachment':'inline'}; filename="CutLoopz.mp4"`});
 let start=0,end=s.size-1;const range=req.headers.range;if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(m&&(m[1]||m[2])){if(!m[1])start=Math.max(0,s.size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}}if(!m||(!m[1]&&!m[2])||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=s.size){res.set('Content-Range',`bytes */${s.size}`);return res.status(416).end();}res.status(206).set('Content-Range',`bytes ${start}-${end}/${s.size}`);}
 res.set('Content-Length',String(end-start+1));if(req.method==='HEAD')return res.end();await pipeline(file.createReadStream({start,end,autoClose:false}),res);
 }catch{if(!res.headersSent)res.status(404).end();else res.destroy();}finally{await file?.close().catch(()=>{});}
 });
}
export async function cleanupExpiredVideos({orders,root,now=Date.now()}){
 if(!path.isAbsolute(root))throw Error('Absolute root required');let removed=0;for(const o of orders.delivered()){if(!/^[-a-f0-9]{36}$/.test(o.jobId))continue;const p=path.join(root,o.jobId,'final.mp4');if(o.deliveryPath!==p)continue;try{if(await fs.realpath(p)!==p)continue;const s=await fs.stat(p);if(s.isFile()&&now-s.mtimeMs>=7*86400000){await fs.unlink(p);removed++;}}catch(e){if(e.code!=='ENOENT')throw e;}}
 return removed;
}
