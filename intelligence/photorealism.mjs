import {genres} from './ambience.mjs';
const profiles=['Controlled contrast and natural optical texture','Soft diffusion and natural skin highlights','Editorial clarity and motivated practical lighting','Organic motion blur and authentic directional light','Controlled highlight bloom and atmospheric depth','Rich natural textures and balanced skin exposure','Natural color separation and believable shadows','Organic texture and natural exposure','Subtle analog texture and soft highlight rolloff','Architectural depth and restrained cinematic contrast'];
export function realismGuidance({genre='',explicitStyle=false}={}){
 const g=String(genre).trim().toLowerCase();
 const index=Object.keys(genres).findIndex(k=>k.toLowerCase()===g||genres[k].split('|').some(s=>s.toLowerCase()===g));
 return ['Preserve requested visual style and reference identity. Maintain physically plausible lighting, reflections, anatomy, weight transfer, independent character timing, stable props and temporal continuity. Keep frames free of unintended text and graphics.',!explicitStyle&&index>=0?`Optional optical treatment, only when compatible with scene direction: ${profiles[index]}.`:''].filter(Boolean).join(' ');
}
