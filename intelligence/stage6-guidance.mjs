import {retrieveShotResearch} from './stage6-research.mjs';
import {retrieveLyrics} from './stage6-lyrics.mjs';
import {classifyGenre} from './stage6-genre.mjs';
import {analyzeStage6Audio} from './stage6-audio.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {getHumanIntelligence} from './human-intelligence-bridge.mjs';
const run=promisify(execFile);
const clean=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
export async function collectGuidance(songPath, draft={}, transcription=null){
 let lyrics='',genre='',title=clean(draft.title,120),artist=clean(draft.artistName,120);
 try{const {stdout}=await run('ffprobe',['-v','error','-show_entries','format_tags','-of','json',songPath],{timeout:10000,maxBuffer:1024*1024});const tags=Object.fromEntries(Object.entries(JSON.parse(stdout).format?.tags||{}).map(([k,v])=>[k.toLowerCase(),v]));lyrics=clean(tags.lyrics||tags.unsyncedlyrics||tags.uslt,16000);genre=clean(tags.genre,100);title=title||clean(tags.title,120);artist=artist||clean(tags.artist,120);}catch{}
 let source=lyrics?'embedded_metadata':'unavailable';
 if(clean(draft.lyrics,12000)){lyrics=clean(draft.lyrics,12000);source='artist_supplied';}
 if(!lyrics){lyrics=await retrieveLyrics({title,artist});if(lyrics)source='authorized_provider';}
 if(!lyrics&&clean(transcription,12000)){lyrics=clean(transcription,12000);source='vocal_transcription_unreviewed';}
 let research=null;try{const h=getHumanIntelligence();research={mode:'reference_only',profileCount:h.motionProfiles.length,rendererControlVerified:false};}catch{}
 const audio=await analyzeStage6Audio(songPath);
 const classification=await classifyGenre(songPath);
 const top=classification.candidates[0];
 const accepted=top&&top.score>=0.65;
 return {audio,genre:{value:genre||(accepted?top.label:null),source:genre?'embedded_metadata':accepted?'audio_classifier':'unknown',classification},title,lyrics:{text:lyrics?.slice(0,12000)||null,source},research,rendererControl:false};
}
export function shotGuidance(context,scene,concept){
 const hints=[];const genre=context?.genre?.value?.toLowerCase()||'';
 if(/r&b|soul/.test(genre))hints.push('Favor expressive, natural performance and fluid framing when consistent with the concept.');
 else if(/hip.hop|rap|trap/.test(genre))hints.push('Favor confident performance and motivated rhythmic framing when consistent with the concept.');
 if(context?.research)hints.push(...retrieveShotResearch(scene,concept).map(r=>r.advice));
 return hints.join(' ');
}
