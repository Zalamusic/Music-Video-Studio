import {compareProviderEvidence} from './obin-provider-evidence.mjs';
// Deterministic fallback direction; explicit reviewed cinematography takes priority.
// Existing provider contracts remain unchanged; no unverified provider is dispatched.
export function routeShot(beat,index){
 const performance=[['MCU','eye-level','push-in',50],['MS','eye-level','tracking',35],['CU','eye-level','static',85]];
 const narrative=[['WS','eye-level','tracking',35],['MWS','eye-level','orbit',35],['MS','eye-level','tracking',50],['WS','high','pull-back',24]];
 const [size,angle,movement,lens]=(beat.singing?performance[Math.floor(index/2)%performance.length]:narrative[index%narrative.length]);
 const cinematography={size,angle,movement,lens,...beat.cinematography,singing:beat.singing,continuity:beat.continuity};
 const engine=beat.engine??(beat.singing?'ltx':'minimax');
 if(!['ltx','minimax','kling'].includes(engine)||(beat.singing&&engine!=='ltx'))throw Error('Invalid scene engine');
 return {engine,cinematography};
}

// Rank only verified and affordable candidates. These are compatibility rules,
// not a claim of measured quality or availability on the remote account.
export function routeManagedBeat(beat,prices,{reviews,format,genre,ocme}={}){
 const has=key=>Object.hasOwn(prices,key);
 if(beat.singing){
  if(!has('ltx'))throw Error('An audio-driven provider is required for visible singing');
  return {...beat,engine:'ltx',routing:{basis:'audio-driven-original-vocal',alternatives:[]}};
 }
 const candidates=[];
 const complex=Boolean(beat.blocking?.extras?.length||beat.blocking?.changeLook||/crowd|multi-person|choreograph|two people|wide reveal/i.test(beat.action));
 const continuity=beat.blocking?.carryAction===true&&!beat.blocking?.changeLook;
 if(has('minimax'))candidates.push({engine:'minimax',score:4+(complex?4:0)+(beat.engine==='minimax'?.25:0),basis:complex?'reference-conditioned-cast-or-wardrobe':'reference-conditioned-narrative'});
 if(has('kling'))candidates.push({engine:'kling',score:2+(continuity&&!complex?4:0)+(beat.engine==='kling'?.25:0),basis:continuity?'trusted-first-frame-continuity':'trusted-first-frame-narrative'});
 if(!candidates.length&&has('ltx'))candidates.push({engine:'ltx',score:0,basis:'audio-conditioned-coverage-no-visible-singing'});
 const scorecard=compareProviderEvidence(reviews,candidates.map(x=>x.engine),{format,task:complex?'ensemble':continuity?'continuity':'narrative'});
 if(scorecard)for(const option of candidates){
  // Bounded impact preserves strong contract/compatibility advantages. Cost remains a tiebreaker.
  option.score+=(scorecard[option.engine].mean-3)*0.8;
 }
 const task=complex?'ensemble':continuity?'continuity':'narrative';
 let memoryInfluenced=false;
 if(candidates.length>1&&typeof ocme?.routeScore==='function')for(const option of candidates){
  const delta=ocme.routeScore({engine:option.engine,format,task,genre});
  if(Number.isFinite(delta)&&delta!==0){option.score+=Math.max(-.35,Math.min(.35,delta));memoryInfluenced=true;}
 }
 candidates.sort((a,b)=>(b.score-a.score)||(prices[a.engine]-prices[b.engine]));
 if(!candidates.length)throw Error('No compatible narrative provider');
 const best=candidates[0];
 return {...beat,action:best.engine==='ltx'?'Instrumental or acting coverage: no lip movement that implies singing. '+beat.action.slice(0,1900):beat.action,engine:best.engine,routing:{basis:best.basis,evidence:scorecard?'matched-owner-reviews':'contract-compatibility',...(scorecard?{reviewCount:scorecard[best.engine].count}:{}),...(memoryInfluenced?{ocmeEvidence:'exact-revision-reviewed-bounded'}:{}),alternatives:candidates.slice(1).map(c=>c.engine)}};
}
