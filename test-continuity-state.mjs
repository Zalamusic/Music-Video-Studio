import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fingerprint} from './intelligence/oacaa/canonical.mjs';
import {normalizeContinuityIntent,writeContinuityState,readContinuityState,recordVerifiedContinuityCorrection} from './intelligence/oacaa/continuity-state.mjs';
import {createOacaaEvidence} from './intelligence/oacaa/evidence.mjs';

const h=x=>fingerprint(x);
const ids={jobId:'fixture-project-a',shotNumber:2,reviewDigest:h('snapshot')};
const clip=n=>({renderKey:h('render-key-'+n),receipt:'minimax:max:test-'+n,assetDigest:h('media-'+n)});
const intent={mode:'continue',sceneId:'scene-2',previousSceneId:'scene-1',environmentId:'club',roomBounds:[0,0,12,10],cameraSide:'left',
 screenDirection:'screen right',previousEmotion:'anticipation',emotion:'recognition',wardrobe:'red coat',referenceIds:['ref-1'],
 interactions:[{id:'answer',actorId:'lead',partnerId:'extra-1',kind:'exchange-look',atMs:550,responseMs:720}],
 cast:[{id:'lead',role:'lead',wardrobeId:'red-coat',start:[2,3],end:[4,3],actionId:'walk',startProgress:.51,endProgress:.9},
  {id:'extra-1',role:'background',activity:'signal host independently',eyeline:'door',phaseMs:125,actionEndMs:2000}]};
const observe=(status,previous,current,mode='continue')=>({kind:'oacaa-local-cut-continuity-v1',status,mode,previousDigest:previous.assetDigest,
 currentDigest:current.assetDigest,samples:{previousOpenMs:0,previousEndMs:4958,currentOpenMs:0,normalizedFps:24,windowFrames:4},
 metrics:{openingVsPreviousOpening:.015,openingVsPreviousEnding:.11,previousOpeningVsEnding:.12,openingSequenceVsPreviousOpening:.014,
  openingSequenceVsPreviousEnding:.1,previousOpeningMotion:.03,currentOpeningMotion:.02},
 normalizedPixelMeasureOnly:true,doesNotEstablish:['wardrobe','identity','performance'],semanticQualified:false});
async function fixture(fn){
 const root=await realpath(await mkdtemp(path.join(tmpdir(),'continuity-private-')));
 try{await fn(root);}finally{await rm(root,{recursive:true,force:true});}
}
const arg=(root,previous=clip(1),current=clip(2),status='confirmed-reset')=>({root,...ids,intended:intent,current,previous,observed:observe(status,previous,current)});

test('durable state preserves intent separately from exact local observation and reopens in a clean process',()=>fixture(async root=>{
 const record=await writeContinuityState(arg(root));
 const same=await Promise.all([writeContinuityState(arg(root)),writeContinuityState(arg(root))]);
 assert.deepEqual(same,[record,record]);assert.equal(record.decision,'hold-confirmed-local-reset');
 assert.equal(record.semanticQualified,false);assert.equal(record.observed.semanticQualified,false);
 assert.equal(record.intended.wardrobe,'red coat');assert.deepEqual(record.intended.cast[0].end,[4,3]);
 assert.equal(record.intended.cast[1].activity,'signal host independently');
 assert.equal(record.intended.catchAll,undefined);assert.equal(record.intended.interactions[0].responseMs,720);
 assert.deepEqual(record.intended.roomBounds,[0,0,12,10]);
 const file=new URL('./intelligence/oacaa/continuity-state.mjs',import.meta.url);
 const input={root,jobId:ids.jobId,shotNumber:ids.shotNumber,stateDigest:record.stateDigest};
 const {stdout}=await promisify(execFile)(process.execPath,['--input-type=module','-e',
  'import {readContinuityState} from '+JSON.stringify(file.href)+';process.stdout.write(JSON.stringify(await readContinuityState('+JSON.stringify(input)+')));']);
 assert.deepEqual(JSON.parse(stdout),record);
 const corrected=await writeContinuityState(arg(root,clip(1),clip(3),'no-local-concern'));
 assert.notEqual(corrected.stateDigest,record.stateDigest);
 assert.equal(corrected.decision,'local-samples-no-reset-detected');
 assert.equal(corrected.semanticQualified,false);
 assert.deepEqual(await readContinuityState(input),record);
 assert.equal((await readdir(path.join(root,'oacaa-continuity-state',ids.jobId,'2'))).length,2);
}));

