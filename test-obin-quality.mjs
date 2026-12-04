import assert from 'node:assert/strict';
import {createQualityReviewer,validateQuality} from './intelligence/obin-quality.mjs';
assert.equal(createQualityReviewer({env:{}}),null);
assert.throws(()=>validateQuality({verdict:'pass',issues:['distortion']}));
assert.throws(()=>validateQuality({verdict:'unknown',issues:[]}));
let count=0;
const review=createQualityReviewer({env:{OPENAI_API_KEY:'test',CUTLOOPZ_OBIN_MODEL:'test'},extract:async()=>{count++;return Buffer.from('sample');},fetchImpl:async (_,opts)=>{assert.equal(JSON.parse(opts.body).messages[1].content.length,4);return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({verdict:'review',issues:['visible distortion']})}}]})};}});
assert.equal((await review({file:'test',clip:{number:1,durationSeconds:5}})).verdict,'review');assert.equal(count,3);console.log('OBIN quality tests passed');
