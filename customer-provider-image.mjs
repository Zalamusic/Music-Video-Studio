import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFile,open,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {validateReferenceImage} from './customer-media-validation.mjs';
const exec=promisify(execFile);
// Bound the provider request shape and billable reference inputs. No file is written.
export async function loadProviderImage(path,{maxSide=1024,run=exec,probe,canvas,expectedSha256}={}){
 if(expectedSha256!==undefined){
  if(typeof expectedSha256!=='string'||!/^[a-f0-9]{64}$/.test(expectedSha256))throw Error('Exact provider frame digest required');
  const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  let raw;
  try{
   const st=await fd.stat();
   if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||st.size<24||st.size>8*1024*1024)throw Error('Invalid exact provider frame');
   raw=Buffer.alloc(st.size);
   const {bytesRead}=await fd.read(raw,0,raw.length,0);
   const after=await fd.stat();
   if(bytesRead!==raw.length||after.size!==st.size||after.ctimeMs!==st.ctimeMs||after.mtimeMs!==st.mtimeMs||
    createHash('sha256').update(raw).digest('hex')!==expectedSha256)throw Error('Approved ending frame changed before provider conversion');
  }finally{await fd.close();}
  const dir=await mkdtemp(join(tmpdir(),'cutloopz-verified-frame-'));
  try{
   const f=join(dir,'frame.png');
   await writeFile(f,raw,{mode:0o600,flag:'wx'});
   return await loadProviderImage(f,{maxSide,run,canvas});
  }finally{await rm(dir,{recursive:true,force:true});}
 }
 const image=probe??await validateReferenceImage(path);
 const [w,h]=canvas==='vertical'?[576,1024]:canvas==='landscape'?[1024,576]:[maxSide,maxSide];
 const filter=`scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2`+(canvas?`,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`:'')+',setsar=1';
 const source=canvas||Math.max(image.width,image.height)>maxSide
  ?(await run('ffmpeg',['-nostdin','-v','error','-xerror','-i',path,'-map','0:v:0','-map_metadata','-1','-vf',filter,'-frames:v','1','-threads','1','-f','image2pipe','-vcodec','mjpeg','pipe:1'],{encoding:'buffer',timeout:30000,maxBuffer:5*1024*1024})).stdout
  :await readFile(path);
 const png=source.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpg=source[0]===255&&source[1]===216;
 const webp=source.toString('ascii',0,4)==='RIFF'&&source.toString('ascii',8,12)==='WEBP';
 if(!png&&!jpg&&!webp)throw Error('Unsupported provider image');
 return new Blob([source],{type:png?'image/png':webp?'image/webp':'image/jpeg'});
}
