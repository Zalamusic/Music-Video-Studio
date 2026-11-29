import assert from 'node:assert/strict';
import {buildRealismInput} from './cutloopz-realism-profile.mjs';
const images=Array.from({length:6},(_,i)=>`https://v3.fal.media/artist${i}.jpg`), ambienceImages=Array.from({length:3},(_,i)=>`https://v3.fal.media/env${i}.jpg`);
const base={scene:'Walk naturally',images,audio:'https://v3.fal.media/song.wav',ambienceImages};
const p=buildRealismInput(base);assert.deepEqual(p.reference_image_urls,[...images,...ambienceImages]);assert.match(p.prompt,/environment and lighting only/);assert.throws(()=>buildRealismInput({...base,ambienceImages:[...ambienceImages,ambienceImages[0]]}),/Invalid ambience/);assert.throws(()=>buildRealismInput({...base,ambienceImages:['https://fal.media.evil.com/a']}),/Invalid ambience/);assert.deepEqual(buildRealismInput({...base,ambienceImages:[]}).reference_image_urls,images);console.log('5 provider payload assertions passed');
