import {createReviewedFilmIncidentMemory,reviewedFilmIncidentSchema} from './oacaa/reviewed-film-incidents.mjs';
import {DatabaseSync} from 'node:sqlite';
import {curriculum,isEducationCard,interpretIntent,reconstructV2} from './ocme-v2/director.mjs';
import {createHash} from 'node:crypto';
import {isVisualMemoryCard,isVisualStudyMatch} from './visual-memory.mjs';
import {existsSync,lstatSync,realpathSync,openSync,closeSync,constants} from 'node:fs';
import path from 'node:path';

// Approved, detached production recipes. No artist data, provider payloads, or external prose.
export const recipes=Object.freeze({
 grounded:{tags:['walk','step','stairs','enter','exit','stand','turn','pivot','sit','dance','climb','move'],text:'Keep the directed movement. Depict contact, weight transfer, and release in order; support the weight on a planted foot before lifting the other.'},
 carry:{tags:['continue','carry','handoff','release','reach','resume','hold','interaction','exchange','console'],text:'Resume the stated action from its existing mark. Preserve prop hand, eyeline, light direction, and screen axis; do not replay its start.'},
 ensemble:{tags:['extras','guests','crowd','group','background','ensemble','patrons'],text:'For supporting people already requested, keep their assigned tasks and give each a distinct cue and reaction time. Never add people or change their blocking.'},
 lens:{tags:['show','reveal','camera','framing','tracking','profile','angle','entrance'],text:'Under the requested framing and movement, prioritize a readable subject and existing layers of depth. Do not change the assigned lens, angle, or camera path.'},
 lighting:{tags:['light','lighting','shadow','window','night','mirror','reflection','sconce'],text:'Maintain the scene’s specified lighting. Make existing sources motivate consistent highlights, shadows and reflections; do not introduce new fixtures or colors.'},
 entrance:{tags:['entrance','enters','entry','arrives','doorway'],requires:['mark','destination','console','doorway','room','threshold','approaches'],text:'Complete the specified entrance in one continuous progression: approach, cross the intended threshold, then settle at the directed mark. Preserve the chosen viewpoint and travel path.'},
 stairs:{tags:['stairs','staircase','stairway','steps','treads'],requires:['ascend','descend','upstairs','downstairs','climb','ascending','descending'],text:'Start the instructed climb or descent on cue and carry it through successive stair contacts. Maintain tread alignment, body height and already-directed camera position.'},
 mirror:{tags:['mirror','reflection','vanity'],requires:['lipstick','makeup','gesture','applies','hand'],text:'Keep the real action and the reflection in exact visual agreement. Give the instructed hand gesture a clean start, contact and release; do not alter the face, hair, or wardrobe.'},
 greet:{tags:['hug','greet','greeting','handshake','embrace','toast'],requires:['friend','guest','host','partner','person','hands','arm','approach','greet','greeting','hug','handshake'],text:'For the requested interaction, let each established person initiate or answer at a different instant. Make the directed contact readable and let it release before the next action.'},
 clearance:{tags:['waiter','server','tray','patron','crowd'],requires:['pass','walks','crosses','weaves','moves','chair','aisle'],text:'Preserve the established paths. Use believable clearance, small pauses and independent reactions so bodies and props never occupy the same physical space.'},
 reaction:{tags:['reaction','reacts','eyeline','glance','exchange'],requires:['answers','responds','notices','after','trigger','eyeline'],text:'Let the established trigger happen before the directed reaction. Keep eyeline direction and the current emotional level consistent; no added reaction shot.'},
 prop:{tags:['prop','controller','glass','ring','handle','bag','microphone'],requires:['grip','releases','picks','places','reaches','hand','press'],text:'Keep the specified prop in the same hand and position until the directed transfer. Resolve contact, grip and release in the requested order; invent no extra objects.'},
 move_cut:{tags:['cut','continues','carry','match','continuity'],requires:['action','direction','position','started','turn','movement'],text:'When the approved edit continues an action, match its progress and screen direction across the cut. Preserve intentional jumps, time changes or stylized discontinuity explicitly requested.'},
 rhythm:{tags:['accent','beat','rhythm','downbeat'],requires:['step','move','gesture','choreography','dance'],text:'Place the specified gesture or step at the existing musical cue, then return to natural timing. Never retime the audio or add a gesture the artist did not request.'},
 hold:{tags:['hold','stillness','pause','quiet'],requires:['look','eyeline','closeup','close','breath','profile','expression'],text:'Keep the intended hold. Use only plausible, restrained breathing and eye focus; do not introduce a large body movement or turn a locked-off frame into a moving shot.'},
 outfit:{tags:['wardrobe','outfit','dress','coat','jacket'],requires:['continuity','carry','repeat','same','established'],text:'Carry the assigned look across the instructed shots: silhouette, fasteners, accessories and materials. Only make the wardrobe change where the approved plan explicitly asks for it.'}
});
const engineEndpoints=Object.freeze({minimax:'minimax/h3-max/reference-to-video',kling:'fal-ai/kling-video/v3/standard/image-to-video',ltx:'fal-ai/ltx-2.3/audio-to-video'});
const seed=[
 ['grounded','proven','owner-reviewed-production-grounded-movement'],
 ['carry','proven','owner-reviewed-production-action-continuity'],
 ['ensemble','proven','owner-reviewed-production-independent-background'],
 ['entrance','proven','owner-reviewed-club-entrance-reached-mark'],
 ['stairs','proven','owner-reviewed-jet-stairs-and-motivated-progression'],
 ['mirror','proven','owner-reviewed-mirror-gesture-and-identity'],
 ['greet','promising','owner-requested-touch-and-reciprocal-greeting'],
 ['clearance','proven','reviewed-physical-blocking-rule-pool-collision-negative'],
 ['reaction','proven','owner-reviewed-club-background-independent-reactions'],
 ['prop','promising','cinematic-practice-prop-handoff-review-required'],
 ['move_cut','proven','reviewed-continuity-rule-club-action-reset-negative'],
 ['rhythm','proven','owner-reviewed-club-choreography-and-musical-accent'],
 ['hold','promising','cinematic-practice-motivated-hold-review-required'],
 ['outfit','proven','owner-reviewed-reference-wardrobe-consistency'],
 ['lens','promising','camera-guidance-review-required'],
 ['lighting','promising','lighting-guidance-review-required']
];
const v1Kernel={grounded:'motion',stairs:'motion',entrance:'motion',mirror:'continuity',carry:'continuity',outfit:'continuity',
 ensemble:'ensemble',clearance:'ensemble',greet:'interaction',prop:'interaction',reaction:'narrative',move_cut:'edit',rhythm:'performance',lens:'camera',lighting:'light',hold:'performance'};
