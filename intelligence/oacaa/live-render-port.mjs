// Server-owned installation seam for a later approved paid qualification.
// No CLI, HTTP route, environment flag, model or direct invocation can authorize it.
import {DatabaseSync} from 'node:sqlite';
import {closeSync,lstatSync,openSync,realpathSync,renameSync} from 'node:fs';
import {chmod,mkdir,mkdtemp,rm,lstat,realpath} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {collectMediaEvidence} from './media-evidence.mjs';
import {fingerprint,sha256,stageId} from './canonical.mjs';
import {qualificationProviderContracts} from './production-bridge.mjs';

const strictMoney=x=>Number.isSafeInteger(x)&&x>0&&x<=500000;
const receiptOK=x=>typeof x==='string'&&/^(?:minimax|ltx|kling):(?:max:)?[A-Za-z0-9_-]{1,160}$/.test(x);
const fail=x=>{throw Error(x);};
const timed=x=>Number.isSafeInteger(x)&&x>=0;
const pendingMs=15*60*1000;
const receiptFor=(engine,x)=>receiptOK(x)&&(engine==='minimax'?x.startsWith('minimax:max:'):
 x.startsWith(engine+':')&&!x.startsWith(engine+':max:'));
const safeReceiptHint=(engine,x)=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(x)?
 (engine==='minimax'?'minimax:max:':engine+':')+x:null;
function stableState(state){return ['armed','uncertain'].includes(state)?'held-for-reconciliation':state;}
/** hybrid must be the trusted existing CutLoopz adapter instance, not a model-supplied tool.
 * authorize must consult the trusted payment/owner approval system and documented provider cap.
 * Neither dependency is registered by this staging release. This port is intentionally not self-arming.
 */
