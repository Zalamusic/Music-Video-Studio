import {createHash} from 'node:crypto';

// Picture scheduling and QA only. No provider transport, command runner,
// media download, paid call, or production dispatch interface.
const ID=/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/;
const MAX_SHOTS=72, MAX_MS=360000;
const isId=x=>typeof x==='string'&&ID.test(x);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const ms=(x,lo=0,hi=MAX_MS)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const fail=s=>{throw Error('OACAA timeline: '+s);};
const keys=(o,names)=>obj(o)&&Object.keys(o).length===names.length&&names.every(n=>Object.hasOwn(o,n));
const same=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const overlap=(a,b)=>a.startMs<b.endMs&&b.startMs<a.endMs;
const hash=/^[a-f0-9]{64}$/;
const digest=x=>createHash('sha256').update(JSON.stringify(x,(_,v)=>obj(v)?
 Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex');
const freeze=x=>{if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;};
const engineMs=(e,d)=>e==='minimax'?ms(d,2000,10000)&&d%1000===0:e==='kling'?d===5000:e==='ltx'?ms(d,2000,10000):false;

function editorial(clip,edit,prev){
 const {transition,durationMs:d}=edit??{},t=clip.startMs;
 if(edit?.atMs!==t)fail('editorial cue displaced from approved cut');
 if(transition==='cut'&&d===0)return {type:'cut',atMs:t,pictureOnly:true};
 if(!['match-cut','fade','dissolve'].includes(transition)||!ms(d,1,2000)||!prev||
   d*2>Math.min(clip.endMs-clip.startMs,prev.endMs-prev.startMs))fail('invalid editorial transition');
 if(transition==='match-cut')return {type:'match-cut',atMs:t,reviewToleranceMs:d,pictureOnly:true};
 // Before-cut effects use existing picture handles without advancing any vocals.
 if(prev.lipSync!=='none'||clip.lipSync!=='none')fail('transition crosses protected singing');
 if(transition==='fade')return {type:'fade-out',atMs:t,startMs:t-d,endMs:t,pictureOnly:true};
 if(clip.trimInMs<d)fail('dissolve needs an approved incoming picture handle');
 return {type:'dissolve',atMs:t,startMs:t-d,endMs:t,incomingSourceStartMs:clip.trimInMs-d,pictureOnly:true};
}

/** Compile validated visual/score data into a private offline contract.
 * options.sourceByShot = { [id]: {sourceMs, trimInMs} } (optional picture handles).
 * options.inserts = [{id, shotId, startMs, endMs, referenceId}] (approved stills, picture only).
 */
export function compileTimeline(visualResult,options={}){
 const packet=visualResult?.planningInput,scenes=visualResult?.plan?.scenes,locked=packet?.scenes,
  board=visualResult?.visual?.board,score=packet?.music,brief=packet?.creativeBrief;
 if(visualResult?.dispatchAllowed!==false||visualResult?.previewOnly!==true||!Array.isArray(scenes)||!scenes.length||
   scenes.length>MAX_SHOTS||locked?.length!==scenes.length||board?.length!==scenes.length||!Array.isArray(board)||!Array.isArray(locked)||
   !ms(score?.durationMs,10000,MAX_MS)||visualResult.plan.creativeBrief!==brief||typeof brief!=='string'||!brief.trim()||brief.length>4000||
   !['vertical','landscape'].includes(packet.format))fail('validated visual preview and original score are required');
 if(!obj(options)||Object.keys(options).some(x=>!['sourceByShot','inserts'].includes(x)))fail('unexpected timeline options');
 const supplied=options.sourceByShot??{},inserts=options.inserts??[];
 if(!obj(supplied)||Object.keys(supplied).length>scenes.length||!Array.isArray(inserts)||inserts.length>MAX_SHOTS)fail('invalid timeline options');
 const shotIds=Array.from(scenes,x=>x?.id);
 if(new Set(shotIds).size!==shotIds.length||shotIds.some(x=>!isId(x))||Object.keys(supplied).some(x=>!shotIds.includes(x)))fail('invalid shot identities');
 if(!Array.isArray(packet.references)||!packet.references.length||packet.references.length>12||[...packet.references].some(r=>!isId(r?.id)))fail('invalid approved reference inventory');
 const references=new Set(packet.references.map(x=>x.id));
 const rhythm=[score.beatsMs,score.downbeatsMs,score.onsetsMs].map(a=>Array.isArray(a)?a.slice(0,4800):[]);
 const cues=rhythm.flat().filter(c=>ms(c,1,score.durationMs-1));
 let at=0,prev=null;
 const shots=scenes.map((s,i)=>{
  const lock=locked[i],b=board[i],sLen=s.endMs-s.startMs,engine=s.generator,refs=s.continuity?.referenceIds,frame=lock?.firstFrameReferenceId??null;
  if(!b||!lock||![b,lock].every(x=>x.id===s.id&&x.startMs===s.startMs&&x.endMs===s.endMs)||
    !ms(s.startMs)||!ms(s.endMs,at+1,score.durationMs)||s.startMs!==at||engine!==lock.policy?.generator||!engineMs(engine,sLen)||
    typeof s.enginePrompt!=='string'||!s.enginePrompt.startsWith(brief+'\n\n')||s.enginePrompt.length>5000)fail('visual, timing, route or prompt lock violated');
  if(!same(refs,lock.policy.referenceIds)||!same(refs,b.referenceIds)||!refs.length||refs.length>12||
     new Set(refs).size!==refs.length||refs.some(x=>!isId(x)||!references.has(x))||b.approvedOpeningFrameId!==frame||
     (frame!==null&&!refs.includes(frame))||(engine==='kling'&&frame===null))fail('approved identity or opening frame changed');
  const mode=s.continuity?.mode,expectedPrev=mode==='continue'?prev?.id:null;
  if(!['opening','continue','cut','approved-change'].includes(mode)||(i===0)!==(mode==='opening')||
     mode!==lock.policy.continuityMode||s.continuity.fromSceneId!==expectedPrev||b.dependsOnShotId!==expectedPrev)
   fail('opening or continuity edge changed');
  const singing=s.singing===true;
  if(typeof s.singing!=='boolean'||s.singing!==lock.singing||!isId(s.sectionId)||s.sectionId!==lock.sectionId||
    !['high','medium','low','unknown'].includes(s.energy)||s.energy!==lock.energy||
    !['present','absent','unknown'].includes(s.vocalActivity)||s.vocalActivity!==lock.vocalActivity||
    s.lipSync!==b.lipSync||s.lipSync!==(singing?'isolated-vocal':'none')||
    s.edit?.transition!==lock.policy.editTransition||s.edit?.durationMs!==lock.policy.editDurationMs||
    b.transition?.transition!==s.edit?.transition||b.transition?.durationMs!==s.edit?.durationMs)
   fail('approved music or edit metadata changed');
  if(singing&&(engine!=='ltx'||!Array.isArray(s.approvedVocalWindows)||
    !s.approvedVocalWindows.some(w=>ms(w?.startMs)&&ms(w?.endMs,1,score.durationMs)&&w.startMs<=at&&w.endMs>=s.endMs)))fail('unapproved singing duration');
  if((engine==='ltx')!==singing)fail('route must use approved isolated vocals only');
  if(typeof b.inputRevision!=='string'||!hash.test(b.inputRevision))fail('board input revision missing');
  const source=Object.hasOwn(supplied,s.id)?supplied[s.id]:{sourceMs:sLen,trimInMs:0};
  if(!keys(source,['sourceMs','trimInMs'])||!engineMs(engine,source.sourceMs)||!ms(source.trimInMs,0,10000)||
    source.trimInMs+sLen>source.sourceMs||(singing&&(source.sourceMs!==sLen||source.trimInMs!==0)))fail('invalid provider span or singing trim');
  const shot={id:s.id,startMs:at,endMs:s.endMs,engine,sourceMs:source.sourceMs,trimInMs:source.trimInMs,
   trimOutMs:source.sourceMs-source.trimInMs-sLen,firstFrameReferenceId:frame,referenceIds:[...refs],continuityFromShotId:expectedPrev,
   lipSync:s.lipSync,generatorPrompt:s.enginePrompt,sectionId:s.sectionId,energy:s.energy,
   cutCue:typeof b.boundary==='string'?b.boundary.replace(/[^\w-]/g,'').slice(0,60):'unknown',
   cueDistanceMs:cues.length?cues.reduce((min,t)=>Math.min(min,Math.abs(t-s.endMs)),Infinity):null,boardInputRevision:b.inputRevision};
  shot.editorial=editorial(shot,s.edit,prev);
  shot.renderKey=digest({format:packet.format,engine,source,boardInputRevision:shot.boardInputRevision,frame,refs,prompt:s.enginePrompt});
  prev=shot;
  at=s.endMs;
  return shot;
 });
 if(at!==score.durationMs)fail('picture duration must match the full original soundtrack');
 const usedIds=new Set(shotIds),overlay=Array.from(inserts,o=>{
  if(!keys(o,['id','shotId','startMs','endMs','referenceId'])||!isId(o.id)||usedIds.has(o.id))fail('invalid picture insert');
  const owner=shots.find(s=>s.id===o.shotId);
  if(!owner||owner.lipSync!=='none'||!owner.referenceIds.includes(o.referenceId)||
    !ms(o.startMs,owner.startMs,owner.endMs-1)||!ms(o.endMs,o.startMs+1,owner.endMs))fail('picture insert must use an approved in-shot reference without hiding singing');
  const insert={...o,pictureOnly:true,type:'approved-reference-insert'};
  if(shots.some(s=>s.editorial.startMs!==undefined&&overlap(s.editorial,insert)))fail('picture insert overlaps a transition');
  usedIds.add(o.id);
  return insert;
 }).sort((a,b)=>a.startMs-b.startMs);
 if(overlay.some((x,i)=>i&&overlap(overlay[i-1],x)))fail('picture inserts overlap');
 const content={version:1,kind:'oacaa-variable-timeline',format:packet.format,durationMs:at,soundtrack:{startMs:0,endMs:at,preserve:true},
  shots,inserts:overlay,visualReview:visualResult.visual.review?.status==='blocked'?'blocked':'owner-review-required',
  // Picture handles can require a new downstream quote. A staged estimate cannot authorize spend.
  sourcePriceReviewRequired:shots.some(s=>s.sourceMs!==s.endMs-s.startMs),
  sendAllowed:false,productionCalls:0};
 return freeze({...content,contractFingerprint:digest(content)});
}

const contractSafe=c=>{
 if(!obj(c)||!Array.isArray(c.shots)||!c.shots.length||c.shots.length>MAX_SHOTS||c.kind!=='oacaa-variable-timeline'||
   c.version!==1||c.sendAllowed!==false||c.productionCalls!==0)fail('mock expects private timeline contract');
 const {contractFingerprint,...body}=c;
 if(typeof contractFingerprint!=='string'||!hash.test(contractFingerprint)||contractFingerprint!==digest(body))fail('contract fingerprint changed');
};
export function makeMockOutput(contract){
 contractSafe(contract);
 return {version:1,kind:'local-mock-only',contractFingerprint:contract.contractFingerprint,soundtrack:{...contract.soundtrack},
  clips:contract.shots.map(s=>({shotId:s.id,renderKey:s.renderKey,engine:s.engine,durationMs:s.sourceMs,video:true,generatorAudioDiscarded:true})),
  editedDurationMs:contract.durationMs,productionCalls:0};
}

/** Check simulated metadata against the exact contract. Does not decode pixels/audio. */
export function validateMockOutput(contract,receipt){
 contractSafe(contract);
 if(!keys(receipt,['version','kind','contractFingerprint','soundtrack','clips','editedDurationMs','productionCalls'])||
   receipt.version!==1||receipt.kind!=='local-mock-only'||receipt.productionCalls!==0||receipt.contractFingerprint!==contract.contractFingerprint||
   receipt.editedDurationMs!==contract.durationMs||!keys(receipt.soundtrack,['startMs','endMs','preserve'])||
   receipt.soundtrack.startMs!==0||receipt.soundtrack.endMs!==contract.durationMs||receipt.soundtrack.preserve!==true||
   !Array.isArray(receipt.clips)||receipt.clips.length!==contract.shots.length)fail('mock receipt, score or synthetic timeline mismatch');
 const used=new Set();
 for(const c of receipt.clips){
  if(!keys(c,['shotId','renderKey','engine','durationMs','video','generatorAudioDiscarded'])||used.has(c.shotId))fail('mock clip schema or duplicate result');
  const s=contract.shots.find(x=>x.id===c.shotId);
  if(!s||c.renderKey!==s.renderKey||c.engine!==s.engine||c.durationMs!==s.sourceMs||c.video!==true||c.generatorAudioDiscarded!==true)fail('mock clip disagrees with picture contract');
  used.add(c.shotId);
 }
 return freeze({kind:'simulation-metadata-only',verified:true,clipCount:used.size,durationMs:contract.durationMs,contractFingerprint:contract.contractFingerprint,
  paidResources:false,productionCalls:0,renderedMediaVerified:false,sendAllowed:false});
}
