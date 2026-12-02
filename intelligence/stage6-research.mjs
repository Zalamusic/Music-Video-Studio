import {loadApprovedKnowledge,searchApprovedKnowledge} from './stage6-knowledge.mjs';
// Curated advisory rules, not trained motion control or external dataset retrieval.
const rules = Object.freeze([
 {id:'interaction',pattern:/hug|embrace|greet|handshake|toast|friend/i, advice:'Show reciprocal reactions and natural contact; complete the interaction before advancing.'},
 {id:'locomotion',pattern:/walk|stairs|climb|enter|exit|turn/i,advice:'Maintain natural weight transfer and travel direction; continue from the previous ending position.'},
 {id:'performance',pattern:/sing|perform|vocal|lip.sync/i,advice:'Use unobstructed facial framing when singing is approved; preserve reviewed vocal timing.'},
 {id:'ensemble',pattern:/crowd|extras|friends|group|club|party/i,advice:'Keep recurring supporting characters distinct and consistent; allow independent background reactions.'},
 {id:'environment',pattern:/rain|night|window|interior|exterior|light/i,advice:'Maintain motivated lighting, reflections and environmental continuity.'}
]);
export function retrieveShotResearch(scene={},concept=''){
 const action=String(scene.action||'').slice(0,2000);
 const context=[scene.location,scene.shot,concept].map(x=>String(x||'').slice(0,1000)).join(' ');
 const external=searchApprovedKnowledge(loadApprovedKnowledge(),scene,concept);
 const curated=rules.map(r=>({r,score:(r.pattern.test(action)?3:0)+(r.pattern.test(context)?1:0)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,2).map(({r})=>({id:r.id,advice:r.advice,source:'curated_cinematic_guidance',rendererControl:false}));
 return [...external,...curated].filter((r,i,a)=>a.findIndex(x=>x.id===r.id)===i).slice(0,2);
}
