// Deterministic fallback direction; explicit reviewed cinematography takes priority.
// Existing provider contracts remain unchanged; no unverified provider is dispatched.
export function routeShot(beat,index){
 const performance=[['MCU','eye-level','push-in',50],['MS','eye-level','tracking',35],['CU','eye-level','static',85]];
 const narrative=[['WS','eye-level','tracking',35],['MWS','eye-level','orbit',35],['MS','eye-level','tracking',50],['WS','high','pull-back',24]];
 const [size,angle,movement,lens]=(beat.singing?performance[Math.floor(index/2)%performance.length]:narrative[index%narrative.length]);
 const cinematography={size,angle,movement,lens,...beat.cinematography,singing:beat.singing,continuity:beat.continuity};
 const engine=beat.engine??(beat.singing?'ltx':'minimax');
 if(!['ltx','minimax'].includes(engine)||(beat.singing&&engine!=='ltx'))throw Error('Invalid scene engine');
 return {engine,cinematography};
}
