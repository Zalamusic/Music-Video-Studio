import path from 'node:path';
import {lstat,realpath,readFile} from 'node:fs/promises';
import {compareLipSyncEvidence} from '../intelligence/oacaa/lipsync-evidence.mjs';

try{
 const p=process.argv[2];
 if(process.argv.length!==3||!p||!path.isAbsolute(p)||await realpath(p)!==p)throw Error('Use one canonical private local manifest.');
 const st=await lstat(p);
 if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||st.size>8192)throw Error('Unsafe local manifest.');
 const input=JSON.parse(await readFile(p,'utf8'));
 if(input.root!==path.dirname(p))throw Error('Keep the manifest at the approved private root.');
 console.log(JSON.stringify(await compareLipSyncEvidence(input),null,2));
}catch(e){console.error(e?.message?.startsWith('Lip-sync evidence:')?e.message:'Invalid or unavailable private comparison manifest.');process.exitCode=1;}
