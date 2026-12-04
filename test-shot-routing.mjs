import assert from 'node:assert/strict';
import {routeShot} from './intelligence/shot-routing.mjs';
assert.equal(routeShot({singing:false},0).engine,'minimax');
assert.equal(routeShot({singing:true},1).engine,'ltx');
assert.notEqual(routeShot({singing:false},0).cinematography.movement,routeShot({singing:false},1).cinematography.movement);
assert.equal(routeShot({singing:true,cinematography:{size:'CU'}},1).cinematography.size,'CU');
console.log('Shot routing assertions passed');
