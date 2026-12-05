import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyWholeDecodedMix} from './intelligence/oacaa/final-mux-quality.mjs';
function sound(left=190,right=255){
 const bytes=Buffer.alloc(4*8000*10);
 for(let t=0;t<80000;t++){
  if(t>=32000&&t<48000)continue;
  bytes.writeInt16LE(Math.round(Math.sin(t*left*Math.PI*2/8000)*900),4*t);
  bytes.writeInt16LE(Math.round(Math.sin(t*right*Math.PI*2/8000)*1200),4*t+2);
 }
 return bytes;
}
test('the whole stereo score evidence detects channel changes and contamination between sparse check times',()=>{
 const original=sound(), same=verifyWholeDecodedMix(original,sound(),10);
 assert.equal(same.coveredSamplesPerChannel,80000);assert.equal(same.quietWindows,2);
 assert.throws(()=>verifyWholeDecodedMix(original,sound(255,190),10),/changed channel/);
 const contaminated=sound();contaminated.writeInt16LE(12000,4*39555+2);
 assert.throws(()=>verifyWholeDecodedMix(original,contaminated,10),/contaminates/);
 assert.throws(()=>verifyWholeDecodedMix(original,original.subarray(0,70000*4),10),/length/);
});
