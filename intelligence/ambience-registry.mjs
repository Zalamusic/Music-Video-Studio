import {readFile,realpath} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
// Approval and provider registration are explicit, separate from file integrity.
export async function loadAmbienceRegistry(root, registrations={}) {
 const base=await realpath(root);
 const catalog=JSON.parse(await readFile(resolve(base,'ambience-assets/catalog.json'),'utf8'));
 const seen=new Set();
 return Promise.all(catalog.map(async a=>{
  if(!a.id||seen.has(a.id))throw Error('Duplicate or missing asset ID');seen.add(a.id);
  const file=await realpath(resolve(base,a.file));
  if(!file.startsWith(base+sep))throw Error('Asset outside library');
  const bytes=await readFile(file);
  if(createHash('sha256').update(bytes).digest('hex')!==a.sha256)throw Error('Asset integrity mismatch: '+a.id);
  const r=Object.hasOwn(registrations,a.id)?registrations[a.id]:null;
  let url;try{url=new URL(r?.imageUrl)}catch{}
  const eligible=r?.sha256===a.sha256&&r?.visualApproved===true&&r?.rightsVerified===true&&r?.peopleFree===true&&url?.protocol==='https:'&&!url.username&&!url.password&&(url.hostname==='fal.media'||url.hostname.endsWith('.fal.media'));
  return {...a,approved:!!eligible,rightsVerified:!!eligible,peopleFree:a.peopleFree===true&&r?.peopleFree===true,imageUrl:eligible?url.href:undefined,reviewStatus:eligible?'registered':'pending production approval'};
 }));
}
