import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareContactSheet,renderContactSheet} from './intelligence/visual-contact-sheet.mjs';

const lead=(position,progress)=>({actorId:'lead',actionId:'approach',progress,position});
const shot=(options={})=>({
 id:'scene-1',startMs:0,endMs:4750,objective:'Carry the approach into the next cut.',environmentId:'gate',
 roomBounds:[-2,0,10,6],opening:{lightKey:'door practical',cameraSide:'left',actors:[lead([-2,0],.1)]},
 closing:{lightKey:'door practical',cameraSide:'left',actors:[lead([4,3],.6)]},
 camera:{size:'MWS',angle:'eye-level',movement:'tracking',lens:35},lighting:'Keep key at the gate.',color:'Amber and blue.',
 section:'verse',energy:'medium',boundary:'onset',lipSync:'none',
 transition:{transition:'match-cut',durationMs:120},referenceIds:['ref-1','ref-1','ref-2'],
 backgroundGuidance:['Server walks beyond the lead’s path.'],status:'blocking-checked',...options
});

test('opening and closing as timed room schematics normalize positions and keep movement linked',()=>{
 const result=prepareContactSheet([shot()]);
 assert.equal(result.kind,'schematic-not-generated');
 assert.equal(result.version,1);
 const a=result.shots[0];
 assert.deepEqual(a.opening.actors,[{actorId:'lead',actionId:'approach',progress:.1,position:[0,0],trajectoryEnd:[.5,.5]}]);
 assert.equal(a.roomAspect,2);
 assert.equal(a.closing.atMs,4750);
 assert.deepEqual(a.closing.actors[0].position,[.5,.5]);
 assert.equal(a.closing.actors[0].trajectoryEnd,null);
 assert.deepEqual(a.referenceIds,['ref-1','ref-2']);
 assert.equal(a.transitionDurationMs,120);
});

test('missing layouts and out-of-bounds poses remain unplaced, never clipped to a plausible mark',()=>{
 let a=prepareContactSheet([shot({roomBounds:null})]).shots[0];
 assert.equal(a.roomAspect,null);
 assert.equal(a.opening.actors[0].position,null);
 a=prepareContactSheet([shot({closing:{actors:[lead([20,12],.6)]}})]).shots[0];
 assert.deepEqual(a.opening.actors[0].position,[0,0]);
 assert.equal(a.closing.actors[0].position,null);
 assert.equal(a.opening.actors[0].trajectoryEnd,null);
 assert.match(renderContactSheet([shot({roomBounds:null})]),/Layout not supplied/);
});

test('private SVG escapes all labels and contains neither scripts nor linkable media',()=>{
 const payload='<script><![CDATA[evil]]></script> & "onload=\"oops\""\u0000\uFFFE';
 const svg=renderContactSheet([shot({objective:payload,lighting:payload,environmentId:payload,opening:{cameraSide:'left',lightKey:payload,actors:[
  {actorId:payload,actionId:payload,position:[3,2],progress:0}
 ]},section:payload,referenceIds:[payload]})]);
 assert.match(svg,/&lt;script&gt;/);
 assert.match(svg,/&amp; &quot;/);
 assert.match(svg,/Not generated footage/);
 assert.match(svg,/\bOPEN\b.*0:00\.000/);
 assert.match(svg,/\bCLOSE\b.*0:04\.750/);
 assert.doesNotMatch(svg,/<(?:script|iframe|image|foreignObject)\b|href\s*=|\u0000|\uFFFE/i);
});

test('timeline widths represent actual variable cuts and annotate cue, route-independent camera and transition',()=>{
 const svg=renderContactSheet([shot(),shot({id:'scene-2',startMs:4750,endMs:17000,boundary:'section',status:'blocked'})]);
 assert.match(svg,/scene-1 0:00\.000–0:04\.750 · onset/);
 assert.match(svg,/scene-2 0:04\.750–0:17\.000 · section/);
 assert.match(svg,/Camera: MWS \/ eye-level \/ tracking \/ 35 mm/);
 assert.match(svg,/Edit: match-cut \/ 120 ms · Lip sync: none/);
 assert.match(svg,/Approved refs: ref-1, ref-2/);
 const widths=[...svg.matchAll(/<rect x="[^"]+" y="79" width="([\d.]+)" height="10" fill="#(?:8BDCBB|FF9E9A)"/g)].map(m=>Number(m[1]));
 assert.equal(widths.length,2);
 assert.ok(widths[1]>widths[0]*2.5);
});

test('invalid IDs, timing overlap, duplicate IDs, and oversized boards are refused',()=>{
 assert.throws(()=>renderContactSheet(Array(73).fill(shot())),/shot count/);
 assert.throws(()=>prepareContactSheet([shot({id:'<scene>'})]),/timeline or shot ID/);
 assert.throws(()=>prepareContactSheet([shot(),shot({startMs:4750,endMs:8900})]),/timeline or shot ID/);
 assert.throws(()=>prepareContactSheet([shot(),shot({id:'scene-2',startMs:1000,endMs:8100})]),/timeline or shot ID/);
 assert.match(renderContactSheet([]),/No opening or closing panels/);
});
