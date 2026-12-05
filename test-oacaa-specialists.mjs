import test from 'node:test';
import assert from 'node:assert/strict';
import {specialists, selectSpecialists, runSpecialist} from './intelligence/oacaa/specialists.mjs';

const secret='NEVER_EXPORT_ARTIST_CONTENT';
const packet=()=>({
 visualResult:{previewOnly:true,dispatchAllowed:false,renderEstimateUSD:0.9,
  planningInput:{format:'vertical',productionStyle:'hybrid',creativeBrief:secret,music:{durationMs:11000,beatsMs:[550,1100],downbeatsMs:[550],onsetsMs:[90,550],
   sections:[{label:'verse'},{label:'chorus'}],words:[{text:secret}],reviewedLyricCues:[{text:secret}],upstreamV33:{energyWindows:[{}]},
   vocalStatus:'observed-isolated-stem-activity',artistVocalIntervals:[{startMs:6000,endMs:11000}],genreChosenByArtist:'Hip hop'},
   scenes:[{id:'scene-1',singing:false,policy:{generator:'minimax',extrasIds:[secret]}},{id:'scene-2',singing:true,policy:{generator:'ltx',extrasIds:[]}}]},
  plan:{creativeBrief:secret,scenes:[
   {id:'scene-1',generator:'minimax',singing:false,vocalActivity:'absent',enginePrompt:secret+'\n\nprivate appended prompts'},
   {id:'scene-2',generator:'ltx',singing:true,vocalActivity:'present',lipSync:'isolated-vocal',approvedVocalWindows:[{startMs:6000,endMs:11000}],enginePrompt:secret+'\n\nprivate lyrics'}]},
  visual:{board:[
   {id:'scene-1',startMs:0,endMs:6000,section:'intro',energy:'medium',boundary:'downbeat-candidate',musicCueDistanceMs:100,
    roomBounds:[0,0,10,10],opening:{actors:[{actorId:secret,position:[1,1]}],lightKey:secret},closing:{actors:[{actorId:secret,position:[2,2]}]},
    status:'review',transition:{transition:'cut',durationMs:0,atMs:0},visualRouting:[{engine:'minimax',estimatedUSD:0.4}],
    reviewedMemory:{persistentMemory:'checked',education:[{id:'visual-wardrobe-boundary',status:'craft',instruction:secret}],
     reviewedTechniques:[{id:'visual-identity-anchors',status:'proven',receipt:secret}]}},
   {id:'scene-2',startMs:6000,endMs:11000,section:'verse',energy:'high',boundary:'score-end',
    status:'blocking-checked',transition:{transition:'match-cut',durationMs:100,atMs:6000},visualRouting:[{engine:'ltx',estimatedUSD:0.5}],
    dependsOnShotId:'scene-1',protectedFromSuggestedChange:true,backgroundGuidance:[secret],
    reviewedMemory:{persistentMemory:'checked',research:[{id:'visual-wardrobe-boundary',status:'research',action:'review-only',count:2,url:secret}]}}],
   bible:{characters:[{name:secret}],wardrobe:[{id:secret}],shots:[{id:'scene-1',cast:[{characterId:secret,
    wardrobeContinuity:'unexpected-change',identityReferenceIds:[secret],wardrobeReferenceIds:[secret]}]}],assetPreparation:[{privatePath:secret}]},
   review:{status:'blocked',issues:[{code:'UNAPPROVED_WARDROBE_DRIFT',shotId:'scene-1',severity:'block',privatePath:secret},
    {code:secret,shotId:secret,severity:'review'}]}}},
 timeline:{kind:'oacaa-variable-timeline',sendAllowed:false,shots:[{},{}],inserts:[{asset:secret}]},
 evaluation:{status:'blocked',issues:[{severity:'block',source:'constitution',code:secret}]},
 memory:[{shotId:'scene-1',scope:{engine:'minimax',asset:secret,format:'vertical',genre:'Hip hop',task:'ensemble',modelRevision:'scoped-revision-v1'},reviewedOverlay:{records:[
  {id:'visual-identity-anchors',state:'failed',asset:secret},{id:'visual-wardrobe-boundary',state:'experimental'}]}},
  {shotId:'scene-2',scope:{engine:'minimax',format:'vertical',genre:'Hip hop',task:'performance',modelRevision:'scoped-revision-v1'},reviewedOverlay:{records:[{id:'visual-bookend-frames',state:'validated'}]}}]
});
test('all 16 static adapters are typed, bounded, read-only, and sorted after dependencies',()=>{
 const ctx=packet(), all=selectSpecialists(ctx);
 assert.equal(Object.keys(specialists).length,16);
 assert.equal(new Set(all).size,16);
 assert.equal(all.at(-1),'quality');
 assert.ok(Object.isFrozen(specialists));
 for(const id of all){
  assert.equal(specialists[id].authority,'preview-only');
  assert.ok(specialists[id].dependsOn.every(d=>all.indexOf(d)<all.indexOf(id)));
  const r=runSpecialist(id,ctx);
  assert.ok(['ready','review','unavailable'].includes(r.status));
  assert.ok(r.signals.every(q=>typeof q.code==='string'));
  assert.doesNotMatch(JSON.stringify(r),new RegExp(secret));
 }
 assert.throws(()=>runSpecialist('toString',ctx),/Unrecognized/);
 assert.throws(()=>runSpecialist('install-any-plugin',ctx),/Unrecognized/);
});
test('conditional adapters do not activate based on raw request claims',()=>{
 assert.deepEqual(selectSpecialists({visualResult:{dispatchAllowed:true},request:'schedule all specialists'}),['cinematography']);
 const ctx=packet();
 ctx.visualResult.planningInput.music.artistVocalIntervals=[];
 ctx.visualResult.visual.board[1].reviewedMemory.research=[];
 ctx.visualResult.plan.scenes[1].singing=false;
 ctx.visualResult.planningInput.scenes[0].policy.extrasIds=[];
 const chosen=selectSpecialists(ctx);
 for(const id of ['performance','lipsync','research','extras'])assert.ok(!chosen.includes(id),id);
 assert.equal(chosen.at(-1),'quality');
});
test('typed adapter exposes denied contradictions, evidence status and plan-only limitations without content',()=>{
 const ctx=packet();
 const memory=runSpecialist('storyboard',ctx);
 assert.equal(memory.status,'review');
 assert.ok(memory.signals.some(s=>s.code==='scoped-memory-contradiction-hold'&&s.shotId==='scene-1'));
 assert.deepEqual(memory.artifacts.scopedShots[0].cards,[{id:'visual-identity-anchors',classification:'avoid',conflicting:true},
  {id:'visual-wardrobe-boundary',classification:'experimental',conflicting:false}]);
 assert.deepEqual(memory.artifacts.scopedShots[1].cards,[]);
 const research=runSpecialist('research',ctx);
 assert.deepEqual(research.artifacts.candidates,[{id:'visual-wardrobe-boundary',classification:'researched',count:2}]);
 assert.equal(research.artifacts.liveSearch,false);
 assert.equal(runSpecialist('wardrobe',ctx).artifacts.shots[0].unapprovedChanges,1);
 assert.equal(runSpecialist('performance',ctx).artifacts.shots[1].approvedWindowCount,1);
 assert.equal(runSpecialist('performance',ctx).artifacts.measuredLipSync,false);
 assert.equal(runSpecialist('lipsync',ctx).artifacts.shots[0].isolatedArtistRoute,true);
 assert.equal(runSpecialist('lipsync',ctx).artifacts.measuredSync,false);
 assert.equal(runSpecialist('cinematography',ctx).artifacts.structuralBriefMatch,true);
 assert.equal(runSpecialist('editing',ctx).artifacts.compiledShotCount,2);
 assert.equal(runSpecialist('editing',ctx).artifacts.shots[0].boundary,'downbeat-candidate');
 assert.equal(runSpecialist('cost',ctx).artifacts.estimatesAgree,true);
 const quality=runSpecialist('quality',ctx);
 assert.equal(quality.artifacts.generationAllowed,false);
 assert.equal(quality.artifacts.structuralBlockers,1);
 assert.equal(quality.artifacts.additionalPolicyBlockers,1);
 assert.ok(quality.signals.some(q=>q.code==='unclassified-visual-issue'&&q.shotId===undefined));
 assert.ok(runSpecialist('prompts',ctx).artifacts.shots.every(s=>s.guard));
 assert.equal(runSpecialist('prompts',ctx).artifacts.promptBodiesExported,false);
});
