import assert from 'node:assert/strict';
import {customerVideoPriceCents as price} from './customer-pilot-price.mjs';
import {discountedPriceCents} from './customer-loyalty-policy.mjs';
for(const length of [15,30,55,60]){
 assert.equal(price('live',length),2499);
 assert.equal(price('sandbox',length),2499);
}
for(const length of [65,120,360])assert.equal(price('live',length),7999);
assert.equal(price('sandbox',65),6999);
assert.equal(discountedPriceCents(price('live',60)),1999);
assert.equal(discountedPriceCents(price('live',65)),6399);
assert.throws(()=>price('unknown',15));
console.log('Duration tiers, cutoff and reward math verified.');
