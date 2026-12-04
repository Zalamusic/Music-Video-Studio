import path from 'node:path';
import {mkdir,readFile,writeFile,rename,rm,realpath,stat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createGlamourMembershipStore,membershipActive,wardrobeAllowance,buildWardrobeSchedule} from './cutloopz-glamour-membership.js';
import {validateReferenceImage} from './customer-media-validation.mjs';

const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
const noCache={'Cache-Control':'private, no-store'};

export function glamourStoreFor(outputDirectory) {
 return createGlamourMembershipStore({directory:path.join(outputDirectory,'glamour-memberships')});
}
export function createGlamourWardrobe({root,outputDirectory,store=glamourStoreFor(outputDirectory)}){
 const canUse=path.isAbsolute(root||'')&&path.isAbsolute(outputDirectory||'');
 async function ownedImage(userId,id){
  if(!canUse||!valid(userId)||!valid(id))throw Error('Wardrobe asset unavailable');
  const manifest=path.join(root,'approved-manifests','assets',userId,id+'.json');
  const expected=path.join(root,'customer-assets',userId,id);
  if(await realpath(root)!==root||await realpath(manifest)!==manifest)throw Error('Wardrobe asset unavailable');
  const a=JSON.parse(await readFile(manifest,'utf8'));
  if(a.userId!==userId||a.kind!=='image'||a.path!==expected||await realpath(a.path)!==expected||!(await stat(expected)).isFile())
   throw Error('Wardrobe asset unavailable');
  return expected;
 }
 function file(userId){
  if(!valid(userId))throw Error('Invalid customer');
  return path.join(outputDirectory,'glamour-memberships','wardrobe',userId+'.json');
 }
 async function load(userId){
  try{
   const data=JSON.parse(await readFile(file(userId),'utf8'));
   if(!Array.isArray(data)||data.length>5)throw Error('Invalid wardrobe storage');
   return data;
  }catch(e){if(e.code==='ENOENT')return [];throw e;}
 }
 async function save(userId,looks) {
  const f=file(userId), dir=path.dirname(f), tmp=f+'.'+randomUUID()+'.tmp';
  await mkdir(dir,{recursive:true,mode:0o700});
  try{await writeFile(tmp,JSON.stringify(looks),{flag:'wx',mode:0o600});await rename(tmp,f);}
  finally{await rm(tmp,{force:true});}
 }
 function clean(looks){
  if(!Array.isArray(looks)||looks.length>5)throw Error('Choose up to five looks.');
  const seen=new Set();
  return looks.map(look=>{
   const label=typeof look?.label==='string'?look.label.trim():'';
   if(!valid(look?.assetId)||seen.has(look.assetId)||!label||label.length>80||/[\x00-\x1F\x7F<>]/.test(label))throw Error('Each look needs one unique photo and a label of 1–80 characters.');
   seen.add(look.assetId);
   return {assetId:look.assetId,label};
  });
 }
 return {
  canUse,ownedImage,
  async list(userId){
   const m=await store.get(userId), looks=await load(userId);
   return {looks,active:membershipActive(m),photoLimit:wardrobeAllowance(m),enabled:canUse};
  },
  async replace(userId,looks){
   if(!canUse)throw Error('Private photo storage is unavailable.');
   const next=clean(looks),prior=await load(userId);
   if(!membershipActive(await store.get(userId))&&next.some(x=>!prior.some(p=>p.assetId===x.assetId&&p.label===x.label)))
    throw Error('An active Glamour membership is required to add or edit saved looks.');
   for(const look of next)await validateReferenceImage(await ownedImage(userId,look.assetId));
   await save(userId,next);
   return next;
  },
  // Checkout calls this once. The resulting per-scene indices become part of
  // the immutable paid order, so expiry cannot invalidate an already-paid job.
  async prepare(userId,{photoIds,wardrobeAssignments,durationSeconds}){
   const membership=await store.get(userId),limit=wardrobeAllowance(membership);
   if(!Array.isArray(photoIds)||!photoIds.length||photoIds.length>6)
    throw Error('Choose one to six artist reference photos.');
   if(wardrobeAssignments==null)return null;
   if(!membershipActive(membership))throw Error('An active Glamour membership is required to assign wardrobe looks.');
   if(photoIds.length>limit)throw Error(`Glamour allows up to ${limit} total photos when assigning wardrobe looks.`);
   const n=durationSeconds/5;
   if(!Number.isInteger(n)||n<2||n>72)throw Error('Invalid wardrobe timeline.');
   if(!Array.isArray(wardrobeAssignments)||wardrobeAssignments.length!==n)throw Error('Each segment must have one wardrobe look.');
   const saved=await load(userId), labels=new Map(saved.map(l=>[l.assetId,l.label]));
   const referencePhotos=photoIds.map((id,i)=>({assetId:id,label:labels.get(id)||`Look ${i+1}`}));
   const assignments=wardrobeAssignments.map((index,i)=>{
    if(!Number.isInteger(index)||index<0||index>=photoIds.length)throw Error('Unknown wardrobe look.');
    return {segmentNumber:i+1,assetId:photoIds[index]};
   });
   const segments=Array.from({length:n},(_,i)=>({number:i+1,startSeconds:i*5,endSeconds:(i+1)*5}));
   const result=buildWardrobeSchedule({membership,referencePhotos,segments,assignments});
   return result.segments.map(({wardrobeAssetId,wardrobeLabel})=>({photoIndex:photoIds.indexOf(wardrobeAssetId),label:wardrobeLabel}));
  }
 };
}

export function mountGlamourWardrobe({app,authenticatedUser,wardrobe}){
 async function identify(req,res,mutating=false){
  res.set(noCache);
  if(mutating&&(!req.is('application/json')||req.get('sec-fetch-site')==='cross-site')){res.sendStatus(403);return null;}
  if(typeof authenticatedUser!=='function'){res.sendStatus(503);return null;}
  const user=await authenticatedUser(req);
  if(!valid(user?.id)){res.sendStatus(401);return null;}
  return user.id;
 }
 app.get('/api/glamour/wardrobe',async(req,res)=>{
  try{const id=await identify(req,res);if(id)res.json({ok:true,...await wardrobe.list(id)});}
  catch{return res.status(503).json({ok:false,error:'Wardrobe unavailable.'});}
 });
 app.put('/api/glamour/wardrobe',async(req,res)=>{
  try{const id=await identify(req,res,true);if(id)res.json({ok:true,looks:await wardrobe.replace(id,req.body?.looks)});}
  catch{return res.status(400).json({ok:false,error:'Could not save your looks. Use valid photos and check your Glamour membership.'});}
 });
}