export function openFutureRenderPort({root,hybrid,authorize,authorizeMonitor,reconcileProviderAttempt,clock=Date.now}={}){
 if(!hybrid||typeof hybrid.submit!=='function'||typeof authorize!=='function'||typeof clock!=='function')fail('Future render authority is not installed');
 if(!path.isAbsolute(root)||realpathSync(root)!==root||!lstatSync(root).isDirectory()||(lstatSync(root).mode&0o077)!==0)fail('Private effect directory needed');
 const file=path.join(root,'oacaa-future-render-effects-v1.sqlite3');
 try{closeSync(openSync(file,'wx',0o600));}catch(e){if(e.code!=='EEXIST')throw e;}
 const s=lstatSync(file);
 if(!s.isFile()||s.nlink!==1||(s.mode&0o077)!==0||realpathSync(file)!==file)fail('Unsafe effect store');
 const db=new DatabaseSync(file);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS project_caps (t TEXT,p TEXT,cap INTEGER,PRIMARY KEY(t,p));
  CREATE TABLE IF NOT EXISTS render_effects(t TEXT,p TEXT,k TEXT,body TEXT,amount INTEGER,state TEXT,ref TEXT,
    PRIMARY KEY(t,p,k),UNIQUE(t,ref));`);
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
 tx(()=>{
  const columns=new Set(db.prepare('PRAGMA table_info(render_effects)').all().map(v=>v.name));
  for(const [k,kind] of Object.entries({ctx:'TEXT',started:'INTEGER',changed:'INTEGER',hint:'TEXT',
   logical_shot:'TEXT',clip_digest:'TEXT',clip_ms:'INTEGER',download_key:'TEXT',download_started:'INTEGER'}))
   if(!columns.has(k))db.exec('ALTER TABLE render_effects ADD COLUMN '+k+' '+kind);
  db.exec(`CREATE INDEX IF NOT EXISTS oacaa_ms_render_shot ON render_effects(t,p,logical_shot,state);
   CREATE TABLE IF NOT EXISTS render_monitor_events(
    seq INTEGER PRIMARY KEY,t TEXT NOT NULL,p TEXT NOT NULL,k TEXT NOT NULL,at INTEGER NOT NULL,
    actor TEXT NOT NULL,event TEXT NOT NULL
   );`);
 });
 const now=()=>{const t=clock();if(!timed(t))fail('Invalid render runtime clock');return t;};
 const get=args=>db.prepare('SELECT * FROM render_effects WHERE t=? AND p=? AND k=?').get(...args);
 const audit=(args,actor,event)=>db.prepare('INSERT INTO render_monitor_events(t,p,k,at,actor,event) VALUES(?,?,?,?,?,?)')
  .run(...args,now(),actor,event);

 async function submitApprovedShot({job,timeline,shotId,approvedAssets,approvalHandle,planDigest}={}){
  if(!job||job.kind!=='oacaa-offline-provider-qualification'||job.liveDispatchAllowed!==false||job.sendAllowed!==false||
   job.productionCalls!==0||!Array.isArray(job.blockers)||job.blockers.length||!Array.isArray(job.shots)||!Array.isArray(timeline?.shots)||
   ![job.tenantId,job.projectId,job.revisionId].every(stageId)||!sha256(job.contractDigest)||!sha256(planDigest)||
   planDigest!==job.revisionDigest||job.sourceTimelineDigest!==timeline?.contractFingerprint||job.quote?.actualCostMinor!==null||
   !timed(job.quote?.expiresAt)||job.quote.expiresAt<=now()||!strictMoney(job.quote.ceilingMinor))fail('Offline qualification or quote invalid');
  const {contractDigest,...body}=job;
  const {contractFingerprint,...clockBody}=timeline;
  if(fingerprint(body)!==contractDigest||fingerprint(clockBody)!==contractFingerprint)fail('Qualification data was altered');
  const selected=job.shots.find(s=>s.shotId===shotId),planned=timeline.shots.find(s=>s.id===shotId),price=selected?.estimatedMinor;
  if(!selected||!planned||!stageId(shotId)||!sha256(planned.renderKey)||planned.renderKey!==selected.renderKey||!strictMoney(price)||
   !Object.hasOwn(qualificationProviderContracts,planned.engine)||
   selected.endpoint!==qualificationProviderContracts[planned.engine].endpoint||
   !timed(planned.startMs)||!Number.isSafeInteger(planned.sourceMs)||planned.sourceMs<2000||planned.sourceMs>10000)fail('No exact qualified shot');
  const decisionContext=Object.freeze({tenantId:job.tenantId,projectId:job.projectId,revisionId:job.revisionId,
   planDigest,contractDigest,shotId,renderKey:planned.renderKey,estimatedMinor:price,
   quoteId:job.quote.quoteId,endpoint:selected.endpoint,requiresVariableRenderer:!job.coordinatorGridCompatible});
  const a=await authorize(approvalHandle,decisionContext);
  const renderContext=Object.freeze({...decisionContext,engine:planned.engine,sourceMs:planned.sourceMs});
  const effectDigest=fingerprint(renderContext);
  if(!a||a.authorized!==true||a.mode!=='paid-qualified'||a.planDigest!==planDigest||a.contractDigest!==contractDigest||
    a.shotId!==shotId||a.renderKey!==planned.renderKey||!stageId(a.approvalId)||a.expiresAt<=now()||!Number.isSafeInteger(a.expiresAt)||
    a.providerCapEnforceable!==true||a.retryLimit!==0||a.assetDisclosureApproved!==true||
    !strictMoney(a.totalCeilingMinor)||a.totalCeilingMinor>job.quote.ceilingMinor||
    (!job.coordinatorGridCompatible&&a.variableRendererQualified!==true))
   fail('Missing explicit paid authority, account cap, media permission or variable renderer qualification');
  const proofs=new Map();
  const inputs=selected.symbolicInput;
  for(const item of [...(inputs.reference_image_urls??[]),inputs.image_url,inputs.start_image_url,inputs.audio_url].filter(Boolean)){
   const source=approvedAssets?.[item.artifactId];
   if(!source||source.expectedSha256!==item.sha256)fail('Missing approved provider asset');
   const kind=item===inputs.audio_url?'audio':'reference';
   if(source.kind!==kind)fail('Approved asset type mismatch');
   proofs.set(item.artifactId,{id:item.artifactId,kind,path:source.path,expectedSha256:source.expectedSha256});
  }
  await collectMediaEvidence({root,assets:[...proofs.values()]});
  if(a.expiresAt<=now()||job.quote.expiresAt<=now())fail('Paid authorization expired during preflight');
  const key=planned.renderKey,args=[job.tenantId,job.projectId,key];
  const began=tx(()=>{
   const cap=db.prepare('SELECT cap FROM project_caps WHERE t=? AND p=?').get(...args.slice(0,2));
   if(!cap)db.prepare('INSERT INTO project_caps VALUES(?,?,?)').run(...args.slice(0,2),a.totalCeilingMinor);
   const budget=Math.min(a.totalCeilingMinor,cap?.cap??a.totalCeilingMinor);
   const old=get(args);
   if(old)return {created:false,status:stableState(old.state)};
   // A newer board/render key cannot bypass an unresolved previous attempt for
   // this same logical shot. Legacy rows without an exact binding fail closed.
   if(db.prepare(`SELECT k FROM render_effects WHERE t=? AND p=? AND
     (logical_shot=? OR logical_shot IS NULL) AND state IN ('armed','uncertain','queued','processing','provider-failed-review') LIMIT 1`)
     .get(...args.slice(0,2),shotId))return {created:false,status:'held-for-reconciliation'};
   const used=db.prepare('SELECT COALESCE(SUM(amount),0) as n FROM render_effects WHERE t=? AND p=?').get(...args.slice(0,2)).n;
   if(used+price>budget)fail('Insufficient approved rendering budget');
   const time=now();
   db.prepare('INSERT INTO render_effects(t,p,k,body,amount,state,ref,ctx,started,changed,logical_shot) VALUES(?,?,?,?,?,?,NULL,?,?,?,?)')
    .run(...args,effectDigest,price,'armed',JSON.stringify(renderContext),time,time,shotId);
   return {created:true};
  });
  if(!began.created)return {status:began.status,duplicatePrevented:true,renderKey:key};
  try{
   const p=id=>id&&proofs.has(id)?path.resolve(root,proofs.get(id).path):undefined;
   const result=await hybrid.submit({engine:planned.engine,photoPaths:inputs.reference_image_urls?.map(x=>p(x.artifactId))??[],
    sceneFramePath:p((inputs.image_url??inputs.start_image_url)?.artifactId),songPath:p(inputs.audio_url?.artifactId),
    startSeconds:planned.startMs/1000,durationSeconds:planned.sourceMs/1000,format:job.format,
    creativePrompt:planned.generatorPrompt,allowPaidTest:'yes'});
   if(result?.status!=='queued'||!receiptFor(renderContext.engine,result.id))fail('Receipt not verified');
   const wrote=db.prepare("UPDATE render_effects SET state='queued',ref=?,changed=? WHERE t=? AND p=? AND k=? AND state='armed' AND ref IS NULL")
    .run(result.id,now(),...args);
   if(!wrote.changes)return {status:'held-for-reconciliation',renderKey:key,duplicatePrevented:true};
   return {status:'queued',receiptId:result.id,renderKey:key,costReconciled:false};
  }catch(e){
   db.prepare("UPDATE render_effects SET state='uncertain',changed=?,hint=? WHERE t=? AND p=? AND k=? AND state='armed' AND ref IS NULL")
    .run(now(),safeReceiptHint(renderContext.engine,e?.providerReceipt),...args);
   return {status:'held-for-reconciliation',renderKey:key,duplicatePrevented:true};
  }
 }
 async function monitoring(input,action){
  if(typeof authorizeMonitor!=='function')fail('Future render monitoring authority is not installed');
  const {tenantId,projectId,renderKey,monitorHandle}=input??{};
  if(!stageId(tenantId)||!stageId(projectId)||!sha256(renderKey))fail('Render monitor scope invalid');
  const args=[tenantId,projectId,renderKey], row=get(args);
  // No legacy hash-only rows or caller-supplied correlation can be downloaded.
  // No raw prompt, paths, or credentials are retained in renderContext.
  if(!row?.ctx||!sha256(row.body))fail('No exact stored render effect or legacy effect needs offline review');
  const ctx=JSON.parse(row.ctx);
  if(fingerprint(ctx)!==row.body||ctx.tenantId!==tenantId||ctx.projectId!==projectId||ctx.renderKey!==renderKey||
     !Object.hasOwn(qualificationProviderContracts,ctx.engine)||ctx.endpoint!==qualificationProviderContracts[ctx.engine].endpoint)
   fail('Stored render scope is inconsistent');
  const requested=Object.freeze({...ctx,action,effectDigest:row.body});
  const approval=await authorizeMonitor(monitorHandle,requested);
  if(approval?.authorized!==true||approval.mode!=='paid-clip-monitor'||approval.tenantId!==tenantId||approval.projectId!==projectId||
     approval.renderKey!==renderKey||approval.action!==action||approval.effectDigest!==row.body||!stageId(approval.operator)||
     !timed(approval.expiresAt)||approval.expiresAt<=now()||
     (action!=='inspect'&&approval.providerReadApproved!==true)||
     (action==='recover'&&approval.receiptReconciliationApproved!==true)||
     (action==='download'&&approval.privateClipRetentionApproved!==true))fail('Exact clip monitor approval required');
  const gate=()=>{if(approval.expiresAt<=now())fail('Clip monitor approval expired');};
  return {args,ctx:requested,actor:approval.operator,gate};
 }
 const view=(row,renderKey)=>Object.freeze({renderKey,status:stableState(row.state),receiptBound:receiptOK(row.ref),
  verifiedPrivateClip:sha256(row.clip_digest),providerSettled:false,retryAllowed:false});
 async function inspectShot(input){
  const m=await monitoring(input,'inspect');
  return view(get(m.args),m.ctx.renderKey);
 }
 async function pollShot(input){
  const m=await monitoring(input,'poll'), row=get(m.args);
  if(!receiptFor(m.ctx.engine,row.ref)||!['queued','processing'].includes(row.state))return view(row,m.ctx.renderKey);
  if(typeof hybrid.status!=='function')fail('Trusted clip status transport is not installed');
  m.gate();
  audit(m.args,m.actor,'authorized-receipt-poll');
  let outcome;
  try{outcome=await hybrid.status(row.ref);}
  catch{return {...view(get(m.args),m.ctx.renderKey),monitoring:'remote-status-unknown'};}
  const next={queued:'queued',processing:'processing',ready:'ready',failed:'provider-failed-review'}[outcome?.status];
  // Do not let stale concurrent polls replace a stable ready or actioned state.
  if(typeof next==='string')db.prepare(`UPDATE render_effects SET state=?,changed=? WHERE t=? AND p=? AND k=? AND ref=? AND state IN ('queued','processing')`)
   .run(next,now(),...m.args,row.ref);
  return view(get(m.args),m.ctx.renderKey);
 }
 async function recoverShot(input){
  const m=await monitoring(input,'recover'),before=get(m.args);
  if(!['armed','uncertain'].includes(before.state)||before.ref)return view(before,m.ctx.renderKey);
  if(before.state==='armed'&&now()-before.started<pendingMs)return {...view(before,m.ctx.renderKey),monitoring:'submit-may-be-in-progress'};
  if(typeof reconcileProviderAttempt!=='function'||input?.reconciliationEvidenceHandle===undefined)fail('Trusted reconciliation evidence is required');
  m.gate();
  audit(m.args,m.actor,'authorized-reconciliation');
  let result;
  try{result=await reconcileProviderAttempt(input.reconciliationEvidenceHandle,Object.freeze({...m.ctx,
   unverifiedReceiptHint:receiptFor(m.ctx.engine,before.hint)?before.hint:null}));}
  catch{return {...view(get(m.args),m.ctx.renderKey),monitoring:'reconciliation-evidence-unavailable'};}
  m.gate();
  // An absent/not-found result is not proof of no billing. Never release the
  // hold or return an armable operation, even after documented provider failure.
  if(result?.independentlyVerified!==true||result.outcome!=='accepted'||result.effectDigest!==m.ctx.effectDigest||
    result.endpoint!==m.ctx.endpoint||!receiptFor(m.ctx.engine,result.receiptId))
   return {...view(get(m.args),m.ctx.renderKey),monitoring:'receipt-not-independently-confirmed'};
  try{
   tx(()=>{
    const wrote=db.prepare(`UPDATE render_effects SET state='queued',ref=?,changed=?,hint=NULL
       WHERE t=? AND p=? AND k=? AND ref IS NULL AND state=? AND body=?`)
     .run(result.receiptId,now(),...m.args,before.state,before.body);
    if(wrote.changes)audit(m.args,m.actor,'independently-verified-receipt-bound');
   });
  }catch(e){
   if(!String(e?.message).includes('UNIQUE constraint failed'))throw e;
   return {...view(get(m.args),m.ctx.renderKey),monitoring:'receipt-already-bound-to-another-effect'};
  }
  return view(get(m.args),m.ctx.renderKey);
 }
 async function privateClipFolder(parts){
  let current=root;
  for(const part of ['oacaa-render-clips',...parts]){
   current=path.join(current,part);
   try{await mkdir(current,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
   const d=await lstat(current);
   if(!d.isDirectory()||(d.mode&0o077)!==0||await realpath(current)!==current)fail('Unsafe private clip directory');
  }
  return current;
 }
 function checkClipSpan(evidence,ctx){
  const span=evidence.assets[0]?.durationMs, planned=ctx.sourceMs;
  // MiniMax's documented tail may be trimmed later; a structural check does
  // not decide whether a shot is usable or that another model's output is exact.
  const tail=ctx.engine==='minimax'?700:140;
  if(!soundSpan(span,planned,tail))fail('Clip media span is outside the qualified review window');
  return evidence.assets[0];
 }
 function soundSpan(actual,planned,tail){return Number.isSafeInteger(actual)&&actual>=planned-100&&actual<=planned+tail;}
 async function downloadShot(input){
  const m=await monitoring(input,'download'), receipt=get(m.args);
  if(receipt.state!=='ready'||!receiptFor(m.ctx.engine,receipt.ref))return view(receipt,m.ctx.renderKey);
  if(typeof hybrid.download!=='function')fail('Trusted private clip download is not installed');
  const folder=await privateClipFolder(m.args.slice(0,2)),dest=path.join(folder,m.ctx.renderKey+'.mp4'),key=randomUUID();
  if(sha256(receipt.clip_digest)){
   const evidence=await collectMediaEvidence({root,assets:[{id:m.ctx.shotId,kind:'video',path:dest,expectedSha256:receipt.clip_digest}]});
   const item=checkClipSpan(evidence,m.ctx);
   m.gate();
   return {...view(receipt,m.ctx.renderKey),privateMedia:{path:dest,sha256:item.sha256,durationMs:item.durationMs},
    creativeQualityVerified:false,idempotentReuse:true};
  }
  m.gate();
  const claimed=tx(()=>{
   const row=get(m.args);
   if(row.clip_digest||row.state!=='ready'||(row.download_key&&now()-row.download_started<pendingMs))return false;
   db.prepare('UPDATE render_effects SET download_key=?,download_started=? WHERE t=? AND p=? AND k=?')
    .run(key,now(),...m.args);
   audit(m.args,m.actor,row.download_key?'authorized-download-resume':'authorized-download');
   return true;
  });
  if(!claimed)return {...view(get(m.args),m.ctx.renderKey),monitoring:'private-download-already-held'};
  let tmp;
  try{
   // If the prior process committed the known receipt's final file but not
   // SQLite, inspect that private artifact; do not fetch a second copy.
   try{await lstat(dest);}catch(e){
    if(e.code!=='ENOENT')throw e;
    m.gate();
    tmp=await mkdtemp(path.join(folder,'.clip-'));await chmod(tmp,0o700);
    const output=path.join(tmp,'verified.mp4');
    await hybrid.download(receipt.ref,output);
    const st=await lstat(output);
    if(!st.isFile()||st.nlink!==1||await realpath(output)!==output)fail('Unsafe downloaded clip');
    await chmod(output,0o600);
    checkClipSpan(await collectMediaEvidence({root,assets:[{id:m.ctx.shotId,kind:'video',path:output}]}),m.ctx);
    m.gate();
    // Serialize the same-volume move with all writers holding this DB. If
    // the process dies after the rename, the next authorized recovery can
    // re-inspect the canonical copy; it has no second-link crash window.
    tx(()=>{
     const row=get(m.args);
     if(row.download_key!==key||row.clip_digest)fail('Private download lease superseded');
     if(lstatSync(dest,{throwIfNoEntry:false}))fail('Private clip already retained');
     renameSync(output,dest);
    });
    await rm(tmp,{recursive:true,force:true});tmp=null;
   }
   const st=await lstat(dest);
   if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||await realpath(dest)!==dest)fail('Unsafe retained clip');
   const item=checkClipSpan(await collectMediaEvidence({root,assets:[{id:m.ctx.shotId,kind:'video',path:dest}]}),m.ctx);
   m.gate();
   tx(()=>{
    const changed=db.prepare(`UPDATE render_effects SET clip_digest=?,clip_ms=?,download_key=NULL,download_started=NULL
      WHERE t=? AND p=? AND k=? AND download_key=? AND clip_digest IS NULL`).run(item.sha256,item.durationMs,...m.args,key);
    if(!changed.changes)fail('Private download lease superseded');
    audit(m.args,m.actor,'private-clip-decoded');
   });
   return {...view(get(m.args),m.ctx.renderKey),privateMedia:{path:dest,sha256:item.sha256,durationMs:item.durationMs},
    creativeQualityVerified:false,idempotentReuse:false};
  }catch{
   // Leave an uncertain transfer held. A later independently approved read of
   // the same receipt can recover only after the lease, never re-render.
   return {...view(get(m.args),m.ctx.renderKey),monitoring:'private-clip-needs-review'};
  }finally{if(tmp)await rm(tmp,{recursive:true,force:true}).catch(()=>{});}
 }
 return Object.freeze({submitApprovedShot,inspectShot,pollShot,recoverShot,downloadShot,close:()=>db.close()});
}
