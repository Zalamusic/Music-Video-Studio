import {createDirectProductionPlanner} from '../customer-direct-production.mjs';
import {configuredProductionBudget} from '../customer-production-capabilities.mjs';
import {readPrivateMusicJson} from '../customer-advanced-music-direction.mjs';
import {createOcme} from '../intelligence/ocme.mjs';
import {createOacaaEvidence} from '../intelligence/oacaa/evidence.mjs';
import {openOacaaStage} from '../intelligence/oacaa/stage-store.mjs';
import {renderContactSheet} from '../intelligence/visual-contact-sheet.mjs';
import {stageId,supportedKeys} from '../intelligence/oacaa/canonical.mjs';

// Local private staging shell. The production worker, HTTP routes and credentials
// are not connected to this CLI. It cannot make a paid request or upload anything.
const allowed=new Set(['preview','svg','checkpoint','approve-mock','run-mock','inspect','recover','reconcile-mock','reuse','record-evidence','review-evidence']);
let store;
try{
 const [cmd,input,...left]=process.argv.slice(2);
 const root=process.env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(!allowed.has(cmd)||!input||left.length)throw Error('Usage: obin-oacaa.mjs COMMAND PRIVATE_MANIFEST');
 const raw=await readPrivateMusicJson(root,input);
 const modelRevisions={minimax:process.env.CUTLOOPZ_OCME_MINIMAX_REVISION,kling:process.env.CUTLOOPZ_OCME_KLING_REVISION,ltx:process.env.CUTLOOPZ_OCME_LTX_REVISION};
 const ocme=createOcme({root,mode:process.env.CUTLOOPZ_OCME_MODE,modelRevisions});
 const evidenceMode=process.env.OBIN_OACAA_EVIDENCE_MODE??'shadow';
 const actorId=process.env.OBIN_OACAA_OPERATOR;
 const authToken=Symbol('local-private-owner-computer');
 const evidence=createOacaaEvidence({root,mode:evidenceMode,modelRevisions,ocme,authorizeReview:cap=>cap===authToken&&stageId(actorId)?actorId:null});
 if(['preview','svg','checkpoint'].includes(cmd)){
  if(!supportedKeys(raw,['order','controls','visual','candidate','inserts','sourceByShot',...(cmd==='checkpoint'?['scope']:[])]))
   throw Error('Unsupported private OACAA manifest');
  const {scope,...data}=raw;
  const planner=createDirectProductionPlanner({root,budget:configuredProductionBudget(process.env),ocme,oacaaOptions:{evidence:evidenceMode==='off'?undefined:evidence},
   fetchImpl:async()=>{throw Error('No provider transport in OACAA staging');}});
  const result=await planner.previewOacaa(data);
  if(cmd==='svg'){
   if(!result.preview?.visual?.board?.length)throw Error('No preview board available');
   console.log(renderContactSheet(result.preview.visual.board));
  }else if(cmd==='checkpoint'){
   if(!result.contract)throw Error('No completed staging contract to checkpoint');
   store=openOacaaStage(root);
   console.log(JSON.stringify(store.checkpoint(scope,result),null,2));
  }else console.log(JSON.stringify(result,null,2));
 }else if(cmd==='record-evidence'||cmd==='review-evidence'){
  if(!stageId(actorId))throw Error('Set the authorized local OBIN_OACAA_OPERATOR');
  const result=cmd==='record-evidence'?evidence.record(raw,authToken):evidence.review(raw,authToken);
  console.log(JSON.stringify(result,null,2));
 }else{
  if(!supportedKeys(raw,['scope','approvalId','expiresAt','ceilingMinor','revisionDigest','holdShotId','interruptAfterShot',
   'shotId','assetId','sourceProjectId','sourceRevisionId']))throw Error('Invalid private stage operation');
  if(!stageId(actorId))throw Error('Set the authorized local OBIN_OACAA_OPERATOR');
  const {scope,approvalId,expiresAt,ceilingMinor,revisionDigest,holdShotId,interruptAfterShot,shotId,assetId,sourceProjectId,sourceRevisionId}=raw;
  store=openOacaaStage(root);
  const result=cmd==='approve-mock'?store.approve(scope,{approvalId,actorId,expiresAt,ceilingMinor,revisionDigest})
   :cmd==='run-mock'?store.run(scope,{approvalId,holdShotId,interruptAfterShot})
   :cmd==='inspect'?store.inspect(scope)
   :cmd==='recover'?store.recover(scope,actorId)
   :cmd==='reuse'?store.reuse(scope,{assetId,sourceProjectId,sourceRevisionId})
   :store.confirmMockReceipt(scope,{shotId,reviewedBy:actorId});
  console.log(JSON.stringify(result,null,2));
 }
}catch(e){
 console.error(process.env.OBIN_MUSIC_OPERATOR_ERRORS==='enabled'?'OACAA staging refused: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,220):'OACAA staging refused. Check the private manifest, evidence or authorization.');
 process.exitCode=1;
}finally{store?.close();}
