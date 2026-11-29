import assert from 'node:assert/strict';import {mkdtemp,rm,symlink} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';import {createMediaIntake} from './customer-media-intake.mjs';
const root=await mkdtemp(path.join(tmpdir(),'intake-'));try{
const song=path.join(root,'song.wav'),pic=path.join(root,'pic.png');
execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=16',song]);execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=red:s=128x128','-frames:v','1','-threads','1',pic]);
await symlink('/etc/passwd',path.join(root,'escape'));
const assets={song:{userId:'u',kind:'audio',path:song},pic:{userId:'u',kind:'image',path:pic},other:{userId:'v',kind:'image',path:pic},escape:{userId:'u',kind:'image',path:path.join(root,'escape')}};
const intake=createMediaIntake({root,resolveOwnedAsset:async(_,id)=>assets[id]});const user={id:'u'},body={songId:'song',photoIds:['pic'],durationSeconds:15,audioRightsConfirmed:true};
assert.equal((await intake(user,body)).photoPath,pic);
for(const patch of [{audioRightsConfirmed:false},{photoIds:[]},{photoIds:['pic','pic']},{photoIds:['other']},{photoIds:['escape']},{durationSeconds:20},{songId:'/etc/passwd'},{format:'bad'},{photoIds:['song']}])await assert.rejects(intake(user,{...body,...patch}));
await assert.rejects(intake({},body));console.log('11/11 intake assertions passed');
}finally{await rm(root,{recursive:true,force:true});}
