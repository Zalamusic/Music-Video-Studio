import assert from 'node:assert/strict';
import {mkdtemp,mkdir,utimes,symlink,stat,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {recoverVocalScratch} from './customer-scratch-recovery.mjs';
const root=await realpath(await mkdtemp(path.join(tmpdir(),'cl-scratch-')));
try{
 const old=new Date(Date.now()-8*86400000);
 for(const name of ['vocal-abcdef','vocal-ghijkl','continuity-abcdef','vocal-shared-upload'])await mkdir(path.join(root,name));
 for(const name of ['vocal-abcdef','continuity-abcdef','vocal-shared-upload'])await utimes(path.join(root,name),old,old);
 await symlink(path.join(root,'continuity-abcdef'),path.join(root,'vocal-zzzzzz'));
 assert.equal(await recoverVocalScratch(root),1);
 await assert.rejects(stat(path.join(root,'vocal-abcdef')),{code:'ENOENT'});
 for(const name of ['vocal-ghijkl','continuity-abcdef','vocal-shared-upload','vocal-zzzzzz'])assert.ok((await stat(path.join(root,name))).isDirectory());
 assert.equal(await recoverVocalScratch(root),0);
 console.log('7 assertions passed');
}finally{await rm(root,{recursive:true,force:true});}
