// Structured drama for a soundtracked visual short. No dialogue generation,
// account activity, external research, or provider-specific routing here.
const forms=[
 {id:'reunion',re:/\b(reunion|reunite|reconcile|forgiv\w*|apolog\w*|old friend|estranged|return home)\b/i,
  goal:'The lead wants to reconnect without asking aloud.',
  obstacle:'The other person withholds eye contact and leaves space between them.',
  choice:'The lead puts a letter down rather than pressing it into their hand.',
  ending:'The other person moves the letter closer and finally meets the lead’s eyes.',
  setting:'After-hours reading room with two chairs, one table and a rain-streaked window',
  anchor:'the letter and the space between the chairs',other:{id:'other-person',activity:'seated by the window with hands relaxed',trigger:'the lead sets down the letter',reaction:'waits before touching the letter and chooses when to look up'}},
 {id:'departure',re:/\b(depart\w*|last train|station|farewell|leav\w*|airport|runway|jet)\b/i,
  goal:'The lead wants to leave one place behind without leaving its meaning behind.',
  obstacle:'The lead reaches the threshold but hesitates over what to carry.',
  choice:'The lead sets the keepsake down and crosses with empty hands.',
  ending:'The empty threshold makes the departure final; the keepsake stays put.',
  setting:'An almost-empty departure hall with a bench and a single visible threshold',
  anchor:'the keepsake and the threshold',other:null},
 {id:'revelation',re:/\b(mystery|discover\w*|clue|reveal\w*|find\w*|search\w*|hidden|suspense)\b/i,
  goal:'The lead tries to understand why a familiar place feels wrong.',
  obstacle:'The object first shown in plain sight does not match the lead’s expectation.',
  choice:'The lead changes viewpoint instead of repeating the search.',
  ending:'The earlier object reads differently from the new viewpoint; the lead stops.',
  setting:'A quiet gallery with a recessed display, a fixed doorway and one directional light',
  anchor:'the one previously established display object',other:null},
 {id:'choice',re:/$^/,
  goal:'The lead wants to finish something they have been reluctant to face.',
  obstacle:'A mark left on the object makes the lead reconsider the original intention.',
  choice:'The lead makes one deliberate change that cannot be undone within this scene.',
  ending:'Hold the changed object and the lead’s response; do not reset to the opening image.',
  setting:'A single workroom lit by a practical lamp, a well-used table and a clear doorway',
  anchor:'the same object on the table',other:null},
];
const line=(s,n=140)=>String(s??'').replace(/[\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const slot=(brief,key,n)=>line(brief.match(new RegExp('(?:^|[\\n.;])\\s*'+key+'\\s*:\\s*([^\\n;]{1,300}?)(?=[.;]\\s*(?:setting|goal|obstacle|choice|ending|prop)\\s*:|[\\n;]|$)','i'))?.[1],n);
export function makeFilmTreatment(draft){
 const brief=String(draft.creativeDirection??'').slice(0,5200);
 const intent=[draft.genre,draft.vibe,brief].join(' ');
 const base=forms.find(x=>x.re.test(intent))??forms.at(-1);
 const solo=/\b(?:solo|no extras|no other people|one character)\b/i.test(brief);
 const explicitSetting=slot(brief,'setting',140);
 const setting=explicitSetting||(/\b(?:beach|ocean|shore)\b/i.test(brief)?'The artist-specified coast, with a fixed shoreline and natural wind':
  /\b(?:jet|plane|runway|airport)\b/i.test(brief)?'The artist-specified aircraft setting with an identifiable physical threshold':
  /\b(?:lounge|club|bar)\b/i.test(brief)?'The artist-specified venue, with one fixed meeting point and a clear action axis':
  /\b(?:city|street|rooftop)\b/i.test(brief)?'The artist-specified city location, with one landmark and directional practical lighting':base.setting);
 const inferred=C=>solo&&base.id==='reunion'?forms.at(-1)[C]:base[C];
 const goal=slot(brief,'goal',120),ending=slot(brief,'ending',120),prop=slot(brief,'prop',70);
 const hasTreatment=Boolean(goal||ending||slot(brief,'choice',120)||slot(brief,'obstacle',120));
 const other=!solo&&base.other?(hasTreatment?
  {id:'other-person',activity:'occupied independently within the established geography',trigger:'the lead makes the visible choice',reaction:'responds as specified by the artist; never mirrors the lead'}:base.other):null;
 return {id:base.id,setting,anchor:prop||(hasTreatment?'the story object or landmark in the artist brief':inferred('anchor')),goal:goal||inferred('goal'),obstacle:slot(brief,'obstacle',120)||inferred('obstacle'),
  choice:slot(brief,'choice',120)||inferred('choice'),ending:ending||inferred('ending'),
  light:/\b(neon|night|noir|moody)\b/i.test(intent)?'Keep the same practical key, direction of shadows and believable night exposure':
   'Keep the direction and color of the established practical light across reverse angles',
  solo,other,
  staticCamera:/\b(?:locked[- ]off|static|still) (?:camera|shot|composition)\b/i.test(brief)};
}
const coverage={
 setup:[['WS','eye-level','static',28],['MWS','low','tracking',32]],
 pressure:[['MS','eye-level','tracking',50],['CU','high','static',85],['MCU','over-the-shoulder','static',65],['MWS','eye-level','pull-back',35]],
 choice:[['MCU','eye-level','static',65],['CU','low','push-in',85],['MS','over-the-shoulder','static',50],['ECU','high','static',100]],
 consequence:[['CU','eye-level','static',85],['WS','eye-level','pull-back',32],['MS','over-the-shoulder','static',50],['MCU','low','static',65]],
};
const verbs={
 setup:['Reveal the objective in one readable physical action','Show the lead lining up a first attempt, not arriving again'],
 pressure:['Let the first attempt fail visibly','Show the new information in the established space','Answer the new information with one restrained reaction','Explore the cost of persisting without repeating the attempt'],
 choice:['Make the lead commit to an observable decision','Show the response to that decision from the other side of the action','Let a changed distance or object position show the decision took effect','Follow through with one new gesture, not a reset'],
 consequence:['Show the immediate cost or benefit before moving on','Show who or what has changed relative to the opening','Hold the face or changed object long enough to read the consequence','Reduce movement; allow the environment to settle']
};
export function createFilmCoverage(draft,count){
 const f=makeFilmTreatment(draft);
 const turn=count>=4?Math.max(2,Math.floor(count*.55)):count-1;
 const closing=count>=5?Math.max(turn+1,Math.floor(count*.8)):count-1;
 return (i,look,prior)=>{
  const phase=i===0?'setup':i===count-1?'consequence':i<turn?'pressure':i<closing?'choice':'consequence';
  const ordinal=i-(phase==='setup'?0:phase==='pressure'?1:phase==='choice'?turn:closing);
  const last=i===count-1;
  const cameraPool=coverage[phase];
  const ranked=cameraPool.map((c,j)=>({c,score:(j===ordinal%cameraPool.length?5:0)-(c[0]===prior?.camera[0]?12:0)-(c[1]===prior?.camera[1]?3:0)-(c[2]===prior?.camera[2]&&!f.staticCamera?2:0)-(f.solo&&c[1]==='over-the-shoulder'?20:0)})).sort((a,b)=>b.score-a.score);
  const c=ranked[0].c,camera=f.staticCamera?[c[0],c[1],'static',c[3]]:c;
  const carry=!!prior&&!look.changeLook;
  const stageAction=last?(count<4?f.choice+' '+f.ending:f.ending):phase==='setup'?f.goal:phase==='pressure'?f.obstacle:phase==='choice'?f.choice:f.ending;
  const purpose=last?'Resolve the decision with an image that could not open the film':verbs[phase][ordinal%verbs[phase].length];
  const end=last?'Final consequence is visible and the opening situation cannot repeat':
   phase==='setup'?'The objective is clear and the lead has committed to a first attempt':
   phase==='pressure'?['The first attempt is interrupted','The cause of the interruption is visible','The lead has registered the new information','The lead has ruled out repeating the original attempt'][ordinal%4]:
   phase==='choice'?['The lead has chosen a different action','The action is underway and has drawn a response','The action has changed the placement or distance','The action has settled without returning to the start'][ordinal%4]:
    ['The immediate result is clear','The reaction carries forward into the changed space','The visible consequence holds','The surroundings settle around the changed situation'][ordinal%4];
  const extras=f.other?[f.other]:[];
  const blocking={lookId:look.lookId,locationId:'film-place',changeLook:look.changeLook,carryAction:carry,wardrobe:look.wardrobe,
   setting:f.setting,atmosphere:f.light,start:carry?prior.blocking.end:i===0?'Before the first attempt; the spatial relationship is readable':prior.blocking.end,
   end,body:line(purpose+'. '+stageAction),extras,...(f.solo?{castPolicy:'solo'}:{})};
  return {camera,blocking,phase,purpose,exactContinuation:false,singing:false,
   notes:`Drama: ${phase}. ${purpose}. ${stageAction} Keep ${f.anchor} consistent. Play the character’s reaction before the next action. Not a performance: no singing, dialogue, or lip movements to the soundtrack. ${draft.format==='vertical'?'Compose for vertical safe areas.':'Separate foreground, middle ground and background.'}`,
   continuity:{identity:'Keep the owned lead reference, including face, proportions and hair',wardrobe:look.wardrobe,environment:f.setting,
    props:line('Preserve '+f.anchor+'. Change placement only as a consequence of the action.',280),
    actionProgress:carry?'Continue from: '+prior.blocking.end:purpose,
    screenDirection:'Maintain the established axis. Do not reverse the character direction without a wide setup.',lighting:f.light}};
 };
}
