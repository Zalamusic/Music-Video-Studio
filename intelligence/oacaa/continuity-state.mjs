// Append-only, private state for the exact retained cross-shot edge. A storyboard
// or local pixel sample can never be recorded as a semantic production pass.
import {constants} from 'node:fs';
import {link,lstat,mkdir,mkdtemp,open,realpath,rm} from 'node:fs/promises';
import path from 'node:path';
import {fingerprint,sha256,stageId,supportedKeys} from './canonical.mjs';

const exact=(x,keys)=>supportedKeys(x,keys)&&Object.keys(x).length===keys.length;
const modes=['opening','continue','cut','approved-change'];
const sides=['left','right','neutral'];
const sceneId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(x);
const receipt=x=>typeof x==='string'&&/^(minimax:max:|kling:|ltx:)[A-Za-z0-9_-]{1,160}$/.test(x);
const shotIndex=n=>Number.isSafeInteger(n)&&n>=1&&n<=72;
const fail=why=>{throw Error('OBIN continuity state: '+why);};
const cleanId=x=>sceneId(x)?x:null;
const cleanTime=x=>Number.isSafeInteger(x)&&x>=0&&x<=360000?x:null;
const cleanText=(x,max=180)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim().slice(0,max)||null:null;
const cleanPosition=x=>Array.isArray(x)&&x.length===2&&x.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e4)?x.map(v=>Math.round(v*10000)/10000):null;
const progress=x=>Number.isFinite(x)&&x>=0&&x<=1?Math.round(x*10000)/10000:null;
const focusRows=(xs,n)=>Array.isArray(xs)?xs.slice(0,n):[];
const unique=(rows,fn)=>{
 const seen=new Set();
 return rows.flatMap(row=>{const value=fn(row);if(!value||seen.has(value.id))return [];seen.add(value.id);return [value];});
};
function interaction(row){
 const id=cleanId(row?.id),actorId=cleanId(row?.actorId),partnerId=cleanId(row?.partnerId);
 const atMs=cleanTime(row?.atMs),responseMs=cleanTime(row?.responseMs);
 return id&&actorId&&partnerId&&actorId!==partnerId&&atMs!==null&&responseMs!==null&&responseMs>=atMs?
  {id,actorId,partnerId,kind:cleanId(row.kind),objectId:cleanId(row.objectId),atMs,responseMs}:null;
}
function bounds(row){
 if(!Array.isArray(row)||row.length!==4)return null;
 const lo=cleanPosition(row.slice(0,2)),hi=cleanPosition(row.slice(2));
 return lo&&hi&&lo[0]<hi[0]&&lo[1]<hi[1]?[...lo,...hi]:null;
}
function actor(row){
 const id=cleanId(row?.id??row?.actorId??row?.characterId);
 return id?{id,role:['lead','support','background'].includes(row.role)?row.role:null,
  wardrobeId:cleanId(row.wardrobeId??row.lookId),wardrobe:cleanText(row.wardrobe,110),
  start:cleanPosition(row.start??row.openPosition),end:cleanPosition(row.end??row.closePosition),
  actionId:cleanId(row.actionId),startProgress:progress(row.startProgress??row.openProgress),endProgress:progress(row.endProgress??row.closeProgress),
  activity:cleanText(row.activity??row.purpose??row.direction,110),eyeline:cleanText(row.eyeline,80),phaseMs:cleanTime(row.phaseMs),actionEndMs:cleanTime(row.actionEndMs)}:null;
}

export function normalizeContinuityIntent(input={}){
 if(input===null||typeof input!=='object'||!modes.includes(input.mode)||!sceneId(input.sceneId)||
  (input.mode==='opening'?input.previousSceneId!=null:!sceneId(input.previousSceneId))||input.sceneId===input.previousSceneId)
  fail('exact intended shot and preceding scene required');
 const b=input.blocking??{};
 return {mode:input.mode,sceneId:input.sceneId,previousSceneId:input.previousSceneId??null,
  environmentId:cleanId(input.environmentId),roomBounds:bounds(input.roomBounds),cameraSide:sides.includes(input.cameraSide)?input.cameraSide:null,
  screenDirection:cleanText(input.screenDirection),emotion:cleanText(input.emotion),previousEmotion:cleanText(input.previousEmotion),
  openingPose:cleanText(input.openingPose??b.openingPose),closingPose:cleanText(input.closingPose??b.closingPose),
  wardrobe:cleanText(input.wardrobe,140),lightingKey:cleanText(input.lightingKey,100),
  referenceIds:[...new Set(focusRows(input.referenceIds,12).map(cleanId).filter(Boolean))],
  interactions:unique(focusRows(input.interactions??b.interactions,16),interaction),
  cast:unique([...focusRows(input.cast,24),...focusRows(b.roles,24),...(b.lead?.id||b.lead?.actorId?[{...b.lead,role:'lead'}]:[])].slice(0,24),actor)};
}
function asset(asset){
 if(!exact(asset,['renderKey','receipt','assetDigest'])||!sha256(asset.renderKey)||!receipt(asset.receipt)||!sha256(asset.assetDigest))
  fail('missing exact private footage receipt');
 return {...asset};
}

