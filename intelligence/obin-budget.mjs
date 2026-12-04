// Trusted operator prices only; integer microdollars avoid floating-point cap drift.
export function productionBudget(env=process.env){
 if(env.CUTLOOPZ_PRICING_VERIFIED!=='true')return null;
 const prices={minimax:Number(env.CUTLOOPZ_MINIMAX_5S_USD),ltx:Number(env.CUTLOOPZ_LTX_5S_USD)};
 if(Object.values(prices).some(v=>!Number.isFinite(v)||v<=0||v>40||Math.round(v*1e6)<1))throw Error('Invalid verified engine prices');
 return {prices,maximumUSD:40};
}
export function estimateDirection(engines,budget){
 if(!budget||!Array.isArray(engines)||!engines.length)throw Error('Verified budget required');
 const units=engines.map(e=>{if(!Object.hasOwn(budget.prices,e))throw Error('Unknown engine');const v=budget.prices[e];if(!Number.isFinite(v)||v<=0)throw Error('Invalid engine price');return Math.ceil(v*1e6);});
 const total=units.reduce((a,b)=>a+b,0);
 if(total>Math.floor(budget.maximumUSD*1e6))throw Error('Render budget exceeded');
 return {estimatedUSD:total/1e6,maximumUSD:budget.maximumUSD,sceneCostsUSD:units.map(v=>v/1e6)};
}
