const token=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,31}$/.test(v);
function line(v,max=140){if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f]/.test(v))throw Error('Invalid Obin directing note');return v.trim();}
export function validateBlocking(value,previous,index){
 if(value==null){if(previous)throw Error('Missing Obin shot direction');return null;}
 if(!value||typeof value!=='object'||!token(value.lookId)||!token(value.locationId)||!Array.isArray(value.extras)||value.extras.length>3||typeof value.changeLook!=='boolean'||typeof value.carryAction!=='boolean')throw Error('Invalid Obin blocking');
 if(index===0&&(value.changeLook||value.carryAction))throw Error('First shot must establish the scene');
 if(index>0&&!previous)throw Error('Incomplete Obin blocking');
 if(previous&&(value.changeLook!==(previous.lookId!==value.lookId)||value.carryAction&&(value.changeLook||previous.locationId!==value.locationId)))throw Error('Unmotivated wardrobe change or invalid continuation');
 const wardrobe=line(value.wardrobe),setting=line(value.setting);
 if(previous?.lookId===value.lookId&&previous.wardrobe!==wardrobe)throw Error('A wardrobe description changed without a planned change');
 if(previous?.locationId===value.locationId&&previous.setting!==setting)throw Error('A location description changed without a planned cut');
 if(value.castPolicy!==undefined&&(value.castPolicy!=='solo'||value.extras.length))throw Error('Invalid solo casting policy');
 const ids=new Set();
 const extras=value.extras.map(e=>{
  if(!e||!token(e.id)||ids.has(e.id))throw Error('Invalid or duplicate extra');
  ids.add(e.id);
  return {id:e.id,activity:line(e.activity,100),trigger:line(e.trigger,80),reaction:line(e.reaction,100)};
 });
 return {lookId:value.lookId,locationId:value.locationId,changeLook:value.changeLook,carryAction:value.carryAction,wardrobe,setting,atmosphere:line(value.atmosphere),start:line(value.start),end:line(value.end),body:line(value.body),extras,...(value.castPolicy?{castPolicy:value.castPolicy}:{})};
}
export function sceneryBrief(draft,analysis){
 const audio=analysis.guidance?.audio, music=analysis.music??{};
 const genre=String(draft.genre||analysis.guidance?.genre?.value||'').slice(0,100);
 return {genre,genreSource:draft.genre?'artist':analysis.guidance?.genre?.source??'unknown',
  vibe:String(draft.vibe??'').slice(0,120),
  brief:String(draft.creativeDirection??'').slice(0,1800),
  bpm:Number.isFinite(audio?.tempoBpm)?audio.tempoBpm:music.bpmEstimate??null,
  energy:Array.isArray(audio?.energySegments)?audio.energySegments.slice(0,100):[],
  scenes:Array.isArray(music.scenes)?music.scenes.slice(0,100).map(s=>({startSeconds:s.startSeconds,endSeconds:s.endSeconds,energy:s.energy,mood:s.mood})):[],
  editorialRule:'Explicit setting and mood win. Otherwise pick locations, textures, practical lighting and atmosphere from the mood, energy arc, lyric themes and genre blend; never assume a genre dictates a setting, cast, or styling. Keep one geography for shots in the same location. Use contrast only when the song or story earns it.'};
}
export function blockingPrompt(b,previous){
 if(!b)return '';
 return [
  `SETTING: ${b.setting}. ${b.atmosphere}.`,
  `WARDROBE: ${b.wardrobe}. Preserve the lead's face, hair, and body proportions. ${b.changeLook?'The new look is already on at the opening frame; no wardrobe morph.':'Do not change the established look.'}`,
  `BLOCKING: ${b.carryAction?`Carry forward the previous ending: ${previous.end}. `:'Begin from the planned camera cut. '}Start: ${b.start}. Movement: ${b.body}. Finish: ${b.end}.`,
  b.castPolicy==='solo'?'CAST: Only the lead is visible. No other readable face, reflection, or background performer.':b.extras.length?'FEATURED EXTRAS: '+b.extras.map(e=>`${e.id}: already ${e.activity}; notices when ${e.trigger}; responds ${e.reaction}`).join(' | ')+'. Unfeatured patrons continue their own activity.':'Unfeatured people continue unrelated activities; no synchronized reactions.',
  'Keep feet planted between steps, transfer weight naturally, and allow small settling motions in fabric and posture. Show reciprocal contact and independent timing; no action resets.'
 ].join('\n');
}
export function analyzeEditorial(beats,songBeats){
 const grid=Array.isArray(songBeats)?songBeats.filter(v=>Number.isFinite(v)&&v>=0).slice(0,5000):[];
 return beats.map((b,i)=>{
  const can=i>0&&!b.singing&&!beats[i-1].singing&&b.blocking&&beats[i-1].blocking;
  const nearest=can?grid.reduce((best,t)=>Math.abs(t-b.startSeconds)<Math.abs(best-b.startSeconds)?t:best,Infinity):Infinity;
  const f=Number.isFinite(nearest)?Math.round((nearest-b.startSeconds)*24):0;
  return {...b,edit:{...b.edit,beatCutFrames:Math.abs(f)<=3?f:0}};
 });
}
