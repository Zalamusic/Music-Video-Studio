import test from 'node:test';
import assert from 'node:assert/strict';
import {filmProductionDecisions,filmTargetedCorrections,filmVerifiedRoute} from './intelligence/oacaa/film-production-decisions.mjs';
import {scopedFilmCraft} from './intelligence/oacaa/film-ocme-context.mjs';
import {visualMemoryCards} from './intelligence/visual-memory.mjs';

const beat='visual-rhythm-performance', action='visual-portal-handoff', crowd='visual-ensemble-intent', camera='visual-world-anchor';
const verified=id=>({id,qualification:'production-verified'});
const narrowly=id=>({id,qualification:'independently-validated'});
const decisionIds=x=>x.decisions.map(d=>d.id);
const initial={continuing:true,extrasIds:['extra-a','extra-b'],scoreCueDistanceMs:240,referenceIds:['approved-ref'],
 approvedWardrobe:true,approvedWorldGeometry:true};

test('validated evidence yields typed additions against existing production facts without creating assets or clock changes',()=>{
 const filmEvidence=[verified('visual-bookend-frames'),verified(camera),verified('visual-identity-anchors'),verified(action),
   verified(crowd),narrowly(beat),verified('visual-wardrobe-boundary'),verified('visual-fabric-contact')];
 const decisions=filmProductionDecisions({...initial,filmEvidence});
 assert.deepEqual(decisionIds(decisions),['frame-bookends','spatial-anchor','same-character-reference','continue-approved-action',
   'independent-background-actions','score-cue-check','wardrobe-boundary','material-contact']);
 assert.deepEqual(decisions.decisions.find(d=>d.phase==='background').approvedExtraIds,['extra-a','extra-b']);
 assert.equal(decisions.decisions.find(d=>d.id==='score-cue-check').needsReview,true);
 assert.equal(decisions.decisions.find(d=>d.id==='score-cue-check').preserveOriginalClock,true);
 assert.equal(decisions.qa.length,decisions.decisions.length);
 assert.ok(decisions.qa.every(x=>x.verification==='plan-requirement-not-footage-verification'));
 assert.equal(decisions.footageQualified,false);
 assert.equal(decisions.dispatchAuthorized,false);
 assert.ok(Object.isFrozen(decisions.decisions[0]));
 assert.deepEqual(decisionIds(filmProductionDecisions(initial)),[]);
});
test('creative locks and protected shots win; an independently measured beat lesson never qualifies lip sync',()=>{
 const f=[verified(camera),verified(action),verified(crowd),narrowly(beat)];
 assert.deepEqual(decisionIds(filmProductionDecisions({...initial,filmEvidence:f,locks:['editing','motion','camera']})),[]);
 assert.deepEqual(decisionIds(filmProductionDecisions({...initial,filmEvidence:f,protectedShot:true})),[]);
 assert.deepEqual(decisionIds(filmProductionDecisions({filmEvidence:[narrowly(beat)],leadSinging:true,
   authorizedVocal:true,scoreCueDistanceMs:12})),['score-cue-check']);
 assert.deepEqual(decisionIds(filmProductionDecisions({filmEvidence:[verified(beat)],leadSinging:true})),[]);
 const singer=filmProductionDecisions({filmEvidence:[verified(beat),verified(crowd)],leadSinging:true,authorizedVocal:true,
   extrasIds:['extra-a'],scoreEnd:true,scoreCueDistanceMs:0});
 assert.deepEqual(decisionIds(singer),['lead-vocal-window']);
 assert.equal(singer.decisions[0].route,'preserve-existing-approved-method');
 assert.equal(singer.decisions[0].performer,'approved-lead-only');
});
test('known failing checks yield only single-shot review suggestions without touching other approved footage',()=>{
 const decisions=filmProductionDecisions({...initial,filmEvidence:[verified(action),verified(camera),narrowly(beat)]});
 const issues=[
  {shotId:'s-2',code:'action-phase-mismatch',severity:'review'},
  {shotId:'s-2',code:'not-known',severity:'block'},
  {shotId:'s-3',code:'camera-axis-crossed',severity:'review'},
  {shotId:'s-2',code:'film-score-cue-review',severity:'review'},
 ];
 const repairs=filmTargetedCorrections(decisions,{shotId:'s-2',issues});
 assert.deepEqual(repairs.map(r=>r.correction),['repair-action-handoff-only','recheck-cut-against-original-score']);
 assert.ok(repairs.every(r=>r.shotId==='s-2'&&r.preserveOtherApprovedShots&&r.requiresApproval&&!r.mayRegenerate&&!r.mayDispatch));
 assert.equal(filmTargetedCorrections(decisions,{shotId:'s-2',issues,protectedShot:true}).length,0);
 assert.equal(filmTargetedCorrections(decisions,{shotId:'s-1',issues}).length,0);
});
test('routing requires separate exact-version matching production evidence, provider compatibility, and no extra spend',()=>{
 const known='visual-comparable-route';
 const results=new Map([['minimax:revision-a',null],['kling:revision-b',{mode:'apply',validatedIds:[known],suppressedIds:[],
   records:[{id:known,state:'validated',sources:['oacaa-detached-reviewed']}]}]]);
 const trace=[];
 const evidence={retrieve(scope,q){trace.push(scope);assert.deepEqual(q.techniqueIds,[known]);return results.get(scope.engine+':'+scope.modelRevision);}};
 const choices=[{engine:'minimax',modelRevision:'revision-a',estimatedUSD:1,compatible:true},
   {engine:'kling',modelRevision:'revision-b',estimatedUSD:.8,compatible:true}];
 const args={evidence,choices,selectedEngine:'minimax',format:'vertical',genre:'rnb',task:'narrative',availableBudgetUSD:1};
 const row=filmVerifiedRoute(args);
 assert.equal(row.suggestedEngine,'kling');
 assert.equal(row.existingRoutePreserved,true);
 assert.equal(row.mayDispatch,false);
 assert.equal(trace[1].task,'narrative');
 for(const denied of [
  {protectedShot:true},{ownerRouteLocked:true},{availableBudgetUSD:.6},{locks:['camera']},
  {leadSinging:true,authorizedVocal:true},
  {choices:[choices[0],{...choices[1],estimatedUSD:1.2}]},
  {choices:[choices[0],{...choices[1],modelRevision:'endpoint-label'}]},
  {choices:[choices[0],{...choices[1],compatible:false}]},
 ])assert.equal(filmVerifiedRoute({...args,...denied}),null);
 results.get('kling:revision-b').mode='shadow';
 assert.equal(filmVerifiedRoute(args),null);
});
test('scoped OCME returns only fixed compatible evidence, narrows automated claims and honors failed reviews',()=>{
 const study=visualMemoryCards.find(x=>x.id===beat), handoff=visualMemoryCards.find(x=>x.id===action);
 const memory={retrieve:()=>({advice:[{id:study.id,instruction:study.instruction,status:'validated',evidenceClass:'independently-validated'},
  {id:handoff.id,instruction:handoff.instruction,status:'validated',evidenceClass:'production-verified'}]})};
 const input={filmMemory:memory,genre:'R&B',context:{education:[study,handoff]}};
 const withEvidence=scopedFilmCraft(input);
 assert.deepEqual(withEvidence.filmEvidence,[narrowly(beat),verified(action)]);
 assert.deepEqual(withEvidence.appliedFilmIds,[beat]);
 assert.equal(withEvidence.education[0].status,'craft');
 assert.match(withEvidence.education[0].instruction,/measured score cues/);
 assert.doesNotMatch(withEvidence.education[0].instruction,/singer|vocal|mouth/);
 assert.equal(scopedFilmCraft({...input,protectedShot:true}).appliedFilmIds.length,0);
 assert.equal(scopedFilmCraft({...input,mode:'vision'}).appliedFilmIds.length,0);
 assert.deepEqual(scopedFilmCraft({...input,context:{...input.context,reviewedTechniques:[{id:beat,status:'failed'}]}}).filmEvidence,[verified(action)]);
});
