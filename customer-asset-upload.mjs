import {isSameCustomerOrigin} from './customer-request-origin.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,realpath,rename,writeFile,rm,stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {validateReferenceImage} from './customer-media-validation.mjs';
const exec=promisify(execFile);
const probeAudio=async file=>JSON.parse((await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries',
 'format=duration:stream=codec_type,codec_name:stream_disposition=attached_pic','-of','json',file],{timeout:15000,maxBuffer:128000})).stdout);
async function pcmDigest(file){
 const r=await exec('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-i',file,'-map','0:a:0','-c:a','pcm_s32le',
 '-f','hash','-hash','sha256','pipe:1'],{timeout:90000,maxBuffer:4096});
 if(!/^SHA256=[a-f0-9]{64}\s*$/i.test(r.stdout))throw Error('Could not verify unchanged soundtrack');
 return r.stdout.trim();
}
async function stripEmbeddedMp3Art(file,dest,source){
 await exec('ffmpeg',['-nostdin','-v','error','-xerror','-protocol_whitelist','file,pipe','-i',file,'-map','0:a:0',
  '-map_metadata','-1','-c:a','copy','-f','mp3',dest],{timeout:30000,maxBuffer:4096});
 const p=await probeAudio(dest);
 if(p.streams?.length!==1||p.streams[0].codec_name!=='mp3'||Math.abs(Number(p.format?.duration)-Number(source.format?.duration))>.08)
  throw Error('Cover removal changed media structure');
 const [a,b]=await Promise.all([pcmDigest(file),pcmDigest(dest)]);
 if(a!==b)throw Error('Cover removal changed decoded audio');
}
export async function registerCustomerAsset({root,userId,kind,file}){
 if(!/^[\w-]{1,128}$/.test(userId||'')||!['audio','image'].includes(kind))throw Error('Invalid asset request');
 if(!path.isAbsolute(root)||await realpath(root)!==root)throw Error('Invalid root');
 const incoming=path.join(root,'incoming');
 if(path.dirname(file)!==incoming||await realpath(file)!==file)throw Error('Invalid staging file');
 const id=randomUUID();const dir=path.join(root,'approved-manifests','assets',userId);const assets=path.join(root,'customer-assets',userId);
 for(const d of [dir,assets]){await mkdir(d,{recursive:true,mode:0o700});if(await realpath(d)!==d)throw Error('Invalid asset directory');}
 const target=path.join(assets,id);const manifest=path.join(dir,id+'.json');
 let scratch;
 try{
 let saved=file;
 if(kind==='image')await validateReferenceImage(file);
 else{
  const s=await stat(file);
  if(s.size<16||s.size>100*1024*1024)throw Error('Invalid audio size');
  const p=await probeAudio(file);
  if(!p.streams?.some(x=>x.codec_type==='audio'&&['mp3','pcm_s16le','pcm_s24le','pcm_s32le','pcm_f32le'].includes(x.codec_name))||
   p.streams.some(x=>x.codec_type==='video'&&x.disposition?.attached_pic!==1)||!(Number(p.format?.duration)>=10))
   throw Error('Invalid audio');
  if(p.streams.some(x=>x.disposition?.attached_pic===1)&&p.streams.find(x=>x.codec_type==='audio')?.codec_name==='mp3'){
   // Some encoders cannot reproduce gapless metadata exactly. In that case
   // keep the original upload and use the already guarded audio-only intake
   // rather than rejecting a working upload or silently shifting the score.
   scratch=await mkdtemp(path.join(incoming,'mp3-art-'));
   const candidate=path.join(scratch,'audio.mp3');
   try{await stripEmbeddedMp3Art(file,candidate,p);saved=candidate;}catch{}
  }
 }
 await rename(saved,target);await writeFile(manifest,JSON.stringify({userId,kind,path:target}),{flag:'wx',mode:0o600});return {id,kind};
 }catch(e){await rm(target,{force:true});throw e;}finally{if(scratch)await rm(scratch,{recursive:true,force:true}).catch(()=>{});}
}
export async function mountCustomerAssetUpload({app,multer,authRouter,root}){
 const incoming=path.join(root,'incoming');await mkdir(incoming,{recursive:true,mode:0o700});if(await realpath(incoming)!==incoming)throw Error('Invalid staging directory');
 const upload=multer({dest:incoming,limits:{fileSize:100*1024*1024,files:1,fields:0,parts:2}}).single('file');
 app.post(['/api/customer/production/assets/:kind','/api/customer/pilot/assets/:kind'],async(req,res,next)=>{try{if(!isSameCustomerOrigin(req))return res.sendStatus(403);const u=await authRouter.authenticatedUser(req);if(!u?.id)return res.sendStatus(401);req.assetUser=u;next();}catch{return res.sendStatus(401);}},(req,res)=>{upload(req,res,async err=>{try{if(err||!req.file)throw Error('Upload failed');res.json(await registerCustomerAsset({root,userId:req.assetUser.id,kind:req.params.kind,file:req.file.path}));}catch{res.status(400).json({error:'Asset rejected'});}finally{if(req.file)await rm(req.file.path,{force:true}).catch(()=>{});}});});
}
