// Separate free public-catalog work from customer HTTP latency and billable effects.
// Only a narrow set of enums can leave the staging process. Never pass a brief,
// session, title, lyrics, media, receipt, routing credentials or provider result.
import {openFilmResearchQueue} from './film-research-queue.mjs';
import {normalizeFilmGenre} from './film-memory.mjs';
import {normalizeFilmResearchFacets} from './film-research-facets.mjs';

const domains={
 'vocal-windows-missing':['music','rhythm'],
 'background-role-lacks-approved-independent-direction':['performance','blocking'],
 'cut-outside-music-cue-tolerance':['editing','rhythm'],
 'creative-interpretation-needs-semantic-review':['storyboard','coverage'],
 'visual-identity-and-fabric-not-measured':['wardrobe','identity'],
 'source-spans-exceed-verified-mock-budget':['editing','cost'],
 'footage-continuity-failed':['spatial-continuity','continuity'],
 'generator-capability-unqualified':['camera-motion','coverage'],
 'research-needs-revalidation':['media-qc','continuity'],
};
const fallback=['cinematography','composition'];
const triggers=new Set(['knowledge-gap','specialist-gap','repeated-quality-failure','generator-capability','revalidation']);
export function filmResearchIntent({genre,subgenre,vibe,issues=[],trigger='knowledge-gap',productionStyle,preferences}={}){
 if(!triggers.has(trigger)||preferences==='vision')return null;
 const keys=Array.isArray(issues)?issues.slice(0,32).map(x=>typeof x==='string'?x:x?.code):[];
 // Skip universally emitted disclaimers when looking for a measured planning gap.
 const key=keys.find(k=>Object.hasOwn(domains,k)&&!['creative-interpretation-needs-semantic-review','visual-identity-and-fabric-not-measured'].includes(k));
 if(!key&&trigger!=='knowledge-gap')return null;
 const [discipline,focus]=key?domains[key]:productionStyle==='performance'?['performance','rhythm']:fallback;
 const canonicalGenre=normalizeFilmGenre(genre)??'general';
 const facets=normalizeFilmResearchFacets({genre:canonicalGenre,subgenre,productionStyle,vibe});
 return {genre:canonicalGenre,discipline,focus,trigger,format:trigger==='knowledge-gap'?'breakdown':'technical',
  source:discipline==='music'||discipline==='performance'?'commons':'crossref',...facets};
}

export function startFilmResearchRuntime({root,env=process.env,intervalMs=60000,clock=Date.now,onFailure=()=>{},discoverer}={}){
 if(env.CUTLOOPZ_OACAA_FILM_RESEARCH_QUEUE_ENABLED!=='true'||env.CUTLOOPZ_OACAA_FILM_DISCOVERY_ENABLED!=='true')return null;
 if(!Number.isSafeInteger(intervalMs)||intervalMs<200||intervalMs>3600000)throw Error('Invalid Film School polling interval');
 const q=openFilmResearchQueue({root,env,clock}), abort=new AbortController();
 let active=null,closed=false;
 const check=()=>{
  if(closed||active)return active;
  active=Promise.resolve().then(()=>q.runNext({signal:abort.signal,discoverer}))
    .catch(()=>{onFailure();return {status:'private-research-held'};}).finally(()=>{active=null;});
  return active;
 };
 const timer=setInterval(check,intervalMs);timer.unref();
 return Object.freeze({
  enqueueFor(input){
   if(closed)return {status:'disabled'};
   const candidate=filmResearchIntent(input);
   return candidate?q.enqueue(candidate):{status:'no-eligible-gap'};
  },
  check,
  async close(){
   if(closed)return;closed=true;clearInterval(timer);abort.abort();await active;q.close();
  },
 });
}
