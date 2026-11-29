import assert from 'node:assert/strict';
import {analyzeVocalStem} from './customer-vocal-intelligence.mjs';
const r=await analyzeVocalStem(process.argv[2],{durationSeconds:3});
assert.equal(r.performanceReviewed,false);assert.equal(r.intervals.length,1);assert.ok(Math.abs(r.intervals[0].startSeconds-1)<.11);assert.ok(Math.abs(r.intervals[0].endSeconds-2)<.11);
await assert.rejects(analyzeVocalStem(process.argv[2],{durationSeconds:5}),/duration mismatch/);
await assert.rejects(analyzeVocalStem('/nonexistent',{durationSeconds:3}),/decode failed/);
console.log('6 assertions passed');
