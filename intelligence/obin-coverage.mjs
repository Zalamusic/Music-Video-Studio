// Production coverage, not a renderer or a training claim. The units below are
// authored cinematic actions. Musical evidence selects their order and framing.
const shot=(purpose,camera,start,end,body)=>({purpose,camera,start,end,body});
const W=['WS','eye-level','tracking',28];
const R=['MWS','low','crane',32];
const Q=['MS','over-the-shoulder','static',65];
const I=['ECU','high','static',85];
const P=['MS','eye-level','tracking',50];
const T=['MWS','eye-level','orbit',40];
const C=['CU','eye-level','static',85];
const arcs={
 gallery:{
  setting:'Private listening salon: amber lamps, brass doors, a black stone console, and velvet seating',
  light:'Warm sconces key the skin; dim cobalt window light separates the silhouette',
  prop:'brass playback control',
  extras:[
   {id:'host',activity:'checking a sleeve at the stone console, in a dark tailored jacket',trigger:'the lead nods',reaction:'sets the sleeve flat and steps clear of the console'},
   {id:'seated-guest',activity:'talking quietly from the velvet banquette, natural curls and plum satin',trigger:'the host sets the sleeve down',reaction:'casts a brief side-eye, then turns back to finish the conversation'},
   {id:'server',activity:'placing water at a side table, short hair and cream vest',trigger:'a patron shifts in the seat',reaction:'waits for the chair to clear before moving'},
  ],
  shots:[
   shot('Show whose room this is before revealing who commands it',W,'Lead stands beside the brass door, facing screen-right','Lead rests the right hand on the stone console, facing screen-right','Reveal the salon laterally. The host steps aside on her nod; she closes the distance in two grounded steps.'),
   shot('Turn attention into an exchange, not a chorus of reactions',Q,'Lead rests the right hand on the stone console, facing screen-right','Lead releases the controller with hips angled toward the salon','Press the brass playback control; lift the eyeline only after the host moves, eyes arriving before the shoulders.'),
   shot('Resolve the exchange with ownership rather than another entrance',R,'Lead is set at the console with hips angled toward the salon','Lead settles weight on one hip, holding eye contact past the lens','Pivot from the console into the room, take one restrained beat-led step, then let the camera reveal who is still watching.'),
   shot('Change scale without changing time',I,'Lead’s hand hovers just above the brass playback control','Lead’s fingers leave the control on the accent','Use one insert: fingers lift, brass catches one practical reflection, and fabric continues to settle. No lip movement.'),
   shot('Let a social reaction answer the lead',T,'Lead stands at the far end of the stone console','Lead shifts onto the back foot, letting the background reaction finish','Arc a short distance across the lead’s far shoulder; one guest notices her, the rest stay in their own activity.'),
  ],
 },
 club:{
  setting:'Late-night lounge with a mirrored bar, occupied velvet booths, clear aisle, and an amber practical behind the lead',
  light:'Amber pendants and low cobalt edge light motivate shadow and consistent skin tone',
  prop:'lowball glass on the bar',
  extras:[
   {id:'bar-guest',activity:'finishing a conversation at the booth, with a cropped bob and a satin jacket',trigger:'the lead passes their booth',reaction:'gives a brief side-eye and returns to the conversation'},
   {id:'bartender',activity:'drying one glass at the counter, in a crisp cream shirt',trigger:'a guest signals at the bar',reaction:'sets the glass down, then slides it over without looking at camera'},
   {id:'booth-guest',activity:'setting a bag on the bench, wearing braids and a velvet jacket',trigger:'a server steps across the aisle',reaction:'tucks one foot under the seat to clear a path'},
  ],
  shots:[
   shot('Establish the lead’s destination and the crowd’s independent eyelines',W,'Lead is at the booth corner, facing screen-right toward the bar','Lead’s near hand reaches the bar edge beside the amber pendant','Track from the side as the lead passes the booth; keep two purposeful steps and leave space for the guest’s side-eye.'),
   shot('Make the bar encounter the scene’s turn',Q,'Lead’s near hand is at the bar edge beside the amber pendant','Lead slides weight onto the rear leg and turns the head toward the open floor','Let the bartender finish the existing action. Lead responds with a half smile and turns, hips following the eyes.'),
   shot('End on a stance that owns the room, not another walk-in',R,'Lead is planted by the bar facing the open floor','Lead holds a decisive eyeline with weight fully settled','Pan with a quarter-turn and a single beat-led shoulder accent; leave the guests behind the lead in separate activities.'),
   shot('Let a shared prop carry the cut',I,'Lead’s hand waits beside the amber reflection on the bar','Lead’s fingertips clear the glass and drop out of frame','Follow the hand briefly, not the crowd. One visible touch, then settle; no ornamental hand flourish.'),
   shot('Put depth and movement behind a steady lead',T,'Lead is at the aisle-side corner of the bar','Lead pauses beside the booth with weight planted','Use a short lateral arc as the lead shifts away from the counter; the guest finishes their own response off-axis.'),
  ],
 },
 quiet:{
  setting:'A glass atrium at blue hour with one warm reading light, stone bench, rain traces, and distant window reflections',
  light:'Diffuse blue window fill and a single warm lamp; let shadows fall naturally',
  prop:'folded note on the bench',
  extras:[],
  shots:[
   shot('Use distance to give the emotion somewhere to go',W,'Lead is seated at one end of the stone bench, looking toward the glass','Lead turns toward a folded note beside the warm practical','Slide slowly across window mullions; keep scale large enough to read the stillness and the small head turn.'),
   shot('Let the decision register before the hands move',Q,'Lead is turned toward the note, shoulders still','Lead rests the note back on the stone and releases one measured breath','Stay behind the near shoulder as the lead lifts one corner of the note, pauses, and leaves it in place.'),
   shot('Resolve privately rather than perform a big gesture',C,'Lead remains on the bench with the note out of the near eyeline','Lead holds a soft off-camera look in stillness','Hold eye level; let the expression soften on a breath, with only a blink and natural weight settling.'),
   shot('Use a physical detail to bridge a held note',I,'Lead’s fingertips are near the crease of the folded note','Lead lowers the note onto the stone with relaxed fingers','Show paper spring back and a small change of pressure in the fingers; avoid floating objects.'),
   shot('Return to geography after the intimate detail',P,'Lead is turned from the window toward the warm light','Lead remains seated, eyes returning beyond the glass','Make a restrained side move; reveal the window reflection without doubling or changing the lead.'),
  ],
 },
 studio:{
  setting:'Architectural studio with pale concrete, visible floor marks, a fixed lighting wall, and layered foreground columns',
  light:'Window-motivated key with restrained edge lighting; consistent projection and color',
  prop:'fixed column and floor mark',
  extras:[],
  shots:[
   shot('Show the layout and the spatial rule for the lead',W,'Lead stands beside the near column, weight planted','Lead lands on the open floor mark, angled screen-right','Ease past the column on a lateral move; two counted steps bring the lead to the floor mark.'),
   shot('Build a phrase with weight transfers, not endless forward steps',P,'Lead is on the floor mark, facing screen-right','Lead completes the turn and settles on the same mark','Cue an accent from hip to shoulder, turn a quarter, return weight to one planted foot; allow fabric to finish moving.'),
   shot('Release the movement cleanly',R,'Lead is on the floor mark after the turn','Lead holds a measured final eyeline without drifting','Pull sightlines wide to reveal the full posture; freeze only the camera at the finish, not the body.'),
   shot('Give the beat a short tactile answer',I,'Lead’s shoe is lifted slightly on the upbeat','Lead’s foot lands exactly at the mark','Use a single insert on a deliberate foot landing; do not crop across an identifiably continuous gesture.'),
   shot('Find a new perspective on the same action',T,'Lead’s weight is already on the marked foot','Lead completes the motion with both feet grounded','Travel in a shallow arc around the profile; lead rotates the eyes before the head, then releases the shoulders.'),
  ],
 },
};
const adapt=(preset,setting,light)=>({...preset,setting,light,extras:[]});
const text=(v,n=140)=>String(v??'').replace(/[\x00-\x1f]/g,' ').trim().slice(0,n);
const overlap=(a,b)=>Math.max(0,Math.min(a.endSeconds,b.endSeconds)-Math.max(a.startSeconds,b.startSeconds));
const average=(values)=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
export function musicalCoverage(beat,analysis){
 const start=beat.startSeconds,end=start+5;
 const regions=(analysis.music?.scenes??[]).filter(s=>overlap({startSeconds:start,endSeconds:end},s)>0);
 const best=regions.reduce((max,s)=>!max||overlap(beat,s)>overlap(beat,max)?s:max,null);
 const rms=(analysis.guidance?.audio?.energySegments??[]).filter(s=>Number.isFinite(s.rms)&&s.rms>=0);
 const base=average(rms.map(s=>s.rms));
 const current=rms.find(s=>s.startSeconds===start)?.rms;
 const intensity=Number.isFinite(current)&&base>0?(current<base*.78?'low':current>base*1.22?'high':'medium'):(best?.intensity??beat.storySuggestion?.audioIntensity??'medium');
 const beatSource=Array.isArray(analysis.guidance?.audio?.beatSeconds)?analysis.guidance.audio.beatSeconds:
  Array.isArray(analysis.music?.accentSeconds)?analysis.music.accentSeconds:[];
 const accents=beatSource.filter(t=>Number.isFinite(t)&&t>start+.3&&t<end-.3);
 // Choose one readable accent, away from generated shot edges.
 const accent=accents.reduce((chosen,t)=>chosen==null||Math.abs(t-start-2.45)<Math.abs(chosen-start-2.45)?t:chosen,null);
 return {intensity,accentSource:Array.isArray(analysis.guidance?.audio?.beatSeconds)?'librosa-beat-grid':Array.isArray(analysis.music?.accentSeconds)?'estimated-audio-transients':'unavailable',change:best?.energyChange??'steady',accentOffset:accent==null?null:Number((accent-start).toFixed(2)),vocal:beat.vocalActivity,section:beat.storySuggestion?.section??'unlabeled',emotion:beat.storySuggestion?.emotion??'undetermined'};
}
function chooseArc(draft,analysis){
 const brief=String(draft.creativeDirection??'');
 const vibe=String(draft.vibe??'');
 const intent=[vibe,brief].join(' ');
 const genre=String(draft.genre??analysis.guidance?.genre?.value??'');
 const lyrics=String(draft.lyrics||analysis.guidance?.lyrics?.text||'');
 const characteristics=analysis.music?.analysis??{};
 const solo=/\b(no|without) (?:a )?(?:crowd|extras|other people|background characters)\b|\b(?:solo|empty)\b/i.test(brief);
 if(solo&&/\b(?:bar|club|lounge)\b/i.test(brief))
  return ['solo-bar',unfixed('Unoccupied venue from artist brief, with a fixed bar as the single spatial anchor','Use the practical lights established in the artist brief')];
 if(/\b(club|lounge|nightclub|bar|vip)\b/i.test(brief))return ['club',arcs.club];
 if(/\b(beach|ocean|shore|coast)\b/i.test(brief))return ['coast',unfixed('Artist-specified coast with a continuous shoreline as the spatial anchor','Directional coastal daylight and plausible wind')];
 if(/\b(jet|plane|runway|airport)\b/i.test(brief))return ['airfield',unfixed('Artist-specified aircraft setting, maintaining exterior and cabin geography','Directional practical cabin or runway lights per brief')];
 if(/\b(city|rooftop|street)\b/i.test(brief))return ['city',unfixed('Artist-specified city location with continuous landmark and practical lights','Preserve the direction of window and street lighting')];
 if(brief.trim()&&draft.creativeDirectionMode!=='obin')return ['artist-brief',unfixed('Honor the artist’s stated environment and maintain a legible action axis','Practical light stays consistent with the artist brief')];
 const confidence=(/\b(confiden\w*|baddie|bold|swagger|luxur\w*|opulent|glamour|designer)\b/i.test(intent)?5:0)
  +(/\b(baddie|call my own shots|self[- ]respect|boss|diamonds)\b/i.test(lyrics)?2:0);
 const intimate=(/\b(nostalgi\w*|intimate|reflect\w*|dream\w*|tender|melanchol\w*|longing|lonely|vulnerab\w*)\b/i.test(intent)?6:0)
  +(/\b(miss you|goodbye|wish you were here|not alone|love you|reassur\w*)\b/i.test(lyrics)?2:0)
  +(characteristics.lowEnergyScenes>characteristics.highEnergyScenes?1:0);
 const dance=(/\b(dance|energetic|upbeat|choreograph\w*|party)\b/i.test(intent)?3:0)
  +(/house|dance|electro/i.test(genre)&&characteristics.highEnergyScenes>characteristics.lowEnergyScenes?1:0);
 if(intimate>Math.max(confidence,dance))return ['quiet',arcs.quiet];
 if(confidence>=Math.max(3,dance))return ['gallery',solo?{...arcs.gallery,extras:[]}:arcs.gallery];
 if(dance>=3)return ['studio',arcs.studio];
 return intimate>0?['quiet',arcs.quiet]:['studio',arcs.studio];
}
function unfixed(setting,light){
 const neutral={
  ...arcs.studio,prop:'the artist-specified spatial anchor',shots:[
   shot('Establish the artist-specified geography',W,'Lead is already on the opening mark from the artist brief','Lead lands on the intended position, retaining the established eyeline','Reveal the requested setting without inventing an entrance or prop.'),
   shot('Carry the story through the artist’s next action',Q,'Lead begins from the established end position','Lead completes the requested action and holds the eyeline','Advance the artist’s action; let the eyes lead a natural shift of weight.'),
   shot('Pay off the artist’s setup',C,'Lead begins where the previous action resolved','Lead settles through the end of the shot','Play the artist’s stated ending; keep the last natural motion rather than resetting the pose.'),
   shot('Give the artist’s action a motivated insert',I,'Begin on one physical detail from the artist brief','Complete the same micro-action without resetting it','Frame a useful insert only on a relevant object or body movement.'),
   shot('Give the established action reverse coverage',T,'Lead is already committed to the action from the artist brief','Lead completes one visible change of state','Motivate the new framing while preserving direction and object placement.'),
  ]};
 return adapt(neutral,setting,light);
}
const performanceCameras=[['MS','eye-level','tracking',50],['MCU','low','push-in',65],['CU','eye-level','static',85],['MS','eye-level','pull-back',40],['MCU','eye-level','handheld',50]];
const scaleText={
 low:'Keep the motion small: eyes first, quiet breath and release. Let the camera settle.',
 high:'Earn the rhythmic motion with one clear physical accent, then allow the action to settle.',
 medium:'Use one readable motivated action, not continuous gesticulation.',
};
function candidate(arc,i,total,music,prior,memory){
 const options=arc.shots.map((s,k)=>{
  let score=(i===0?(k===0?100:-20):i===total-1?(k===2?70:-20):k===0||k===2?-100:k===1?8:6);
  // Change shot scale and action as the music turns. Never restage the opening.
  if(music.intensity==='low')score+=k===3?10:k===1?5:0;
  if(music.intensity==='high')score+=k===4?10:0;
  else if(music.change==='rising')score+=k===4?4:k===1?2:0;
  if(/chorus|hook|refrain/i.test(music.section))score+=k===4?3:0;
  if(prior?.shotIndex===k)score-=40;
  if(prior?.camera?.[0]===s.camera[0])score-=6;
  if(i>0&&memory?.avoidApproachReset&&prior&&(prior.camera[1]===s.camera[1]||s.camera[2]==='push-in'))score-=6;
  // Spend the low-energy detail once; do not restart the same prop action every verse.
  if(k===3&&prior?.usedInsert)score-=20;
  if(prior?.recentChoices?.includes(k))score-=8;
  return {s,k,score};
 });
 return options.sort((a,b)=>b.score-a.score||a.k-b.k)[0];
}
function singingCamera(prior,music,i,memory){
 const anchor=music.intensity==='low'?2:music.intensity==='high'?0:1;
 for(let j=0;j<performanceCameras.length;j++){
  const c=performanceCameras[(anchor+j+(i>3?Math.floor(i/3):0))%performanceCameras.length];
  if(memory?.avoidApproachReset&&prior?.camera[1]==='eye-level'&&c[2]==='push-in')continue;
  if(!prior||c[0]!==prior.camera[0]||c[2]!==prior.camera[2])return c;
 }
 return performanceCameras[anchor];
}
// Long owner cuts use a progression of dramatic beats, not a new entrance every
// time the editor changes coverage. This is order-level repeat protection;
// durations, picture routing, wardrobe locks and vocal windows are untouched.
const longCoverage=[
 {kind:'resolve-cue',purpose:'Let the lead’s decision register',camera:['CU','eye-level','static',85],
  body:'Hold the current mark. Let the lead process the previous beat in the eyes and breath, then settle into the decision.'},
 {kind:'gesture',purpose:'Advance one beat with a useful physical cue',camera:['MCU','eye-level','static',65],
  body:'At the existing mark use one small, grounded hand or shoulder cue. Complete it once, then leave the hands relaxed.'},
 {kind:'answer',purpose:'Read the response before adding movement',camera:['CU','eye-level','static',85],
  body:'From the last position, hold for the response. Answer with a change of eyeline and expression, not another approach.'},
 {kind:'detail',purpose:'Let a small facial detail punctuate the beat',camera:['ECU','eye-level','static',100],
  body:'Frame an expression at the current mark: one readable breath, blink or subtle shift in the eyes. No staged step.'},
 {kind:'two-shot',purpose:'Place the response on the established geography',camera:['MWS','eye-level','static',40],
  body:'Hold the mark. A grounded weight shift and a change of eyeline advance the beat without returning to an entrance.'},
 {kind:'turn',purpose:'Change perspective on the same unfolding action',camera:['MS','eye-level','orbit',50],
  body:'Turn in place from eyes to head to shoulders. Motivate a small arc on the established side. Leave feet grounded.'},
 {kind:'wide-return',purpose:'Re-establish the room after an intimate beat',camera:['WS','eye-level','static',28],
  body:'Reveal the lead already on the established mark. Preserve the destination and posture; do not replay arrival.'},
 {kind:'exchange',purpose:'Give established subjects a reciprocal story beat',camera:['MS','eye-level','static',50],
  body:'Hold the current mark. Offer one readable change in attention, leave space for an answer, then let the moment settle.'},
];
function longBeat(i,count,music,previous,extras,look){
 const take=Math.max(0,Math.min(1,i/(count-1))), last=i===count-1, hasPartner=extras.length>0;
 if(last)return {kind:'payoff',purpose:'Resolve the final action from the established mark',camera:['MCU','eye-level','static',65],
  body:'Resolve from the current mark with one restrained expressive release. Hold the final eyeline without turning back or re-entering.'};
 const counts=previous?.coveredNarrative??{}, lastKind=previous?.narrativeKind, movement=music.intensity==='high'||music.change==='rising';
 const choices=longCoverage.map((o,k)=>{
  const partnerBeat=['exchange','two-shot'].includes(o.kind);
  let score=-(counts[o.kind]??0)*9-(o.kind===lastKind?30:0)-(previous?.camera[0]===o.camera[0]?8:0)-k*.01;
  if(partnerBeat)score+=hasPartner&&!look.changeLook?(o.kind==='exchange'?7:5):-16;
  if(o.kind==='resolve-cue'&&take<.45)score+=10;
  if(o.kind==='detail'&&take>=.22&&take<.8&&!(counts.detail>0))score+=9;
  if(o.kind==='answer'&&!movement)score+=5;
  if(o.kind==='turn'&&movement)score+=6;
  if(o.kind==='gesture'&&movement)score+=3;
  if(o.kind==='wide-return'&&take>.46&&!(counts['wide-return']>0))score+=9;
  if(o.kind==='wide-return'&&take<=.28)score-=13;
  return {k,o,score};
 }).sort((a,b)=>b.score-a.score);
 const chosen=choices[0].o;
 if(['exchange','two-shot'].includes(chosen.kind)&&hasPartner&&!look.changeLook){
  const person=extras[0].id;
  const intent=chosen.kind==='exchange'&&music.intensity==='high'
   ?'Offer a brief in-place rhythmic cue; the partner answers once, then independently resumes.'
   :chosen.kind==='exchange'?'Offer a small greeting; wait for a natural response, then release the eyeline.'
    :take<.6?'Show a quiet conversational exchange with a listen-and-reply beat, preserving independent eyelines.'
     :'Hold a listening pause, answer with a small change of expression, and let the partner finish first.';
  return {...chosen,body:'At the existing mark, '+intent[0].toLowerCase()+intent.slice(1),
   interaction:{id:person,notes:chosen.kind==='two-shot'?'Partner notices the lead’s attention, acknowledges it once, then returns to their own activity.':
    'Partner answers the lead’s cue on their own timing and resumes their independent activity.'}};
 }
 return chosen;
}
export function createCinematicCoverage(draft,analysis,count){
 const [locationId,arc]=chooseArc(draft,analysis);
 const brief=String(draft.creativeDirection??'');
 const memory=analysis.guidance?.directionMemory;
 const lockedScale=[[/\b(?:all|every|only|one|single) (?:very |extreme )?wide (?:shot|framing|angle|composition)/i,'WS',28],
  [/\b(?:all|every|only|one|single) medium (?:shot|framing|angle|composition)/i,'MS',50],
  [/\b(?:all|every|only|one|single) (?:face |facial )?close[- ]?up (?:shot|framing|angle|composition)/i,'CU',85]]
  .find(([regex])=>regex.test(brief));
 const deliberateTransit=/\b(?:parade|procession|continuous(?:ly)? walk|repeat(?:ed|ing)? (?:entrance|step)|choreographed loop)\b/i.test(brief);
 const requestedStatic=/\b(?:static|locked[- ]off|still) (?:camera|composition|shot)\b/i.test(brief);
 const requestedAngles=[[/\b(?:side[- ]profile|from the side)\b/i,'Side-profile opening favoring the musical action'],[/\b(?:rear[- ]follow|from behind)\b/i,'Rear-follow opening respecting the already established screen direction'],[/\brack focus\b/i,'Rack focus after the movement, from the foreground object to the lead']].filter(([pattern])=>pattern.test(brief)).map(([,description])=>description);
 return (beat,i,singing,look,previous)=>{
  const music=musicalCoverage(beat,analysis);
  let {s,k}=candidate(arc,i,count,music,previous,memory);
  const solo=/\b(no|without) (?:a )?(?:crowd|extras|other people|background characters)\b|\b(?:solo|empty)\b/i.test(brief);
  const reactionExtra=!solo&&!singing&&!look.changeLook&&i>0&&i<count-1&&memory?.motivateReactionShots
    &&!previous?.usedReaction&&previous?.blocking.extras.find(e=>/guest/.test(e.id));
  if(reactionExtra){
   k=3;
   s=shot('Pay off an established guest eyeline without resetting the lead',
    ['CU','over-the-shoulder','push-in',85],previous.blocking.end,previous.blocking.end,
    'Frame the guest just past the lead’s shoulder. Let the established action register in a brief glance, then let the guest return to their own activity. The lead holds the established mark.');
  }
  const extended=count>=5&&i>0&&!singing&&(!draft.creativeDirectionMode||draft.creativeDirectionMode==='obin')&&!reactionExtra&&!deliberateTransit;
  const established=solo?[]:(previous?.blocking.extras??[]);
  const extraBeat=extended?longBeat(i,count,music,previous,established,look):null;
  if(extraBeat){
   const finish='Lead remains on the established mark after '+(extraBeat.kind==='payoff'?'the final expression':extraBeat.kind==='turn'?'the turn in place':'the current performance beat')+'.';
   k=extraBeat.kind==='detail'?3:extraBeat.kind==='payoff'?2:1;
   s=shot(extraBeat.purpose,extraBeat.camera,previous?.blocking.end??s.start,finish,extraBeat.body);
  }
  // A cutaway can omit the lead’s face; an intended vocal can never use it.
  const performanceMotion=music.intensity==='low'?'Keep jaw clear; let the breath and eyes carry the phrase.':'Make one accent with the shoulders; keep hands, props and hair clear of the mouth.';
  // Explicit fixed scale is artist direction, not optional variation.
  const baseCamera=singing?singingCamera(previous,music,i,memory):s.camera;
  const camera=!singing&&lockedScale?[lockedScale[1],baseCamera[1],baseCamera[2],lockedScale[2]]:baseCamera;
  const [size,angle,movement,lens]=requestedStatic?[camera[0],camera[1],'static',camera[3]]:camera;
  const newFrame=!!previous&&(previous.camera[0]!==size||previous.camera[1]!==angle||previous.singing!==singing);
  const exactContinuation=!!previous&&!look.changeLook&&!newFrame&&k!==3&&previous.shotIndex!==3;
  const opening=i===0,final=i===count-1;
  const coverage=singing?'Readable three-quarter face and uninterrupted mouth visibility, never a full profile or rear angle':extraBeat?
   (extraBeat.kind==='detail'?'Keep facial expression in a readable, tightly framed detail':extraBeat.kind==='wide-return'?'Use the wider scale to restore geography, not to restart movement':'Use the selected scale to reveal the current emotional or physical beat, keeping screen direction'):[
   'Start in side-profile coverage with foreground parallax; do not ask the lead to walk at the lens',
   'Respect eyelines across the action axis; answer the prior look instead of replaying it',
   'Use a low three-quarter or rear-quarter payoff; keep the end-state readable',
   reactionExtra?'Hold one readable eyeline and a visible shift of attention':'Isolate one detail; hold enough frames for a readable action cut',
   'Travel across the lead, not straight into the face',
  ][k];
  const actorNotes=singing?`Only the lead sings to this exact audio window. ${performanceMotion}`:
   'This is picture-only coverage; no lip-sync or speech to camera. Maintain one lead; do not clone a lead as an extra or in reflections unless the artist explicitly requests that effect here.';
  const extras=extraBeat?.interaction?established.slice(0,1).map(e=>({...e,trigger:'the lead offers an established response cue',reaction:text(extraBeat.interaction.notes,100)})):reactionExtra?[reactionExtra]:!solo&&arc.extras.length?(opening?arc.extras.slice(0,2):singing?[]:final?arc.extras.slice(1):[arc.extras[(i+1)%arc.extras.length]]):[];
  const extrasClear=solo?'Respect the solo brief: nobody else appears in frame.':singing?(memory?.preferSingleLeadPlate?'Use a single-lead plate; no other face in readable focus to receive lyrics.':'Any visible background people remain out of focus, in independent non-singing activity.'):
   memory?.requireDistinctBackgroundActions?'Place named extras on separate marks, separate their triggers, and never mirror gestures.':'Keep unfeatured people in separate spaces and moving on independent cues.';
  const lateAction=!extraBeat&&i>=5&&!final&&!singing&&k!==3;
  const start=singing?'Lead is planted on the established mark; torso is angled and the face remains readable':s.start;
  const end=singing?'Lead stays anchored through the phrase and settles into a natural expression before the cut':
   lateAction?'Lead completes the new movement without returning to the previous position':s.end;
  const lateBlocking=k===1?'Continue from the last planted mark; answer the established eyeline with a measured glance and exhale.':
   'Cross the existing action laterally with one motivated shift onto the opposite foot; no return to the starting mark.';
  const performerBody=singing?performanceMotion:lateAction?lateBlocking:s.body;
  const continuation=previous&&!look.changeLook&&k!==3&&(previous.shotIndex!==3||previous.reactionShot||previous.narrativeKind==='detail')&&!opening;
  const purpose=singing?'Let the vocalist deliver the phrase without losing the geographic line':s.purpose;
  const accent=music.accentOffset===null?'Time the gesture to a readable accent if one is apparent; do not invent a beat time.':
   `Land one visual accent near +${music.accentOffset.toFixed(2)}s in the shot, without retiming audio.`;
  const posture=k===3&&!singing?'Use plausible contact and material response.':'Let eyes lead head movement, transfer weight through a grounded foot and settle shoulders before cutting.';
  const cue=(analysis.music?.rhythmEvents??[]).find(e=>e.energyBoundary===true&&
   Number.isFinite(e.startSeconds)&&e.startSeconds>=beat.startSeconds&&e.startSeconds<beat.startSeconds+5&&
   ['rising','falling','steady'].includes(e.energyChange));
  const musicalTurn=cue&&!singing?`An audio-energy boundary begins at song time ${cue.startSeconds}s (${cue.energyChange}). Let the action answer that change; keep the connected shot and original audio timeline.`:null;
  const physical=memory?.choreographInteraction&&!singing&&!reactionExtra&&!opening&&!requestedStatic&&
   (continuation||extras.length>0)
   ?'Use one responsive phrase: eyes toward the established person or prop, then a grounded transfer of weight. Let other people respond a fraction later, if they respond at all.':null;
  const notes=[
   `Shot purpose: ${purpose}. ${requestedStatic?'Keep the camera locked; let motivated physical action provide all motion':coverage}.`,performerBody,
   `Measured energy: ${music.intensity} (${music.change}). ${scaleText[music.intensity]??scaleText.medium} ${accent}`,
   musicalTurn,physical,actorNotes,extrasClear,posture,
   !look.changeLook?'Hold garment type, layer, hem and sleeve lengths and accessories in the same approved look.':null,
   continuation?`Cut on the established action, retaining the prior position/prop: ${previous.blocking.end}.`:null,
   extraBeat?.interaction?'Only the existing lead and established supporting role interact. Hold positions; never clone the lead.':null,
   requestedAngles.length&&!singing?requestedAngles.join('. ')+'.':null,
   draft.format==='vertical'?'Compose 9:16 with eyes clear of the top safe area and useful foreground-to-background depth.':null,
  ].filter(Boolean).join(' ');
  const actualCamera=[size,angle,movement,lens];
  const blocking={lookId:look.lookId,locationId,changeLook:look.changeLook,carryAction:!!continuation,
   wardrobe:look.wardrobe,setting:arc.setting,atmosphere:arc.light,start:text(continuation?previous.blocking.end:start),
   end:text(end),body:text(performerBody),extras,...(solo||singing&&memory?.preferSingleLeadPlate?{castPolicy:'solo'}:{})};
  return {camera:actualCamera,shotIndex:k,singing,notes,blocking,purpose,music,
   narrativeKind:extraBeat?.kind,coveredNarrative:extraBeat?{...previous?.coveredNarrative,[extraBeat.kind]:(previous?.coveredNarrative?.[extraBeat.kind]??0)+1}:previous?.coveredNarrative,
   usedReaction:!!previous?.usedReaction||!!reactionExtra,reactionShot:!!reactionExtra,
   usedInsert:!!previous?.usedInsert||k===3&&!singing,recentChoices:[...(previous?.recentChoices??[]),k].slice(-2),
   // Matching screen position isn't the same as reusing the previous *camera*.
   // Route consumers should only reuse the literal frame for compatible coverage.
   exactContinuation,continuity:{
    identity:'Same face, hairline, complexion, body proportions and distinguishing features as the owned reference',
    wardrobe:look.wardrobe,environment:arc.setting,props:`Maintain position and scale of ${arc.prop}; no spontaneous props or logos`,
    actionProgress:continuation?`Carry action from prior shot: ${previous.blocking.end}`:purpose,
    screenDirection:opening?'Establish a single action axis; destination stays screen-right':'Maintain established travel, eyelines, and spatial axis unless a new wide establishes the reverse',
    lighting:arc.light
   }};
 };
}
