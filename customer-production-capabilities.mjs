// The customer quote and paid planner use the same verified capability snapshot.
const PROVIDER_RULES={
 minimax:{variable:'CUTLOOPZ_MINIMAX_5S_USD',floor:.46},
 ltx:{variable:'CUTLOOPZ_LTX_5S_USD',floor:.51},
 kling:{variable:'CUTLOOPZ_KLING_5S_USD',floor:.53}
};
export const CAPABLE_ENGINES=Object.freeze(Object.keys(PROVIDER_RULES));
export function configuredProductionBudget(env=process.env){
 if(env.CUTLOOPZ_PRICING_VERIFIED!=='true')throw Error('Provider pricing verification required');
 const prices={};
 for(const [engine,rule] of Object.entries(PROVIDER_RULES)){
  const v=Number(env[rule.variable]);
  if(Number.isFinite(v)&&v>=rule.floor&&v<=40)prices[engine]=Math.ceil(v*1e6)/1e6;
 }
 if(!Object.keys(prices).length)throw Error('No provider has an eligible verified price');
 return {prices,maximumUSD:40};
}
export function productionMode(body={}){
 const productionStyle=body.productionStyle??body.performanceMode??'auto';
 const creativeDirectionMode=body.creativeDirectionMode??'obin';
 if(!['auto','performance','story','hybrid','short-film'].includes(productionStyle)||!['obin','vision','collaborative'].includes(creativeDirectionMode))throw Object.assign(Error('Choose an available creative direction and production style.'),{expose:true});
 return {productionStyle,creativeDirectionMode,performanceMode:productionStyle==='short-film'?'story':productionStyle};
}
export function affordableOrderBudget(budget,durationSeconds,maximumUSD,productionStyle){
 const windowCount=durationSeconds/5;
 const prices=Object.fromEntries(Object.entries(budget.prices).filter(([,v])=>
  Math.ceil(v*1e6)*windowCount<=Math.floor(maximumUSD*1e6)));
 if(['story','short-film'].includes(productionStyle))delete prices.ltx;
 const hasNarrative=Object.hasOwn(prices,'minimax')||Object.hasOwn(prices,'kling');
 const hasPerformance=Object.hasOwn(prices,'ltx');
 const actionable=reason=>Object.assign(Error(reason),{expose:true});
 if(productionStyle==='performance'&&!hasPerformance)throw actionable('Visible performance is unavailable at this duration. Choose Story or try a shorter length.');
 if(productionStyle==='hybrid'&&(!hasPerformance||!hasNarrative))throw actionable('Performance + Story needs both production routes. Choose an available style or try a shorter length.');
 if(['story','short-film'].includes(productionStyle)&&!hasNarrative)throw actionable('Story production is unavailable at this duration. Try a shorter length.');
 if(productionStyle==='auto'&&!hasNarrative&&!hasPerformance)throw actionable('No production route is available at this duration. Try a shorter length.');
 return {prices,maximumUSD,hasNarrative,hasPerformance};
}
