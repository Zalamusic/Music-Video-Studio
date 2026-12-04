import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
import {validateReferenceImage} from './customer-media-validation.mjs';
const exec=promisify(execFile);
// Bound the provider request shape and billable reference inputs. No file is written.
export async function loadProviderImage(path,{maxSide=1024,run=exec,probe,canvas}={}){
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
