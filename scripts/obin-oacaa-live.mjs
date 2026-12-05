import {assessPrivateLeadIsolation} from '../customer-lead-isolation-qc.mjs';
import path from 'node:path';
import {lstat,realpath,readFile} from 'node:fs/promises';
import {createVariableQuality} from '../customer-variable-qa.mjs';
import {createShotSemanticQa} from '../intelligence/oacaa/live-shot-semantic-qa.mjs';
import {isFilmCommand,runFilmCommand} from '../intelligence/oacaa/film-operator.mjs';
import {createDirectProductionPlanner} from '../customer-direct-production.mjs';
import {configuredProductionBudget} from '../customer-production-capabilities.mjs';
import {readPrivateMusicJson} from '../customer-advanced-music-direction.mjs';
import {createOcme} from '../intelligence/ocme.mjs';
import {createOacaaEvidence} from '../intelligence/oacaa/evidence.mjs';
import {createLiveProviders} from '../intelligence/oacaa/live-providers.mjs';
import {createLiveCoordinator,liveReasoningConfig,publicReasoningStatus} from '../intelligence/oacaa/live-coordinator.mjs';
import {openLiveBudget} from '../intelligence/oacaa/live-budget.mjs';
import {createLiveWorkflow} from '../intelligence/oacaa/live-workflow.mjs';
import {createLiveResearch,readLiveResearchQuarantine} from '../intelligence/oacaa/live-research.mjs';
import {editPreparedFootage,projectProviderQualification} from '../intelligence/oacaa/live-delivery.mjs';
import {stageId,supportedKeys} from '../intelligence/oacaa/canonical.mjs';

