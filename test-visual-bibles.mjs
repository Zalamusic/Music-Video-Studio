import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVisualBibles} from './intelligence/visual-bibles.mjs';

const scenes=[{id:'a',startMs:0,endMs:2300},{id:'b',startMs:2300,endMs:8900},{id:'c',startMs:8900,endMs:16800}];
const refs=['lead1','lead2','lead3','lead4','partner','white1','red1'].map(id=>({id,width:720,path:'/private/does-not-leave.png'}));
const lead={id:'lead',role:'lead',appearance:'Artist-approved look',hair:'Loose curls',proportions:'Maintain approved proportions',jewelry:'Hoop earrings',makeup:'Smoky eyes',references:[
 {id:'lead1',view:'front',framing:'close-up',expression:'confident'},
 {id:'lead2',view:'rear',framing:'full-body'},
 {id:'lead3',view:'left-side',framing:'full-body'},
 {id:'lead4',view:'right-three-quarter',framing:'medium',expression:'smile'},
]};
const partner={id:'partner',role:'supporting',references:[{id:'partner',view:'side',framing:'medium'}]};
const white={id:'white',characterId:'lead',clothing:'white tailored suit',footwear:'loafers',accessories:'hoops',fabric:'linen',movement:'curves as sleeves bend',references:[{id:'white1',view:'front'}]};
const red={id:'red',characterId:'lead',clothing:'red silk suit',fabric:'silk',references:[{id:'red1',view:'rear'}]};
const fixture=(overrides={})=>({characters:[lead,partner],wardrobe:[white,red],shots:[
 {id:'a',cast:[{characterId:'lead',wardrobeId:'white',view:'front',framing:'close-up',expression:'confident'},{characterId:'partner'}]},
 {id:'b',cast:[{characterId:'lead',wardrobeId:'red',view:'rear',framing:'full-body'}],approvedWardrobeChanges:[{characterId:'lead',from:'white',to:'red',reason:'Change during approved cut to afterparty'}]},
 {id:'c',cast:[{characterId:'lead',view:'side',framing:'full-body'}]},
],...overrides});
const has=(r,code,sev)=>r.issues.some(i=>i.code===code&&i.severity===sev);

test('canonical character views, independent cast, expression references and planned wardrobe changes',()=>{
 const r=buildVisualBibles(scenes,refs,fixture());
 assert.equal(r.issues.filter(i=>i.severity==='block').length,0);
 assert.deepEqual(r.characters[0].coverage.missingViews,[]);
 assert.deepEqual(r.characters[0].coverage.missingFraming,[]);
 assert.deepEqual(r.shots[0].cast[0].expressionReferenceIds,['lead1']);
 assert.deepEqual(r.shots[0].cast[0].wardrobeReferenceIds,['white1']);
 assert.equal(r.shots[0].cast[1].characterId,'partner');
 assert.equal(r.shots[1].cast[0].wardrobeContinuity,'authorized-change');
 assert.equal(r.shots[2].cast[0].wardrobeId,'red');
 assert.deepEqual(r.shots[2].cast[0].identityReferenceIds,['lead3']);
 assert.equal(r.wardrobe[0].movement,'curves as sleeves bend');
 assert.equal(r.identityMeasurement,'not-run');
 assert.ok(!JSON.stringify(r).includes('/private'));
});

test('unsupported wardrobe changes block, without poisoning later carry state',()=>{
 const canon=fixture();
 delete canon.shots[1].approvedWardrobeChanges;
 const r=buildVisualBibles(scenes,refs,canon);
 assert.ok(has(r,'UNAPPROVED_WARDROBE_DRIFT','block'));
 assert.equal(r.shots[1].cast[0].wardrobeContinuity,'unexpected-change');
 assert.equal(r.shots[2].cast[0].wardrobeId,'white');
});

test('unapproved or shared ambiguous character references block',()=>{
 const canon=fixture({characters:[lead,{...partner,references:[{id:'lead1',view:'front'},{id:'missing',view:'front'}]}]});
 const r=buildVisualBibles(scenes,refs,canon);
 assert.ok(has(r,'AMBIGUOUS_CHARACTER_REFERENCE','block'));
 assert.ok(has(r,'UNAPPROVED_REFERENCE','block'));
 assert.deepEqual(r.characters[1].references,[]);
 assert.ok(has(buildVisualBibles(scenes,refs.map(x=>({...x,approved:x.id!=='lead1'})),fixture()),'UNAPPROVED_REFERENCE','block'));
});

test('inventory alone never establishes identity or look provenance',()=>{
 const r=buildVisualBibles(scenes,refs);
 assert.equal(r.characters.length,0);
 assert.equal(r.shots[0].status,'unreviewed');
 assert.ok(has(r,'CHARACTER_CANON_UNREVIEWED','review'));
 assert.equal(r.identityMeasurement,'not-run');
});

test('selected scene reference scope prevents cross-angle and expression overclaims',()=>{
 const r=buildVisualBibles(scenes.map(s=>s.id==='a'?{...s,policy:{referenceIds:['lead4']}}:s),refs,fixture());
 assert.ok(has(r,'MISSING_SHOT_IDENTITY_REFERENCE','review'));
 assert.ok(has(r,'UNREFERENCED_EXPRESSION','review'));
 assert.deepEqual(r.shots[0].cast[0].fallbackIdentityReferenceIds,['lead4']);
 assert.deepEqual(r.shots[0].cast[0].expressionReferenceIds,[]);
});

test('wrong character wardrobe, unattached approvals and malformed scene sequence block',()=>{
 const canon=fixture();
 canon.shots[1].cast[0].characterId='partner';
 const r=buildVisualBibles(scenes,refs,canon);
 assert.ok(has(r,'WRONG_CHARACTER_WARDROBE','block'));
 assert.ok(has(r,'UNTETHERED_WARDROBE_CHANGE_APPROVAL','block'));
 assert.ok(has(buildVisualBibles([...scenes].reverse(),refs,canon),'INVALID_VISUAL_BIBLE_INPUT','block'));
});

test('one image cannot evidence two different costume looks',()=>{
 const r=buildVisualBibles(scenes,refs,fixture({wardrobe:[white,{...red,references:[{id:'white1',view:'front'}]}]}));
 assert.ok(has(r,'AMBIGUOUS_WARDROBE_REFERENCE','block'));
 assert.deepEqual(r.wardrobe[1].references,[]);
});

test('preparation prioritizes blocked-by-coverage shots and never forges references',()=>{
 const scoped=scenes.map(s=>s.id==='a'?{...s,referenceIds:['lead4']}:s);
 const result=buildVisualBibles(scoped,refs,fixture());
 assert.equal(result.assetPreparation[0].shotId,'a');
 assert.equal(result.assetPreparation[0].expression,'confident');
 assert.match(result.assetPreparation[0].action,/matching owned image/);
 assert.ok(!Object.hasOwn(result.assetPreparation[0],'image'));
});
