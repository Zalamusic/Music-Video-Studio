import path from 'node:path';
import {realpath,mkdtemp,rename,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {validateReferenceImage} from './customer-media-validation.mjs';
const exec=promisify(execFile);
// Extract a real preceding shot's frame, never synthesize or auto-approve it.
export async function extractContinuityFrame({root,source,orderId,sceneIndex,sourceSceneIndex,sourceOrderId,approved}={}){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(orderId||'')||sourceOrderId!==orderId||approved!==true||!Number.isInteger(sceneIndex)||sceneIndex<1||sourceSceneIndex!==sceneIndex-1)throw Error('Approved preceding shot required');
 const base=await realpath(root), file=await realpath(source);
 if(!file.startsWith(base+path.sep))throw Error('Source outside private storage');
 const dir=await mkdtemp(path.join(base,'continuity-'));
 try{
 const tmp=path.join(dir,'frame.jpg');
 const {stdout}=await exec('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=duration','-of','json',file],{timeout:15000});
 const duration=Number(JSON.parse(stdout).streams?.[0]?.duration);
 if(!Number.isFinite(duration)||duration<0.5)throw Error('Invalid source duration');
 await exec('ffmpeg',['-nostdin','-v','error','-xerror','-ss',String(Math.max(0,duration-0.15)),'-i',file,'-map','0:v:0','-frames:v','1','-q:v','2',tmp],{timeout:30000});
 await validateReferenceImage(tmp);
 const dest=path.join(dir,`scene-${sceneIndex}.jpg`);await rename(tmp,dest);
 return {path:dest,orderId,sceneIndex,sourceSceneIndex,approved:false,reviewRequired:true};
 }catch(e){await rm(dir,{recursive:true,force:true});throw e;}
}
