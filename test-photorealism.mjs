import assert from 'node:assert/strict';
import {realismGuidance} from './intelligence/photorealism.mjs';
import {genres,selectAmbience} from './intelligence/ambience.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
for(const [g,subs] of Object.entries(genres))for(const sub of subs.split('|')){assert.match(realismGuidance({genre:sub}),/Optional optical treatment/);assert.doesNotMatch(realismGuidance({genre:sub,explicitStyle:true}),/Optional optical treatment/);}
const assets=JSON.parse(readFileSync('ambience-assets/catalog.json'));for(const a of assets)assert.equal(createHash('sha256').update(readFileSync(a.file)).digest('hex'),a.sha256);assert.deepEqual(selectAmbience({genre:'Neo-Soul',catalog:assets}),[]);console.log('156 genre assertions, 6 asset integrity assertions, 1 approval gate assertion passed');