let ledger;
try{
 const [cmd,file,...left]=process.argv.slice(2),env=process.env,root=env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(left.length||(!isFilmCommand(cmd)&&!['diagnose','probe-models','prepare','approve-reasoning','run-reasoning','qualify-job','assemble-local','research-review','prepare-shot-qa','approve-shot-qa','run-shot-qa','prepare-cached-qa','approve-cached-qa','run-cached-qa','assess-lead-isolation'].includes(cmd)))throw Error('Invalid OACAA controlled operation');
 let result;
 if(isFilmCommand(cmd)){
  result=await runFilmCommand(cmd,file,{env});
 }else if(['diagnose','probe-models'].includes(cmd)){
  if(file)throw Error('Connectivity commands do not consume customer inputs');
  const config=liveReasoningConfig(env);
  result=publicReasoningStatus(config);
  if(cmd==='probe-models'){
   if(env.CUTLOOPZ_OACAA_MODEL_PROBE_ENABLED!=='true')throw Error('Explicit read-only metadata probe opt-in required');
   const providers=createLiveProviders({env});
   const checks=[];
   for(const provider of config.order){
    if(!config.models[provider].secretConfigured){checks.push({provider,status:'credentials-unavailable'});continue;}
    try{checks.push(await providers[provider].probe({model:config.models[provider].model}));}
    catch{checks.push({provider,status:'metadata-unconfirmed',inference:false});}
   }
   result={...result,checks,connectivity:'metadata-only-no-inference'};
  }
 }else if(['prepare-cached-qa','approve-cached-qa','run-cached-qa'].includes(cmd)){
  const actor=env.OBIN_OACAA_OPERATOR,owner=env.CUTLOOPZ_OWNER_USER_ID||env.CUTLOOPZ_NOTIFICATION_OWNER_ID;
  if(!stageId(actor)||!stageId(owner)||env.CUTLOOPZ_ISOLATED_STAGING!=='true')throw Error('Isolated controlled owner quality configuration is required');
  const raw=await readPrivateMusicJson(root,file);
  if(!supportedKeys(raw,['jobId','clipNumber','mode','authorization','approvalId','approvedDigest'])||
    typeof raw.jobId!=='string'||!/^[-a-f0-9]{36}$/.test(raw.jobId)||!Number.isSafeInteger(raw.clipNumber)||raw.clipNumber<1||raw.clipNumber>72)
    throw Error('Exact cached shot scope required');
  const jobFile=path.join(root,'jobs',raw.jobId,'job.json'),st=await lstat(jobFile);
  if(await realpath(jobFile)!==jobFile||!st.isFile()||st.nlink!==1||st.size>1024*1024)throw Error('Unsafe private shot receipt');
  const job=JSON.parse(await readFile(jobFile,'utf8')),clip=job.clips?.find(c=>c.number===raw.clipNumber);
  if(job.id!==raw.jobId||!job.oacaaVariable||job.variableOrder?.userId!==owner||clip?.status!=='ready')throw Error('No qualified private owner receipt');
  ledger=openLiveBudget(root);
  const coordinator=createLiveCoordinator({env,ledger}),scope={tenantId:owner,projectId:job.id};
  const qa=createVariableQuality({root,adapter:{download:async()=>{throw Error('Only already cached footage is eligible');}},semanticReview:{
   ledger,coordinator,authorize:q=>q.scope.tenantId===owner&&q.scope.projectId===job.id&&q.clip.number===clip.number&&q.mode===raw.mode}}).prepare(job);
  if(cmd==='run-cached-qa')result=await qa.reviewSamples({clip,mode:raw.mode,approvalId:raw.approvalId,approvedDigest:raw.approvedDigest});
  else{
   const proposed=await qa.prepareSampledReview({clip,mode:raw.mode});
   if(cmd==='prepare-cached-qa')result=proposed;
   else{
    const a=raw.authorization;
    if(!coordinator.config.enabled||proposed.status!=='disclosure-approval-required'||proposed.approvedDigest!==raw.approvedDigest||
     !supportedKeys(a,['id','limitMicros','maxCalls','providers','allowText','imageIds','expiresAt'])||a.allowText!==true||
     !Array.isArray(a.imageIds)||a.imageIds.length!==proposed.imageIds.length||proposed.imageIds.some(id=>!a.imageIds.includes(id)))
     throw Error('Exact image and spending consent required');
    result=ledger.approve(scope,{...a,digest:proposed.approvedDigest,configDigest:coordinator.config.configDigest,operator:actor});
   }
  }
 }else if(cmd==='assess-lead-isolation'){
  if(!stageId(env.OBIN_OACAA_OPERATOR))throw Error('A private local operator must approve exact sources');
  result=await assessPrivateLeadIsolation({root,manifest:await readPrivateMusicJson(root,file)});
 }else if(cmd==='research-review'){
  if(file||!stageId(env.OBIN_OACAA_OPERATOR))throw Error('An authorized private local operator is required');
  result=readLiveResearchQuarantine({root,limit:24});
 }else{
  const raw=await readPrivateMusicJson(root,file);
  const revisions={minimax:env.CUTLOOPZ_OCME_MINIMAX_REVISION,kling:env.CUTLOOPZ_OCME_KLING_REVISION,ltx:env.CUTLOOPZ_OCME_LTX_REVISION};
  const ocme=createOcme({root,mode:env.CUTLOOPZ_OCME_MODE,modelRevisions:revisions});
  const evidence=createOacaaEvidence({root,mode:env.OBIN_OACAA_EVIDENCE_MODE??'shadow',modelRevisions:revisions,ocme});
  const planner=createDirectProductionPlanner({root,budget:configuredProductionBudget(env),ocme,oacaaOptions:{evidence},
   fetchImpl:async()=>{throw Error('No existing render or legacy inference path from this stage');}});
  const shotQa=['prepare-shot-qa','approve-shot-qa','run-shot-qa'].includes(cmd);
  if(['approve-reasoning','run-reasoning'].includes(cmd)||shotQa)ledger=openLiveBudget(root);
  const coordinator=createLiveCoordinator({env,ledger});
  const workflow=createLiveWorkflow({root,previewExecutive:planner.previewOacaa,coordinator,ledger,researchDiscovery:env.CUTLOOPZ_OACAA_RESEARCH_DISCOVERY_ENABLED==='true',research:createLiveResearch({root,env})});
  if(shotQa){
   const actor=env.OBIN_OACAA_OPERATOR;
   if(!stageId(actor)||!supportedKeys(raw,['workflow','scope','shotId','mode','authorization','approvalId','approvedDigest']))
    throw Error('Exact authorized operator shot qualification required');
   const prepared=await workflow.prepare(raw.workflow);
   // This locally mounted private CLI is an operator boundary. It is not a
   // server/browser input; external disclosure additionally uses exact ledger consent.
   const qa=createShotSemanticQa({root,coordinator,ledger,authorize:({scope,prepared:p})=>
    stageId(scope.tenantId)&&scope.projectId===raw.workflow.planning?.order?.id&&p===prepared});
   const req={scope:raw.scope,prepared,input:raw.workflow,shotId:raw.shotId,mode:raw.mode};
   if(cmd==='run-shot-qa')result=await qa.review({...req,approvalId:raw.approvalId,approvedDigest:raw.approvedDigest});
   else{
    const proposed=await qa.prepare(req);
    if(cmd==='prepare-shot-qa')result=proposed;
    else{
     if(!coordinator.config.enabled||proposed.status!=='disclosure-approval-required'||raw.approvedDigest!==proposed.approvedDigest||
      !supportedKeys(raw.authorization,['id','limitMicros','maxCalls','providers','allowText','imageIds','expiresAt'])||
      raw.authorization.allowText!==true||!Array.isArray(raw.authorization.imageIds)||
      raw.authorization.imageIds.length!==proposed.imageIds.length||proposed.imageIds.some(id=>!raw.authorization.imageIds.includes(id)))
      throw Error('Approve the exact shot stills, authorized providers and budget before external review');
     result=ledger.approve(raw.scope,{...raw.authorization,digest:proposed.approvedDigest,configDigest:coordinator.config.configDigest,operator:actor});
    }
   }
  }else if(cmd==='prepare')result=await workflow.prepare(raw);
  else{
   if(!stageId(env.OBIN_OACAA_OPERATOR))throw Error('An authorized private local operator is required');
   if(cmd==='approve-reasoning'){
    if(!supportedKeys(raw,['workflow','scope','authorization','approvalDigest'])||
     !supportedKeys(raw.authorization,['id','limitMicros','maxCalls','providers','allowText','imageIds','allowResearch','expiresAt']))
     throw Error('Invalid deliberate local reasoning approval');
    if(!coordinator.config.enabled)throw Error('Controlled provider use is disabled');
    const staged=await workflow.prepare(raw.workflow);
    if(staged.approvalDigest!==raw.approvalDigest||staged.executive.status==='blocked')throw Error('Review the exact unblocked preflight digest before approval');
    result=ledger.approve(raw.scope,{...raw.authorization,digest:staged.approvalDigest,configDigest:coordinator.config.configDigest,
     operator:env.OBIN_OACAA_OPERATOR});
   }else if(cmd==='run-reasoning'){
    if(!supportedKeys(raw,['workflow','scope','approvalId','approvedDigest']))throw Error('Unexpected controlled run fields');
    result=await workflow.run(raw.workflow,{scope:raw.scope,approvalId:raw.approvalId,approvedDigest:raw.approvedDigest});
   }else if(cmd==='qualify-job'){
    if(!supportedKeys(raw,['workflow','scope','priceBook']))throw Error('Invalid private qualification job manifest');
    result=projectProviderQualification(await workflow.prepare(raw.workflow),raw.priceBook,raw.scope);
   }else{
    if(!supportedKeys(raw,['workflow','output']))throw Error('Invalid private editorial manifest');
    result=await editPreparedFootage({root,prepared:await workflow.prepare(raw.workflow),input:raw.workflow,output:raw.output});
   }
  }
 }
 console.log(JSON.stringify(result,null,2));
}catch(e){
 console.error(process.env.OBIN_MUSIC_OPERATOR_ERRORS==='enabled'?'OACAA qualification held: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,220):'OACAA qualification held. Review private inputs, approved scope and configuration.');
 process.exitCode=1;
}finally{ledger?.close();}