const results=['confirmed-reset','no-local-concern','ambiguous','not-required'];
const sampleKeys=['previousOpenMs','previousEndMs','currentOpenMs','normalizedFps','windowFrames'];
const metricKeys=['openingVsPreviousOpening','openingVsPreviousEnding','previousOpeningVsEnding','openingSequenceVsPreviousOpening','openingSequenceVsPreviousEnding','previousOpeningMotion','currentOpeningMotion'];
function metricMap(value,allowed,predicate){
 if(value==null)return null;
 if(!supportedKeys(value,allowed)||Object.values(value).some(v=>v!==null&&!predicate(v)))fail('invalid bounded local continuity measurements');
 return {...value};
}
function observation(raw,mode,current,previous){
 const blank={kind:'oacaa-local-cut-continuity-v1',status:mode==='opening'?'not-required':'ambiguous',mode,
  previousDigest:previous?.assetDigest??null,currentDigest:current.assetDigest,samples:null,metrics:null,semanticQualified:false};
 if(raw===undefined||raw===null)return blank;
 if(!supportedKeys(raw,[...Object.keys(blank),'normalizedPixelMeasureOnly','doesNotEstablish'])||
  (raw.normalizedPixelMeasureOnly!==undefined&&raw.normalizedPixelMeasureOnly!==true)||raw.kind!==blank.kind||!results.includes(raw.status)||raw.semanticQualified!==false||
  raw.mode!==mode||raw.previousDigest!==blank.previousDigest||raw.currentDigest!==blank.currentDigest||
  (mode==='continue'&&raw.status==='not-required')||(mode!=='continue'&&raw.status==='confirmed-reset'))
  fail('local observation does not bind both exact footage assets');
 const sample=v=>Array.isArray(v)?v.length>0&&v.length<=8&&v.every(n=>cleanTime(n)!==null):cleanTime(v)!==null;
 const samples=metricMap(raw.samples,sampleKeys,sample),metrics=metricMap(raw.metrics,metricKeys,n=>Number.isFinite(n)&&n>=0&&n<=1);
 if(raw.status==='confirmed-reset'&&(!previous||!samples||!metrics||!sampleKeys.slice(0,3).every(k=>samples[k]!=null)||
   !metricKeys.slice(0,5).every(k=>metrics[k]!=null)||samples.previousEndMs<=samples.previousOpenMs))
  fail('a reset needs exact local measurements');
 return {...blank,status:raw.status,samples,metrics};
}
const stateDecision=o=>o.status==='confirmed-reset'?'hold-confirmed-local-reset':o.mode==='continue'&&o.status==='ambiguous'?'hold-unresolved-cut':
 o.status==='no-local-concern'?'local-samples-no-reset-detected':'semantic-review-not-waived';

