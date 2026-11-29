import assert from 'node:assert/strict';
import {cinematographyGuidance as g} from './intelligence/cinematography.mjs';
const s={size:'MCU',angle:'eye-level',movement:'push-in',lens:50,singing:true,continuity:Object.fromEntries(['identity','wardrobe','environment','props','actionProgress','screenDirection','lighting'].map(k=>[k,'preserve '+k]))};
assert.equal(g(), '');assert.match(g(s),/50mm/);assert.match(g(s),/mouth visible/);assert.match(g(s),/actionProgress/);assert.throws(()=>g({...s,lens:999}));assert.throws(()=>g({...s,size:'EWS'}));assert.throws(()=>g({...s,continuity:{}}));assert.throws(()=>g({...s,movement:'teleport'}));assert.match(g({...s,singing:false,size:'WS'}),/without inventing singing/);console.log('9 assertions passed');
