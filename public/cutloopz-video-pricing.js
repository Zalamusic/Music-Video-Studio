// One USD catalog for Studio, public pricing, and verified server quotes.
export const SHORT_VIDEO_TIERS = Object.freeze([
 Object.freeze({seconds:10,cents:599}), Object.freeze({seconds:15,cents:799}),
 Object.freeze({seconds:20,cents:999}), Object.freeze({seconds:30,cents:1499}),
 Object.freeze({seconds:60,cents:2499})
]);
export const FULL_VIDEO_TIER=Object.freeze({minSeconds:65,maxSeconds:360,step:5,cents:7999});
export function videoPriceCents(seconds){
 if(!Number.isInteger(seconds))return null;
 const short=SHORT_VIDEO_TIERS.find(tier=>tier.seconds===seconds);
 if(short)return short.cents;
 const {minSeconds,maxSeconds,step,cents}=FULL_VIDEO_TIER;
 return seconds>=minSeconds&&seconds<=maxSeconds&&seconds%step===0?cents:null;
}
export const usd=cents=>'$'+(cents/100).toFixed(2);
export const durationLabel=seconds=>seconds<60?seconds+' seconds':Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
export function videoPricingRows(){
 return [...SHORT_VIDEO_TIERS.map(({seconds,cents})=>({label:seconds+' seconds',price:usd(cents)})),
  {label:'Full-length music video (up to 6 minutes)',price:usd(FULL_VIDEO_TIER.cents)}];
}
// Used by all public pricing surfaces. Text is created without HTML injection.
export function renderVideoPricing(root){
 if(!root)return;
 const list=document.createElement('dl');list.className='cutloopz-video-pricing-list';
 for(const {label,price} of videoPricingRows()){
  const item=document.createElement('div'),duration=document.createElement('dt'),amount=document.createElement('dd');
  duration.textContent=label;amount.textContent=price;item.append(duration,amount);list.append(item);
 }
 root.replaceChildren(list);
}
