import assert from 'node:assert/strict';
import {proposeStoryboard} from './customer-storyboard-proposal.mjs';
const d={id:'draft',durationSeconds:120,creativeDirection:'Confident luxury private jet arrival',format:'vertical'};
const a={draftId:d.id,beats:Array.from({length:24},()=>({vocalActivity:true})),music:{scenes:[{startSeconds:0,endSeconds:60,intensity:'low'},{startSeconds:60,endSeconds:120,intensity:'high'}]}};
const p=proposeStoryboard(d,a);assert.equal(p.beats.length,24);assert.equal(p.beats[0].storySuggestion.audioIntensity,'low');assert.equal(p.beats[23].storySuggestion.audioIntensity,'high');assert.ok(p.beats.every(b=>b.singing===null&&b.action.length<=2000));assert.ok(new Set(p.beats.map(b=>b.action)).size>3);assert.equal(p.approved,false);assert.ok(p.storyWarnings.some(w=>w.includes('No lyrics')));console.log('PASS story integration: 24 scenes, audio intensity, varied actions, review gates');
