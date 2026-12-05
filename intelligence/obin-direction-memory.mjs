// Reviewed practice is not footage analysis, training data, or text instructions.
// Only enum-backed preferences reach the director. Keep source media and PII out.
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import path from 'node:path';

const flags = Object.freeze([
 'avoidApproachReset','preferSingleLeadPlate','requireDistinctBackgroundActions','motivateReactionShots','choreographInteraction'
]);
const builtIn = Object.freeze([
 {id:'cutloopz-owner-baddie-15s-v1',verifiedBy:'owner-review',genres:[],
  enabled:flags.slice(0,3)},
 {id:'cutloopz-owner-baddie-15s-v2',verifiedBy:'owner-review',genres:[],
  enabled:['motivateReactionShots','choreographInteraction']}
]);
const genreWords = s => new Set(String(s||'').toLowerCase().replace(/r\s*&\s*b|rhythm and blues/g,'rnb')
 .replace(/hip[ -]+hop/g,'hiphop').match(/[a-z0-9]+/g)||[]);
const evidenceId = s => typeof s==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(s);

export function selectDirectionMemory(genre, reviewed=[]) {
 const active=new Set(), evidence=new Set(), words=genreWords(genre);
 for(const item of [...builtIn,...(Array.isArray(reviewed)?reviewed.slice(0,256):[])]) {
  if(!item||!evidenceId(item.id)||item.verifiedBy!=='owner-review'||!Array.isArray(item.genres)
   ||item.genres.length>8||item.genres.some(g=>typeof g!=='string'||g.length>80)||!Array.isArray(item.enabled)
   ||item.enabled.length>flags.length||item.enabled.some(f=>!flags.includes(f)))continue;
  const matches=item.genres.length===0||item.genres.some(g=>{
   const t=[...genreWords(g)];return t.length>0&&t.every(w=>words.has(w));
  });
  if(!matches)continue;
  for(const f of item.enabled)active.add(f);
  if(item.enabled.length)evidence.add(item.id);
 }
 return Object.freeze({...Object.fromEntries(flags.map(f=>[f,active.has(f)])),evidenceIds:Object.freeze([...evidence].slice(0,12))});
}

// Only well-known server-owned basenames are used by callers.
export async function loadReviewJson(root,basename) {
 if(!root||!['obin-direction-feedback.json','obin-provider-reviews.json'].includes(basename))return null;
 let handle;
 try {
  handle=await open(path.resolve(root,basename),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const file=await handle.stat();
  if(!file.isFile()||file.size>65536)return null;
  const buffer=Buffer.alloc(file.size+1);
  const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
  if(bytesRead!==file.size)return null;
  const data=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'));
  return data?.version===1?data.reviewed:null;
 } catch {return null;}
 finally {await handle?.close().catch(()=>{});}
}
export async function loadDirectionMemory(genre,root=process.env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT) {
 return selectDirectionMemory(genre,await loadReviewJson(root,'obin-direction-feedback.json'));
}
