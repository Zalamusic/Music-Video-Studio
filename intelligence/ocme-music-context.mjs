import {recipes} from './ocme.mjs';
import {curriculum,interpretIntent,modelProfile,retrieveEducation} from './ocme-v2/director.mjs';

const validStatus=new Set(['proven','promising','failed','deprecated']);
const avoid=new Set(['failed','deprecated']);
const priorities={failed:4,deprecated:3,proven:2,promising:1};
const cards=new Map(curriculum.map(x=>[x.id,x]));
// Compiled mappings. No persisted text becomes a director instruction.
const legacy=Object.freeze({
 grounded:{signals:['walk','stairs','turn','dance','seated'],kernel:'motion'},
 carry:{signals:['carry'],kernel:'continuity'},
 ensemble:{signals:['group'],kernel:'ensemble'},
 lens:{signals:['wide','close','profile','tracking','reveal','focus'],kernel:'camera'},
 lighting:{signals:['lowlight','window','mirror'],kernel:'light'},
 entrance:{signals:['entrance','exit'],kernel:'motion'},
 stairs:{signals:['stairs'],kernel:'motion'},
 mirror:{signals:['mirror'],required:['prop','touch'],kernel:'continuity'},
 greet:{signals:['touch'],required:['group'],kernel:'interaction'},
 clearance:{signals:['group'],required:['walk','prop'],kernel:'interaction'},
 reaction:{signals:['group'],required:['turn','cut'],kernel:'ensemble'},
 prop:{signals:['prop'],required:['touch','carry'],kernel:'interaction'},
 move_cut:{signals:['carry'],required:['cut','transition'],kernel:'edit'},
 rhythm:{signals:['beat'],required:['dance','walk'],kernel:'edit'},
 hold:{signals:['hold'],required:['portrait','close','profile'],kernel:'performance'},
 outfit:{signals:['carry'],kernel:'continuity'},
});
function applicable(rule,intent) {
 if(rule.kernel==='motion'&&intent.locks.includes('motion'))return false;
 if(rule.kernel==='edit'&&intent.locks.includes('editing'))return false;
 if(rule.kernel==='ensemble'&&intent.locks.includes('cast'))return false;
 return rule.signals.some(s=>intent.weights[s])&&(!rule.required||rule.required.some(s=>intent.weights[s]));
}

/** Minimized, local context for an explicitly configured music director.
 * Pass the existing server-created OCME adapter, never a customer-provided one.
 * This function does not read tenant data, provider receipts or research text.
 */
export function buildDirectorMemory({ocme,engine,modelRevision,format,genre,task,brief,shotText,shot,phase,hasRequestedExtras,singing}={}){
 const profile=modelProfile(engine);
 const intent=interpretIntent({brief,shotText,shot,genre,format,task,phase,hasRequestedExtras,singing});
 const statuses=Object.create(null);
 let persistentMemory='unavailable';
 if(profile&&typeof ocme?.directorReviewedTechniques==='function'){
  try{
   const reviewed=ocme.directorReviewedTechniques({engine,modelRevision,format,genre,task});
   if(Array.isArray(reviewed)&&reviewed.length<=128){
    persistentMemory='checked';
    for(const row of reviewed){
     const id=row?.id,status=row?.status;
     if(typeof id!=='string'||(!cards.has(id)&&!Object.hasOwn(legacy,id))||!validStatus.has(status))continue;
     if(!Object.hasOwn(statuses,id)||priorities[status]>priorities[statuses[id].status])statuses[id]={status};
    }
   }
  }catch{ /* Optional memory must not break the director or leak local errors. */ }
 }
 const blockedKernels=new Set(), reviewedTechniques=[];
 for(const id of Object.keys(statuses).sort()){
  const mapping=Object.hasOwn(legacy,id)?legacy[id]:null, card=cards.get(id), status=statuses[id].status;
  const applies=mapping ? applicable(mapping,intent)
   : (card.signals.every(s=>!intent.exclude.includes(s))&&!!intent.weights[card.signals[0]]
      &&card.signals.filter(s=>intent.weights[s]).length>=Math.min(2,card.signals.length)
      &&!card.locks.some(lock=>intent.locks.includes(lock)));
  const kernel=mapping?.kernel??card.kernel;
  if(!applies||(singing===true&&!['camera','performance','continuity'].includes(kernel)))continue;
  // A scoped negative legacy finding blocks analogous education in that kernel.
  // A directly reviewed education card is individually filtered by retrieveEducation.
  if(mapping&&avoid.has(status))blockedKernels.add(kernel);
  const entry={id,status,kernel,action:avoid.has(status)?'avoid':status==='proven'?'consider':'review-only'};
  if(mapping&&status==='proven')entry.instruction=recipes[id].text;
  reviewedTechniques.push(entry);
 }
 reviewedTechniques.sort((a,b)=>priorities[b.status]-priorities[a.status]||a.id.localeCompare(b.id));
 const education=retrieveEducation({intent,profile:profile??{kernels:[]},edits:statuses,
  blockedKernels:[...blockedKernels],limit:5,singing:singing===true})
  .map(({card})=>({id:card.id,kernel:card.kernel,status:statuses[card.id]?.status??card.status,instruction:card.instruction}));
 return {
  version:1,
  profile:profile?{endpoint:profile.endpoint,role:profile.role,anchor:profile.anchor,declared:profile.declared}:null,
  education,reviewedTechniques:reviewedTechniques.slice(0,8),persistentMemory,
 };
}
