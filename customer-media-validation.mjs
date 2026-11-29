import {stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export async function validateReferenceImage(file){
 const s=await stat(file);if(!s.isFile()||s.size<16||s.size>20*1024*1024)throw Error('Invalid image size');
 const {stdout}=await exec('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height','-of','json',file],{timeout:15000});
 const v=JSON.parse(stdout).streams?.[0];if(!v||!['mjpeg','png','webp'].includes(v.codec_name)||v.width<64||v.height<64||v.width*v.height>24000000)throw Error('Invalid reference image dimensions or codec');
 await exec('ffmpeg',['-nostdin','-v','error','-xerror','-i',file,'-map','0:v:0','-frames:v','1','-f','null','-'],{timeout:30000});return v;
}
