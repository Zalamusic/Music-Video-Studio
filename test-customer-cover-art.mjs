import test from 'node:test';
import assert from 'node:assert/strict';
import {registerCustomerAsset} from './customer-asset-upload.mjs';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import os from 'node:os';
import path from 'node:path';
const exec=promisify(execFile),cmd=(bin,args)=>exec(bin,args,{timeout:18000});
const artwork=async file=>JSON.parse((await cmd('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type:stream_disposition=attached_pic','-of','json',file])).stdout).streams;
const decoded=async file=>(await cmd('ffmpeg',['-nostdin','-v','error','-i',file,'-map','0:a:0','-c:a','pcm_s32le','-f','hash','-hash','sha256','pipe:1'])).stdout.trim();
test('upload strips ordinary embedded MP3 cover art and preserves exact decoded timing/payload',async()=>{
 const root=await mkdtemp(path.join(os.tmpdir(),'cutloopz-art-removal-'));
 try{
  const incoming=path.join(root,'incoming');await mkdir(incoming,{mode:0o700});
  const x=path.join(incoming,'cover.mp3'),jpg=path.join(root,'cover.jpg'),plain=path.join(root,'plain.mp3');
  await cmd('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','sine=f=135:r=44100:d=12','-c:a','libmp3lame',plain]);
  await cmd('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=c=navy:s=120x120','-frames:v','1','-threads','1',jpg]);
  await cmd('ffmpeg',['-nostdin','-v','error','-i',plain,'-i',jpg,'-map','0:a:0','-map','1:v:0','-c','copy','-disposition:v','attached_pic',x]);
  assert.equal((await artwork(x)).filter(s=>s.disposition?.attached_pic).length,1);
  const old=await decoded(x);
  const item=await registerCustomerAsset({root,userId:'local-artist',kind:'audio',file:x});
  const saved=path.join(root,'customer-assets','local-artist',item.id);
  assert.equal((await artwork(saved)).length,1);
  assert.equal(await decoded(saved),old);
 }finally{await rm(root,{recursive:true,force:true});}
});