const knownCard=id=>Object.hasOwn(recipes,id)||isEducationCard(id);
const states=new Set(['proven','promising','research','failed','deprecated']);
const course=new Set(['narrative','ensemble','continuity','performance','any']);
const formats=new Set(['vertical','landscape','any']);
const evidenceId=/^[a-zA-Z0-9_-]{4,96}$/;
const rev=/^[A-Za-z0-9._-]{1,80}$/;
const endpointName=/^[a-z0-9._/-]{3,160}$/;
const hash=s=>createHash('sha256').update(s).digest('hex');
const words=x=>new Set(String(x??'').slice(0,5000).toLowerCase().replace(/rhythm\s+and\s+blues|r\s*&\s*b/g,'rnb').match(/[a-z0-9]+/g)||[]);
const genres=new Set(['rnb','soul','hiphop','rap','trap','pop','rock','jazz','dance','house','gospel','country','afrobeats','reggae','classical','latin','alternative']);
const genreKey=x=>[...words(String(x??'').replace(/hip[ -]+hop/gi,'hiphop'))].find(v=>genres.has(v))||'any';
const defects=Object.freeze({
 morphing:/morph|identity drift|chang(?:e|ing) face/,hovering:/hover|floating feet|foot slid/,unnatural_motion:/unnatural|anatom|weight transfer|jerky|impossible pose/,
 npc:/\bnpc\b|mirrored|synchroni[sz]ed extras|clone/,collision:/collision|intersect|clip(?:ped|ping) through|overlap.*body/,
 repetition:/repeat|reset|replay|same action/,continuity:/continuity|wardrobe jump|eyeline|wrong hand|prop position/,
 lip_sync:/lip.?sync|mouth.*(?:timing|audio)|vocal timing|phoneme/,
 static_picture:/static (?:picture|span)|frame freeze|near.static/,dark_picture:/near.black|dark span/
});
export function classifyOcmeIssues(issues){
 const txt=(Array.isArray(issues)?issues.slice(0,12):[]).filter(v=>typeof v==='string').map(v=>v.slice(0,500).toLowerCase()).join(' ');
 return Object.entries(defects).filter(([,p])=>p.test(txt)).map(([k])=>k);
}
export function ocmeContext({engine,modelRevision,format,genre,task}={}){
 const label=Object.hasOwn(engineEndpoints,engine)?engineEndpoints[engine]:null;
 if(!label||!formats.has(format)||format==='any'||!course.has(task)||task==='any')return null;
 return {endpoint:label,revision:typeof modelRevision==='string'&&rev.test(modelRevision)?modelRevision:'endpoint-label',format,task,genre:genreKey(genre)};
}
function localDb(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||realpathSync(root)!==root)throw Error('Canonical private OCME root required');
 const p=path.join(root,'obin-cinematic-memory-v1.sqlite3');
 if(!existsSync(p)){
  try{closeSync(openSync(p,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600));}
  catch(e){if(e.code!=='EEXIST')throw e;}
 }
 const st=lstatSync(p);
 if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0
    ||['-wal','-shm','-journal'].some(s=>{try{const x=lstatSync(p+s);return !x.isFile()||x.nlink!==1||(x.mode&0o077)!==0;}catch(e){return e.code!=='ENOENT';}}))
  throw Error('Unsafe or publicly readable OCME ledger');
 const db=new DatabaseSync(p);
 try{
 db.exec(`PRAGMA busy_timeout=500; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS technique_v1 (
 id TEXT NOT NULL, status TEXT NOT NULL, endpoint TEXT NOT NULL, revision TEXT NOT NULL,
 format TEXT NOT NULL, task TEXT NOT NULL, genre TEXT NOT NULL, source TEXT NOT NULL, evidence_count INTEGER NOT NULL,
 PRIMARY KEY(id,endpoint,revision,format,task,genre));
 CREATE TABLE IF NOT EXISTS production_event_v1 (
 tenant TEXT NOT NULL, event TEXT NOT NULL, observed_at INTEGER NOT NULL, endpoint TEXT NOT NULL, revision TEXT NOT NULL,
 format TEXT NOT NULL, task TEXT NOT NULL, genre TEXT NOT NULL, outcome TEXT NOT NULL, issue_codes TEXT NOT NULL,
 recipe_ids TEXT NOT NULL, PRIMARY KEY(tenant,event));
 CREATE INDEX IF NOT EXISTS ocme_expiry_v1 ON production_event_v1(observed_at);
 CREATE TABLE IF NOT EXISTS research_candidate_v1 (
 digest TEXT PRIMARY KEY, host TEXT NOT NULL, discipline TEXT NOT NULL, recipes TEXT NOT NULL, imported_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS scoped_evidence_v1 (
 id TEXT PRIMARY KEY, technique TEXT NOT NULL, endpoint TEXT NOT NULL, revision TEXT NOT NULL,
 format TEXT NOT NULL, task TEXT NOT NULL, genre TEXT NOT NULL, status TEXT NOT NULL,
 evidence_fingerprints TEXT NOT NULL, approved_at INTEGER NOT NULL);
 `);
 db.exec(reviewedFilmIncidentSchema);
 return db;
 }catch(e){db.close();throw e;}
}
const operatorDisciplines=new Set(['cinematography','camera movement','camera angles','shot composition','film editing','music video editing','lighting','visual storytelling','human interaction','performance direction','scene continuity','musical synchronization','production design','sound design','choreography','color grading','visual effects','character reference preparation','wardrobe continuity','storyboarding','AI production workflow']);
function relevant(row,c){
 return (row.endpoint==='any'||row.endpoint===c.endpoint)&&(row.revision==='any'||row.revision===c.revision)
  &&(row.format==='any'||row.format===c.format)&&(row.task==='any'||row.task===c.task)
  &&(row.genre==='any'||row.genre===c.genre);
}
const specificity=r=>['endpoint','revision','format','task','genre'].filter(k=>r[k]!=='any').length;
const tenantKey=id=>{
 if(typeof id!=='string'||!evidenceId.test(id))throw Error('Invalid authenticated OCME tenant');
 return hash('tenant/ocme-v1/'+id);
};
export function createOcme({root,mode='off',modelRevisions={},clock=()=>Date.now(),onUnavailable=()=>{},authorizeFilmIncident}={}){
 const enabled=['shadow','apply'].includes(mode);
 let initialized=false;
 const modelRevisionFor=engine=>Object.hasOwn(modelRevisions,engine)&&rev.test(modelRevisions[engine]||'')?modelRevisions[engine]:undefined;
 function open(){
  const db=localDb(root);
  try{
   if(!initialized){
    const put=db.prepare("INSERT OR IGNORE INTO technique_v1 VALUES(?,?,'any','any','any','any','any',?,0)");
    for(const [id,state,source] of seed)put.run(id,state,source);
    db.prepare('DELETE FROM production_event_v1 WHERE observed_at < ?').run(clock()-7*86400e3);
    initialized=true;
   }
   return db;
  }catch(e){db.close();throw e;}
 }
 function operation(f,defaultValue,strict=false){
  if(!enabled){if(strict)throw Error('OCME must be explicitly enabled for staging');return defaultValue;}
  let db;
  try{db=open();return f(db);}catch(e){if(strict)throw e;onUnavailable();return defaultValue;}
  finally{if(db)db.close();}
 }
 const filmIncidents=createReviewedFilmIncidentMemory({operation,tenantKey,clock,authorizeFilmIncident});
 function consider(base,{engine,modelRevision,format,genre,task,authorization,shotText,singing,originalIntent='',hasRequestedExtras=false}={}){
  const unchanged={prompt:base,recipeIds:[],proposedRecipeIds:[],mode:enabled?mode:'off'};
  const context=ocmeContext({engine,modelRevision:modelRevision??modelRevisionFor(engine),format,genre,task});
  if(!context||!['obin','collaborative'].includes(authorization)||typeof base!=='string'||!base||base.length>5000||singing!==false||task==='performance'||engine==='ltx')return unchanged;
  return operation(db=>{
   const tokens=words(shotText), existing=new Set(String(base).toLowerCase().match(/[^.!?\n]+/g)?.map(s=>s.trim())||[]);
   if(!tokens.size)return unchanged;
   const rows=db.prepare('SELECT * FROM technique_v1 WHERE endpoint IN (?,?) ORDER BY id LIMIT 500').all('any',context.endpoint).filter(r=>relevant(r,context));
   const evaluated=Object.keys(recipes).flatMap(id=>{
    // Skip even beneficial defaults when the artist has explicitly chosen a conflict.
    const intent=String(originalIntent||'').slice(0,5000).toLowerCase();
    if(['grounded','stairs','entrance'].includes(id)&&/levitat|float|hover|flying|zero.gravity|weightless|feet.*off.*ground/.test(intent))return [];
    if(['carry','entrance','move_cut'].includes(id)&&/reset|loop|replay|flashback|reverse time|jump cut|discontinu|different (wardrobe|outfit|light)/.test(intent))return [];
    if(['ensemble','greet','clearance'].includes(id)&&(!hasRequestedExtras||/no extras|no crowd|solo|only one person|in unison|mirror(?:ed)? (movements|danc)|synchronized (danc|crowd|extra)/.test(intent)))return [];
    const choices=rows.filter(r=>r.id===id).sort((a,b)=>specificity(b)-specificity(a)||Number(['failed','deprecated'].includes(b.status))-Number(['failed','deprecated'].includes(a.status)));
    const chosen=choices[0],recipe=recipes[id];
    const hits=recipe.tags.filter(t=>tokens.has(t)).length;
    if(!hits||(recipe.requires&&!recipe.requires.some(t=>tokens.has(t)))||!chosen||!['proven','promising'].includes(chosen.status)||existing.has(recipe.text.toLowerCase().split('.')[0]))return [];
    return [{id,record:chosen,score:10*hits+specificity(chosen)+(recipe.requires?12:0)}];
   }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
   const selected=evaluated.filter(x=>x.record.status==='proven').slice(0,2);
   const proposed=evaluated.slice(0,4).map(x=>x.id);
   let prompt=base, recipeIds=[];
   if(mode==='apply'&&selected.length){
    const rewrite=selected.map(x=>recipes[x.id].text).join(' ');
    const next=base+'\nExecution notes only. Keep all approved creative, visual, casting and camera constraints unchanged. '+rewrite;
    if(next.length<=5000){prompt=next;recipeIds=selected.map(x=>x.id);}
   }
   return {prompt,recipeIds,proposedRecipeIds:proposed,mode};
  },unchanged);
 }
 function scopedRows(db,c){
  return db.prepare('SELECT * FROM technique_v1 WHERE endpoint IN (?,?) ORDER BY id LIMIT 2000').all('any',c.endpoint).filter(r=>relevant(r,c));
 }
 function columns(rows){
  return rows.sort((a,b)=>specificity(b)-specificity(a)||Number(['failed','deprecated'].includes(b.status))-Number(['failed','deprecated'].includes(a.status)));
 }
 function considerV2(base,context={}){
  const modelRevision=context.modelRevision??modelRevisionFor(context.engine);
  const c=ocmeContext({...context,modelRevision});
  const fallback={prompt:base,recipeIds:[],proposedRecipeIds:[],mode,version:2};
  if(!c)return fallback;
  return operation(db=>{
   const edits={},blocked=[];
   for(const row of columns(scopedRows(db,c))){
    if(Object.hasOwn(edits,row.id))continue;
    edits[row.id]=row;
    if(['failed','deprecated'].includes(row.status)&&v1Kernel[row.id])blocked.push(v1Kernel[row.id]);
   }
   const result=reconstructV2(base,{mode,context,edits,blockedKernels:blocked});
   // A deliberate exception is not an invitation to reapply a competing fallback.
   return result;
  },fallback);
 }
 // Optional director retrieval: fixed IDs and reviewed states only. Never
 // export tenant events, source text, provider receipts, or research quarantine.
 function directorReviewedTechniques({engine,modelRevision,format,genre,task}={}){
  const configured=modelRevisionFor(engine);
  if(!configured||(modelRevision!=null&&modelRevision!==configured))return null;
  const c=ocmeContext({engine,modelRevision:configured,format,genre,task});
  if(!c||c.revision==='endpoint-label')return null;
  return operation(db=>{
   const rows=db.prepare(`SELECT id,status,genre FROM technique_v1
    WHERE source='operator-reviewed' AND endpoint=? AND revision=? AND format=? AND task=?
      AND genre IN (?, 'any') AND (status NOT IN ('failed','proven') OR evidence_count>=3)
    ORDER BY id,(genre=?) DESC, (status IN ('failed','deprecated')) DESC LIMIT 256`)
    .all(c.endpoint,c.revision,c.format,c.task,c.genre,c.genre);
   const result=new Map();
   for(const row of rows)if(!result.has(row.id)&&(knownCard(row.id)||isVisualMemoryCard(row.id)||row.id==='route-fit'))
     result.set(row.id,{id:row.id,status:row.status});
   return [...result.values()].slice(0,128);
  },null);
 }
 // Existing capabilities and cost remain authoritative. Only validated, exact
 // scopes move the score, by less than a compatibility advantage.
 function routeScore({engine,format,task,genre}={}){
  if(mode!=='apply')return 0;
  const c=ocmeContext({engine,format,task,genre,modelRevision:modelRevisionFor(engine)});
  if(!c||c.revision==='endpoint-label'||task==='performance')return 0;
  return operation(db=>{
   const r=columns(scopedRows(db,c).filter(x=>x.id==='route-fit'&&x.revision===c.revision&&x.format===c.format&&x.task===c.task&&x.evidence_count>=3))[0];
   return r?.status==='proven'?.35:r?.status==='failed'?-.35:0;
  },0);
 }
 function observe({tenant,eventKey,engine,modelRevision,format,genre,task,outcome,issues=[],recipeIds=[]}={}){
  const c=ocmeContext({engine,modelRevision:modelRevision??modelRevisionFor(engine),format,genre,task});
  if(!c||!['technical_pass','technical_warning','visual_review','provider_failed'].includes(outcome)||typeof eventKey!=='string'||!eventKey||eventKey.length>240)return false;
  return operation(db=>{
   const now=clock();
   const keys=recipeIds.filter(id=>knownCard(id)||isVisualMemoryCard(id)).slice(0,5);
   db.prepare('DELETE FROM production_event_v1 WHERE observed_at < ?').run(now-7*86400e3);
   return !!db.prepare('INSERT OR IGNORE INTO production_event_v1 VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(tenantKey(tenant),hash('event/ocme-v1/'+eventKey),now,c.endpoint,c.revision,c.format,c.task,c.genre,outcome,JSON.stringify(classifyOcmeIssues(issues)),JSON.stringify(keys)).changes;
  },false);
 }
 // Private, bounded, tenant-filtered inspection. This is not called by production retrieval.
 function listTenantEvents(tenant){
  const key=tenantKey(tenant);
  return operation(db=>db.prepare('SELECT observed_at,endpoint,revision,format,task,genre,outcome,issue_codes,recipe_ids FROM production_event_v1 WHERE tenant=? AND observed_at>=? ORDER BY observed_at DESC LIMIT 100')
   .all(key,clock()-7*86400e3).map(x=>({...x,issue_codes:JSON.parse(x.issue_codes),recipe_ids:JSON.parse(x.recipe_ids)})),[]);
 }
 function clearTenant(tenant){
  const key=tenantKey(tenant);
  return operation(db=>{
   db.exec('BEGIN IMMEDIATE');
   try{
    const count=['production_event_v1','reviewed_film_incident_v1','reviewed_film_correction_v1']
     .reduce((n,t)=>n+db.prepare('DELETE FROM '+t+' WHERE tenant=?').run(key).changes,0);
    db.exec('COMMIT');return count;
   }catch(e){db.exec('ROLLBACK');throw e;}
  },0,true);
 }
 function importResearch(exported){
  if(![1,2].includes(exported?.version)||!Array.isArray(exported.records)||exported.records.length>5000)throw Error('Invalid research export schema');
  return operation(db=>{
   const put=db.prepare('INSERT OR IGNORE INTO research_candidate_v1 VALUES(?,?,?,?,?)');
   let count=0;
   for(const r of exported.records){
    if(r?.approved!==true||r.commercialUse!==true||!evidenceId.test(r.id||'')||typeof r.confidence!=='number'||r.confidence<.75||r.confidence>1||typeof r.advice!=='string'||r.advice.length>240||!r.evidence||r.rendererControl!==false)continue;
    let u;try{u=new URL(r.source);}catch{continue;}
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname.length>120)continue;
    const ts=Array.isArray(r.tags)?r.tags.slice(0,20):[];
    const discipline=ts.find(t=>operatorDisciplines.has(t));
    if(!discipline)continue;
    const visualId=r.visualCardId??null;
    if(visualId!==null&&!isVisualStudyMatch(visualId,discipline))continue;
    const t=words(r.advice+' '+ts.filter(x=>typeof x==='string'&&x.length<61).join(' '));
    const context=interpretIntent({shotText:r.advice,genre:ts.filter(x=>typeof x==='string'&&x.length<61).join(' ')});
    const ids=[...new Set([...(visualId?[visualId]:[]),...Object.keys(recipes).filter(k=>recipes[k].tags.some(a=>t.has(a))),
      ...curriculum.filter(c=>c.signals.filter(x=>context.weights[x]).length>=2).slice(0,16).map(c=>c.id)])];
    count+=put.run(hash(r.id+'|'+u.href+'|'+r.advice+(visualId?'|'+visualId:'')),u.hostname,discipline,JSON.stringify(ids),clock()).changes;
   }
   return count;
  },0,true);
 }
 // Visual studies are separate from exact-version production reviews. Only bounded
 // counts for recognized curated checks are returned, not material, hosts, or receipts.
 function directorVisualResearch(){
  return operation(db=>db.prepare(`SELECT j.value AS id, COUNT(*) AS count
    FROM (SELECT recipes FROM research_candidate_v1 ORDER BY imported_at DESC LIMIT 2000) r,
    json_each(r.recipes) AS j GROUP BY j.value ORDER BY j.value`).all().filter(r=>isVisualMemoryCard(r.id)),[]);
 }
 // Operator-only CLI. No HTTP route and no automatic promotion from observations or research.
 function reviewTechnique(input){
  const {id,engine,endpoint:externalEndpoint,revision,format,task:kind,genre,status,reviewedBy,rightsCleared,evidence}=input??{};
  const endpoint=Object.hasOwn(engineEndpoints,engine)?engineEndpoints[engine]:
   (engine==='other'&&typeof externalEndpoint==='string'&&endpointName.test(externalEndpoint)?externalEndpoint:null);
  if(!(knownCard(id)||isVisualMemoryCard(id)||id==='route-fit')||!['proven','promising','failed','deprecated'].includes(status)||!states.has(status)||!endpoint||!rev.test(revision||'')
   ||!formats.has(format)||!course.has(kind)||reviewedBy!=='operator-reviewed'||rightsCleared!==true||!Array.isArray(evidence)||evidence.length>50)throw Error('Invalid operator-reviewed technique');
  const good=status==='proven'||status==='failed';
  if(good&&(revision==='endpoint-label'||format==='any'||kind==='any'||evidence.length<3))throw Error('Need an exact model revision, format, task, and three independent verified productions');
  const groups=new Set();const receipts=new Set();
  for(const x of evidence){
   if(!x||!evidenceId.test(x.projectAlias||'')||!evidenceId.test(x.receiptAlias||'')
    ||typeof x.endpoint!=='string'||x.endpoint!==endpoint||x.revision!==revision||x.format!==format||x.task!==kind
    ||x.reviewed!==true||x.holdout!==false||groups.has(x.projectAlias)||receipts.has(x.receiptAlias)
    ||(good&&x.outcome!==(status==='proven'?'positive':'negative')))throw Error('Evidence must be reviewed, independent, scoped and not held out');
   groups.add(x.projectAlias);receipts.add(x.receiptAlias);
  }
  return operation(db=>{
   const v=[id,endpoint,revision,format,kind,genreKey(genre)], fingerprints=[...receipts].map(x=>hash(x)).sort();
   const opId=hash(JSON.stringify([v,status,fingerprints]));
   db.exec('BEGIN IMMEDIATE');
   try{
    db.prepare("INSERT INTO technique_v1 VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id,endpoint,revision,format,task,genre) DO UPDATE SET status=excluded.status,source=excluded.source,evidence_count=excluded.evidence_count").run(id,status,...v.slice(1),'operator-reviewed',evidence.length);
    db.prepare('INSERT OR IGNORE INTO scoped_evidence_v1 VALUES(?,?,?,?,?,?,?,?,?,?)').run(opId,...v,status,JSON.stringify(fingerprints),clock());
    db.exec('COMMIT');return {id,endpoint,revision,status,evidenceCount:evidence.length};
   }catch(e){db.exec('ROLLBACK');throw e;}
  },null,true);
 }
 const tenantSummary=tenant=>{
  // No all-tenant aggregation, and no promotion from these counters.
  const summary=new Map();
  for(const r of listTenantEvents(tenant)){
   const key=[r.endpoint,r.revision,r.format,r.task,r.genre,r.outcome].join('|');
   const previous=summary.get(key)||{endpoint:r.endpoint,revision:r.revision,format:r.format,task:r.task,genre:r.genre,outcome:r.outcome,count:0,issueCounts:{},reviewCards:{}};
   previous.count++;
   for(const issue of r.issue_codes)if(Object.hasOwn(defects,issue))previous.issueCounts[issue]=(previous.issueCounts[issue]||0)+1;
   for(const id of r.recipe_ids)if(knownCard(id)||isVisualMemoryCard(id))previous.reviewCards[id]=(previous.reviewCards[id]||0)+1;
   summary.set(key,previous);
  }
  return [...summary.values()];
 };
 const stats=()=>operation(db=>({
  educationCards:curriculum.length,
  techniques:db.prepare('SELECT status,count(*) AS count FROM technique_v1 GROUP BY status ORDER BY status').all(),
  researchCandidates:db.prepare('SELECT count(*) AS count FROM research_candidate_v1').get().count
 }),null,true);
 return Object.freeze({enabled,mode:enabled?mode:'off',modelRevisionFor,consider,considerV2,directorReviewedTechniques,directorVisualResearch,routeScore,observe,listTenantEvents,tenantSummary,clearTenant,importResearch,reviewTechnique,stats,...filmIncidents});
}

export function ocmeShotTask(clip) {
 if(clip?.intelligence?.singing===true)return 'performance';
 if(clip?.intelligence?.blocking?.carryAction===true)return 'continuity';
 if(Array.isArray(clip?.intelligence?.blocking?.extras)&&clip.intelligence.blocking.extras.length)return 'ensemble';
 return 'narrative';
}