async function checkedFolder(root,jobId,shotNumber,create){
 if(!path.isAbsolute(root||'')||path.resolve(root)!==root||!stageId(jobId)||!shotIndex(shotNumber))fail('invalid private scope');
 let dir=root;
 for(const part of [null,'oacaa-continuity-state',jobId,String(shotNumber)]){
  if(part!==null){
   dir=path.join(dir,part);
   if(create)await mkdir(dir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
  }
  const s=await lstat(dir);
  if(!s.isDirectory()||(s.mode&0o077)!==0||await realpath(dir)!==dir)fail('private canonical state directory required');
 }
 return dir;
}
const maxRecord=32768;
async function readPrivate(file){
 if(await realpath(file)!==file)fail('noncanonical state record');
 const f=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=await f.stat({bigint:true});
  if(s.nlink===2n)throw Object.assign(Error('State publication still in progress'),{code:'CONTINUITY_STATE_LINK_PENDING'});
  if(!s.isFile()||s.nlink!==1n||(s.mode&0o077n)!==0n||s.size>BigInt(maxRecord)||s.size<1n)fail('invalid private state record');
  const bytes=Buffer.alloc(maxRecord+1),{bytesRead}=await f.read(bytes,0,bytes.length,0);
  if(BigInt(bytesRead)!==s.size)fail('state record changed during read');
  const z=await lstat(file,{bigint:true});
  if(['dev','ino','size','mtimeNs','ctimeNs'].some(k=>s[k]!==z[k]))fail('state record changed during read');
  return JSON.parse(bytes.subarray(0,bytesRead).toString('utf8'));
 }finally{await f.close();}
}
async function verifyFile(folder,jobId,shotNumber,stateDigest){
 if(!sha256(stateDigest))fail('invalid state record identifier');
 let row;
 for(let retry=0;retry<=6;retry++){
  try{row=await readPrivate(path.join(folder,stateDigest+'.json'));break;}
  catch(e){if(e.code!=='CONTINUITY_STATE_LINK_PENDING'||retry>=6)throw e;await new Promise(r=>setTimeout(r,8));}
 }
 const {stateDigest:stored,...body}=row;
 if(stored!==stateDigest||fingerprint(body)!==stateDigest||body.jobId!==jobId||body.shotNumber!==shotNumber)
  fail('state record does not bind the requested project and shot');
 return {...body,stateDigest};
}
export async function readContinuityState({root,jobId,shotNumber,stateDigest}={}){
 return verifyFile(await checkedFolder(root,jobId,shotNumber,false),jobId,shotNumber,stateDigest);
}
export async function writeContinuityState({root,jobId,shotNumber,reviewDigest,intended,current,previous=null,observed}={}){
 if(!sha256(reviewDigest)||!shotIndex(shotNumber))fail('invalid storyboard revision or shot index');
 intended=normalizeContinuityIntent(intended);
 if((shotNumber===1)!==(intended.mode==='opening')||(shotNumber===1?previous!==null:previous===null))
  fail('exact adjacent footage is required for every non-opening shot');
 current=asset(current);
 if(previous!==null){
  previous=asset(previous);
  if(previous.receipt===current.receipt)fail('adjacent footage must use distinct receipts');
 }
 observed=observation(observed,intended.mode,current,previous);
 const body={version:1,kind:'oacaa-private-continuity-state',jobId,shotNumber,reviewDigest,intended,current,previous,observed,
  decision:stateDecision(observed),semanticQualified:false};
 const stateDigest=fingerprint(body),folder=await checkedFolder(root,jobId,shotNumber,true);
 const tmp=await mkdtemp(path.join(folder,'.pending-'));
 try{
  const fpath=path.join(tmp,'record.json'),f=await open(fpath,'wx',0o600);
  try{await f.writeFile(JSON.stringify({...body,stateDigest}));await f.sync();}finally{await f.close();}
  await link(fpath,path.join(folder,stateDigest+'.json')).catch(e=>{if(e.code!=='EEXIST')throw e;});
 }finally{await rm(tmp,{recursive:true,force:true});}
 const d=await open(folder,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{await d.sync();}finally{await d.close();}
 return verifyFile(folder,jobId,shotNumber,stateDigest);
}

// Bridge to the existing scoped OCME outcome store, deliberately NOT a
// learning side effect of ingesting footage. An installed independent reviewer
// must bind the before/after edge, actual delivery and protected footage; the
// existing OCME authority then independently checks the detached records and
// cohort threshold. Private story, identities, receipt IDs and stills never
// leave the per-job journal via this bridge.
export async function recordVerifiedContinuityCorrection({root,jobId,shotNumber,failedStateDigest,correctedStateDigest,
 evidence,inspectBoundReview,scope,productionProofId,technicalProofId,priorRecordId,reviewProofId,contributorCapability,reviewerCapability}={}){
 if(typeof inspectBoundReview!=='function'||typeof evidence?.recordProductionOutcome!=='function'||
  typeof evidence?.verifyProductionOutcome!=='function'||!exact(scope,['engine','modelRevision','format','genre','task'])||
  ![failedStateDigest,correctedStateDigest,productionProofId,technicalProofId,priorRecordId,reviewProofId].every(sha256)||
  new Set([failedStateDigest,correctedStateDigest,productionProofId,technicalProofId,priorRecordId,reviewProofId]).size!==6)
  fail('trusted independent review and detached OCME proof required');
 const [before,after]=await Promise.all([failedStateDigest,correctedStateDigest].map(stateDigest=>
  readContinuityState({root,jobId,shotNumber,stateDigest})));
 if(before.decision!=='hold-confirmed-local-reset'||after.observed.status!=='no-local-concern'||
  before.intended.mode!=='continue'||after.intended.mode!=='continue'||
  fingerprint(before.previous)!==fingerprint(after.previous)||fingerprint(before.intended)!==fingerprint(after.intended)||
  before.current.assetDigest===after.current.assetDigest||before.current.receipt===after.current.receipt)
  fail('correction does not preserve the exact preceding shot and planned state');
 const technique='move_cut';
 const bound={failedStateDigest,correctedStateDigest,precedingMediaDigest:after.previous.assetDigest,
  oldMediaDigest:before.current.assetDigest,newMediaDigest:after.current.assetDigest,scope:{...scope},
  productionProofId,technicalProofId,priorRecordId,reviewProofId,technique};
 const bindingDigest=fingerprint(bound);
 const reviewed=await inspectBoundReview(Object.freeze({...bound,scope:Object.freeze(bound.scope),bindingDigest}));
 if(reviewed?.bindingDigest!==bindingDigest||reviewed?.independent!==true||reviewed?.rightsCleared!==true||
  reviewed?.provenance!=='provider-and-delivery-verified'||reviewed?.otherFootagePreserved!==true||
  reviewed?.observedCorrection!=='exact-local-reset-resolved')
  fail('independent production and unchanged footage proof not established');
 const record=await evidence.recordProductionOutcome({scope,technique,kind:'production-correction',productionProofId,
  technicalProofId,priorRecordId},contributorCapability);
 if(!sha256(record?.id))fail('OCME could not bind the detached outcome');
 return evidence.verifyProductionOutcome({scope,technique,recordId:record.id,reviewProofId},reviewerCapability);
}
