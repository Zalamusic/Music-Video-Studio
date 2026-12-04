import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,utimes,rm,stat,symlink,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {customerDelivery} from './customer-assembly.mjs';
import {cleanupExpiredVideos} from './customer-delivery-routes.mjs';
const root=await realpath(await mkdtemp(path.join(tmpdir(),'retention-')));
try{
 const now=Date.now(), day=86400000, rows=[];
 for(const [i,age] of [[1,7*day-1000],[2,7*day],[3,8*day]]){
 const jobId=`12345678-1234-1234-1234-123456789ab${i}`,dir=path.join(root,jobId),deliveryPath=path.join(dir,'final.mp4');await mkdir(dir);await writeFile(deliveryPath,'fixture');await utimes(deliveryPath,new Date(now-age),new Date(now-age));rows.push({id:String(i),jobId,deliveryPath,userId:'artist'});}
 const side=o=>path.join(path.dirname(o.deliveryPath),'production-quality.json');
 await writeFile(side(rows[0]),'report');
 await writeFile(side(rows[1]),'report'); // Newer mtime must not outlive its expired video.
 const outside=path.join(root,'keep.txt');await writeFile(outside,'never unlink targets');
 await symlink(outside,side(rows[2]));
 const orphanJob='12345678-1234-1234-1234-123456789ab4',orphanDir=path.join(root,orphanJob);
 await mkdir(orphanDir);rows.push({id:'orphan',jobId:orphanJob,deliveryPath:path.join(orphanDir,'final.mp4'),userId:'artist'});
 await writeFile(side(rows[3]),'old orphan');await utimes(side(rows[3]),new Date(now-8*day),new Date(now-8*day));
 const orders={get:id=>rows.find(o=>o.id===id),delivered:()=>rows};
 const get=(id,userId='artist')=>customerDelivery({orders,user:{id:userId},id,root,now});
 assert.equal((await get('1')).size,7);await assert.rejects(get('2'));await assert.rejects(get('1','other'));
 assert.equal(await cleanupExpiredVideos({orders,root,now}),2);await stat(rows[0].deliveryPath);await assert.rejects(stat(rows[1].deliveryPath),{code:'ENOENT'});await stat(side(rows[0]));await stat(outside);
 for(const o of rows.slice(1))await assert.rejects(stat(side(o)),{code:'ENOENT'});
 assert.equal(await cleanupExpiredVideos({orders,root,now}),0);
 console.log('Retention boundary, ownership and idempotency: passed');
}finally{await rm(root,{recursive:true,force:true});}
