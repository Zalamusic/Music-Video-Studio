import {createHash} from 'node:crypto';
export const isObject=x=>x!==null&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
export const stageId=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(x);
export const sha256=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
export const supportedKeys=(x,keys)=>isObject(x)&&Object.keys(x).every(k=>keys.includes(k));
export function canonicalJson(input){
 function enc(x,d=0){
  if(d>36)throw Error('Canonical input is too deeply nested');
  if(x===null||typeof x==='boolean'||typeof x==='string')return JSON.stringify(x);
  if(typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);
  if(Array.isArray(x))return '['+x.map(v=>enc(v,d+1)).join(',')+']';
  if(isObject(x)){
   const keys=Object.keys(x).sort();
   if(keys.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('Unsafe canonical property');
   return '{'+keys.filter(k=>x[k]!==undefined).map(k=>JSON.stringify(k)+':'+enc(x[k],d+1)).join(',')+'}';
  }
  throw Error('Canonical input must contain data only');
 }
 return enc(input);
}
export const fingerprint=x=>createHash('sha256').update(canonicalJson(x)).digest('hex');
export const minorUSD=x=>Number.isFinite(x)&&x>0&&x<=1000?Math.ceil(x*100-1e-8):null;
