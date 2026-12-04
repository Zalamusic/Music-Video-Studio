import path from 'node:path';
import {realpath,stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {validateReferenceImage} from './customer-media-validation.mjs';
const exec=promisify(execFile);
export function createMediaIntake({root,resolveOwnedAsset,checkPhoto=()=>{}}={}){
 if(!path.isAbsolute(root||'')||typeof resolveOwnedAsset!=='function'||typeof checkPhoto!=='function')throw Error('Trusted asset resolver required');
 async function asset(user,id,kind){
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw Error('Invalid asset ID');
  const a=await resolveOwnedAsset(user.id,id);
  if(!a||a.userId!==user.id||a.kind!==kind)throw Error('Asset unavailable');
  const base=await realpath(root),file=await realpath(a.path);
  if(!file.startsWith(base+path.sep))throw Error('Asset outside private storage');
  if(!(await stat(file)).isFile())throw Error('Invalid asset');return file;
 }
 return async function intake(user,body){
  if(!user?.id||!body||body.audioRightsConfirmed!==true)throw Error('Authentication and audio rights required');
  const {songId,photoIds,durationSeconds,format='landscape'}=body;
  if(!Array.isArray(photoIds)||photoIds.length<1||photoIds.length>6||new Set(photoIds).size!==photoIds.length)throw Error('One to six unique references required');
  if(!Number.isInteger(durationSeconds)||durationSeconds<10||durationSeconds>360||durationSeconds%5||!['landscape','vertical'].includes(format))throw Error('Invalid production format');
  const songPath=await asset(user,songId,'audio');const s=await stat(songPath);if(s.size>100*1024*1024||s.size<16)throw Error('Invalid audio size');
  const {stdout}=await exec('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,codec_name:stream_disposition=attached_pic','-of','json',songPath],{timeout:15000});
  const probe=JSON.parse(stdout);if(!probe.streams?.some(x=>x.codec_type==='audio'&&['mp3','pcm_s16le','pcm_s24le','pcm_s32le','pcm_f32le'].includes(x.codec_name))||probe.streams.some(x=>x.codec_type==='video'&&x.disposition?.attached_pic!==1)||!Number.isFinite(Number(probe.format?.duration))||Number(probe.format.duration)<durationSeconds)throw Error('Invalid or short soundtrack');
  await exec('ffmpeg',['-nostdin','-v','error','-xerror','-i',songPath,'-map','0:a:0','-t',String(durationSeconds),'-f','null','-'],{timeout:60000});
  const photoPaths=[];for(const id of photoIds){const p=await asset(user,id,'image');checkPhoto(await validateReferenceImage(p));photoPaths.push(p);}
  return {songPath,photoPaths,photoPath:photoPaths[0],durationSeconds,format,artistName:String(body.artistName||'').slice(0,80),creativeDirection:String(body.creativeDirection||'').slice(0,6000)};
 };
}
