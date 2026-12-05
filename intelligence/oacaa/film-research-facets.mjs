// These stable, anonymous catalogue values are the only additional creative
// signal permitted in outbound search. Customer strings are never copied.
const subgenres=Object.freeze({
 rnb:{'neo-soul':'neo soul','alternative-rnb':'alternative R&B','contemporary-rnb':'contemporary R&B','new-jack-swing':'new jack swing'},
 'hip-hop':{'boom-bap':'boom bap',trap:'trap',drill:'drill','conscious-rap':'conscious rap'},
 pop:{'dance-pop':'dance pop','synth-pop':'synth pop','indie-pop':'indie pop'},
 rock:{'alternative-rock':'alternative rock','indie-rock':'indie rock','punk-rock':'punk rock'},
 electronic:{house:'house music',techno:'techno',ambient:'ambient electronic','drum-and-bass':'drum and bass'},
 afrobeats:{'afro-fusion':'Afro fusion',amapiano:'amapiano'}, latin:{reggaeton:'reggaeton','latin-pop':'Latin pop',salsa:'salsa'},
 jazz:{bebop:'bebop','smooth-jazz':'smooth jazz'},country:{americana:'Americana','country-pop':'country pop'},
 gospel:{'contemporary-gospel':'contemporary gospel'},soul:{'neo-soul':'neo soul','classic-soul':'classic soul'},
 alternative:{'alternative-rock':'alternative rock','indie-pop':'indie pop'},
});
export const FILM_RESEARCH_STYLES=Object.freeze({
 'performance-led':'musical performance staging','story-led':'narrative visual storytelling','abstract':'experimental film imagery',
 'dance-led':'dance choreography','hybrid':'intercut performance and narrative','documentary':'documentary camera craft',
});
export const FILM_RESEARCH_AESTHETICS=Object.freeze({
 noir:'film noir lighting',naturalistic:'naturalistic location lighting',surreal:'surreal cinematography',
 'high-key':'high key lighting','low-key':'low key lighting',silhouette:'silhouette lighting',
 kinetic:'dynamic movement',intimate:'intimate portrait composition',
});
const styleAliases=Object.freeze({
 performance:'performance-led','performance-led':'performance-led',narrative:'story-led','story-led':'story-led','story-led-narrative':'story-led',
 abstract:'abstract',experimental:'abstract',dance:'dance-led','dance-led':'dance-led',hybrid:'hybrid',documentary:'documentary',
});
const aliases=Object.freeze({
 'neosoul':'neo-soul','r-and-b':'rnb','alternative-r-b':'alternative-rnb','contemporary-r-b':'contemporary-rnb',
 'alt-rnb':'alternative-rnb','alt-r-b':'alternative-rnb','boom-bap-hip-hop':'boom-bap','alt-rock':'alternative-rock',
 'synthpop':'synth-pop','afrofusion':'afro-fusion','dnb':'drum-and-bass','film-noir':'noir',
 'natural-light':'naturalistic','natural-lighting':'naturalistic','dreamlike':'surreal',
});
const token=x=>typeof x==='string'&&x.length<=60?x.normalize('NFKC').toLowerCase().trim().replace(/&/g,'-').replace(/[ _-]+/g,'-'):'';
const key=x=>{const t=token(x);return Object.hasOwn(aliases,t)?aliases[t]:t;};
export function filmFacetTerms({genre,subgenre,style,aesthetic}={}){
 const genreTerms=Object.hasOwn(subgenres,genre)?subgenres[genre]:null;
 const mappedSub=genreTerms&&typeof subgenre==='string'&&Object.hasOwn(genreTerms,subgenre)?genreTerms[subgenre]:'';
 const mappedStyle=typeof style==='string'&&Object.hasOwn(FILM_RESEARCH_STYLES,style)?FILM_RESEARCH_STYLES[style]:'';
 const mappedAesthetic=typeof aesthetic==='string'&&Object.hasOwn(FILM_RESEARCH_AESTHETICS,aesthetic)?FILM_RESEARCH_AESTHETICS[aesthetic]:'';
 if((subgenre!==undefined&&!mappedSub)||(style!==undefined&&!mappedStyle)||(aesthetic!==undefined&&!mappedAesthetic))return null;
 return {subgenre:mappedSub,style:mappedStyle,aesthetic:mappedAesthetic};
}
export function normalizeFilmResearchFacets({genre,subgenre,productionStyle,vibe}={}){
 const sg=key(subgenre), s=key(productionStyle), a=key(vibe);
 const style=Object.hasOwn(styleAliases,s)?styleAliases[s]:undefined;
 return {...(sg&&filmFacetTerms({genre,subgenre:sg})?{subgenre:sg}:{}),
  ...(style?{style}:{}),...(a&&filmFacetTerms({genre,aesthetic:a})?{aesthetic:a}:{})};
}
