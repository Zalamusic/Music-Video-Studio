import assert from 'node:assert/strict';
import {customerVideoPriceCents as price} from './customer-pilot-price.mjs';
import {videoPricingRows,videoPriceCents} from './public/cutloopz-video-pricing.js';
import {discountedPriceCents} from './customer-loyalty-policy.mjs';
for(const [length,expected] of [[10,599],[15,799],[20,999],[30,1499],[60,2499],[65,7999],[120,7999],[360,7999]]){
 assert.equal(price('live',length),expected);
 assert.equal(price('sandbox',length),expected);
 assert.equal(videoPriceCents(length),expected);
}
for(const length of [undefined,0,5,11,25,35,45,55,61,64,359,361,365,1800,'10'])assert.throws(()=>price('live',length),/Choose 10/);
assert.deepEqual(videoPricingRows().map(t=>t.price),['$5.99','$7.99','$9.99','$14.99','$24.99','$79.99']);
assert.equal(discountedPriceCents(price('live',60)),1999);
assert.equal(discountedPriceCents(price('live',65)),6399);
assert.throws(()=>price('unknown',15));
console.log('Shared pricing catalog: five approved short tiers and full-length up to six minutes. Sandbox/live prices, rejected values, and reward math verified.');
