import {isSameCustomerOrigin} from './customer-request-origin.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdir,realpath,rename,writeFile,rm,stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {validateReferenceImage} from './customer-media-validation.mjs';
const exec=promisify(execFile);
export async function registerCustomerAsset({root,userId,kind,file}){
 if(!/^[\w-]{1,128}$/.test(userId||'')||!['audio','image'].includes(kind))throw Error('Invalid asset request');
 if(!path.isAbsolute(root)||await realpath(root)!==root)throw Error('Invalid root');
 const incoming=path.join(root,'incoming');
 if(path.dirname(file)!==incoming||await realpath(file)!==file)throw Error('Invalid staging file');
 const id=randomUUID();const dir=path.join(root,'approved-manifests','assets',userId);const assets=path.join(root,'customer-assets',userId);
 for(const d of [dir,assets]){await mkdir(d,{recursive:true,mode:0o700});if(await realpath(d)!==d)throw Error('Invalid asset directory');}
 const target=path.join(assets,id);const manifest=path.join(dir,id+'.json');
 try{
 if(kind==='image')await validateReferenceImage(file);
 else{const s=await stat(file);if(s.size<16||s.size>100*1024*1024)throw Error('Invalid audio size');const {stdout}=await exec('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,codec_name:stream_disposition=attached_pic','-of','json',file],{timeout:15000});const p=JSON.parse(stdout);if(!p.streams?.some(x=>x.codec_type==='audio'&&['mp3','pcm_s16le','pcm_s24le','pcm_s32le','pcm_f32le'].includes(x.codec_name))||p.streams.some(x=>x.codec_type==='video'&&x.disposition?.attached_pic!==1)||!(Number(p.format?.duration)>=10))throw Error('Invalid audio');}
 await rename(file,target);await writeFile(manifest,JSON.stringify({userId,kind,path:target}),{flag:'wx',mode:0o600});return {id,kind};
 }catch(e){await rm(target,{force:true});throw e;}
}
export async function mountCustomerAssetUpload({app,multer,authRouter,root}){
 const incoming=path.join(root,'incoming');await mkdir(incoming,{recursive:true,mode:0o700});if(await realpath(incoming)!==incoming)throw Error('Invalid staging directory');
 const upload=multer({dest:incoming,limits:{fileSize:100*1024*1024,files:1,fields:0,parts:2}}).single('file');
 app.post(['/api/customer/production/assets/:kind','/api/customer/pilot/assets/:kind'],async(req,res,next)=>{try{if(!isSameCustomerOrigin(req))return res.sendStatus(403);const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);req.assetUser=u;next();}catch{return res.sendStatus(401);}},(req,res)=>{upload(req,res,async err=>{try{if(err||!req.file)throw Error('Upload failed');res.json(await registerCustomerAsset({root,userId:req.assetUser.id,kind:req.params.kind,file:req.file.path}));}catch{res.status(400).json({error:'Asset rejected'});}finally{if(req.file)await rm(req.file.path,{force:true}).catch(()=>{});}});});
}
