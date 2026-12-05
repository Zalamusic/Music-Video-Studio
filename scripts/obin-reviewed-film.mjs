// Local operator import of an explicitly reviewed production. No provider,
// network, shared promotion, or simulated correction option.
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,realpath} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {createOcme} from '../intelligence/ocme.mjs';
const run=promisify(execFile);
const [flag,filename,packetName]=process.argv.slice(2);
const root=process.env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT,tenant=process.env.CUTLOOPZ_OWNER_USER_ID;
if(flag!=='--import-reviewed-film'||!filename||!packetName||process.argv.length!==5||
 !root||!path.isAbsolute(root)||await realpath(root)!==root||((await lstat(root)).mode&0o077)!==0||!tenant)
 throw Error('Use a private owner-configured OCME root: node scripts/obin-reviewed-film.mjs --import-reviewed-film FILM.mp4 REVIEW.json');
const movie=path.resolve(filename),packet=path.resolve(packetName);
for(const [file,min,max] of [[movie,100,300*1024*1024],[packet,2,8192]]){
 const s=await lstat(file);
 if(await realpath(file)!==file||!s.isFile()||s.nlink!==1||s.size<min||s.size>max)
  throw Error('Local canonical review inputs required');
}
const hash=createHash('sha256');for await(const part of createReadStream(movie))hash.update(part);
const digest=hash.digest('hex');
const {stdout}=await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=duration','-of','json',movie],
 {maxBuffer:8192,timeout:15000});
const ms=Math.round(Number(JSON.parse(stdout).streams?.[0]?.duration)*1000);
const reviewed=JSON.parse(await readFile(packet,'utf8'));
if(reviewed.assetDigest!==digest||reviewed.durationMs!==ms)throw Error('Review does not bind the supplied exact film');
const token=Symbol('explicit-local-operator-review');
const ocme=createOcme({root,mode:'shadow',authorizeFilmIncident:(cap,r)=>cap===token&&r.command==='record-incident'&&r.tenant===tenant&&r.assetDigest===digest});
const {status,sharedPromotion}=ocme.recordFilmIncident({...reviewed,tenant},token);
console.log(JSON.stringify({status,sharedPromotion}));