test('missing, cross-scope, stale or injected observations cannot create an exact decision',()=>fixture(async root=>{
 await assert.rejects(writeContinuityState({...arg(root),previous:null}),/exact adjacent footage/);
 await assert.rejects(writeContinuityState({...arg(root),previous:clip(4)}),/does not bind both exact footage/);
 await assert.rejects(writeContinuityState({...arg(root),observed:{...arg(root).observed,semanticQualified:true}}),/does not bind both exact footage/);
 await assert.rejects(writeContinuityState({...arg(root),observed:{...arg(root).observed,metrics:null}}),/reset needs exact local measurements/);
 await assert.rejects(writeContinuityState({...arg(root),observed:{...arg(root).observed,evidencePath:'/hidden/private-assets'}}),/does not bind both exact footage/);
 assert.throws(()=>normalizeContinuityIntent({...intent,previousSceneId:null}),/preceding scene/);
 const unknown=await writeContinuityState({...arg(root),observed:null});
 assert.equal(unknown.decision,'hold-unresolved-cut');
 const opening=await writeContinuityState({...arg(root),shotNumber:1,intended:{mode:'opening',sceneId:'scene-1'},previous:null,observed:null});
 assert.equal(opening.decision,'semantic-review-not-waived');
 await assert.rejects(readContinuityState({root,jobId:'other-project',shotNumber:2,stateDigest:unknown.stateDigest}));
 const f=path.join(root,'oacaa-continuity-state',ids.jobId,'2',unknown.stateDigest+'.json');
 const content=JSON.parse(await readFile(f,'utf8'));content.decision='fake-promotion';await writeFile(f,JSON.stringify(content));
 await assert.rejects(readContinuityState({root,...ids,stateDigest:unknown.stateDigest}),/does not bind the requested project/);
 await symlink(root,path.join(root,'oacaa-continuity-state','aliased-project'),'dir');
 await assert.rejects(writeContinuityState({...arg(root),jobId:'aliased-project'}),/private canonical state directory/);
}));

test('only trusted, detached exact-edge corrections reach existing OCME and local evidence is not promoted',()=>fixture(async root=>{
 const before=await writeContinuityState(arg(root));
 const fixed=await writeContinuityState(arg(root,clip(1),clip(3),'no-local-concern'));
 const shifted=await writeContinuityState(arg(root,clip(5),clip(3),'no-local-concern'));
 const scope=Object.freeze({engine:'minimax',modelRevision:'minimax-build-a',format:'landscape',genre:'rnb',task:'continuity'});
 const proof={productionProofId:h('production'),technicalProofId:h('technology'),priorRecordId:h('prior'),reviewProofId:h('independent')};
 let received=[];
 const evidence={recordProductionOutcome(packet,cap){received.push({packet,cap});return {id:h('ocme')};},
  verifyProductionOutcome(packet,cap){received.push({packet,cap});return {classification:'production-verified'};}};
 const input={root,jobId:ids.jobId,shotNumber:2,failedStateDigest:before.stateDigest,correctedStateDigest:fixed.stateDigest,
  evidence,scope,...proof,contributorCapability:'test-contributor',reviewerCapability:'test-reviewer'};
 const inspectBoundReview=r=>({bindingDigest:r.bindingDigest,independent:true,rightsCleared:true,
  provenance:'provider-and-delivery-verified',otherFootagePreserved:true,observedCorrection:'exact-local-reset-resolved'});
 await assert.rejects(recordVerifiedContinuityCorrection(input),/trusted independent review/);
 await assert.rejects(recordVerifiedContinuityCorrection({...input,correctedStateDigest:shifted.stateDigest,inspectBoundReview}),/preserve the exact preceding shot/);
 await assert.rejects(recordVerifiedContinuityCorrection({...input,inspectBoundReview:r=>({...inspectBoundReview(r),provenance:'local-qualification'})}),/proof not established/);
 assert.equal(received.length,0);
 const ocme=createOacaaEvidence({root,mode:'shadow',modelRevisions:{minimax:'minimax-build-a'},authorizeReview:cap=>cap});
 await assert.rejects(recordVerifiedContinuityCorrection({...input,evidence:ocme,inspectBoundReview}),/trusted receipt verification is not configured/);
 const result=await recordVerifiedContinuityCorrection({...input,inspectBoundReview});
 assert.equal(result.classification,'production-verified'); // injected calls only; no provider/production qualification
 assert.deepEqual(received[0],{cap:'test-contributor',packet:{scope,technique:'move_cut',kind:'production-correction',
  productionProofId:proof.productionProofId,technicalProofId:proof.technicalProofId,priorRecordId:proof.priorRecordId}});
 assert.deepEqual(received[1],{cap:'test-reviewer',packet:{scope,technique:'move_cut',recordId:h('ocme'),reviewProofId:proof.reviewProofId}});
 assert.ok(!JSON.stringify(received).includes('red coat'));
}));
