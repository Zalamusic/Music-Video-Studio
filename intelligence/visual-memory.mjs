// Compiled visual craft only. No asset bytes, private job prose, historical prompts,
// provider receipts or source-derived text enters a new director decision.
const make=(id,kernel,discipline,instruction)=>Object.freeze({id,kernel,discipline,status:'craft',instruction});
const cards=Object.freeze([
 make('visual-identity-anchors','continuity','character reference preparation','Match each returning actor to approved facial anchors and one consistent silhouette; separately record unavailable angles and avoid inventing a face or body trait.'),
 make('visual-reference-coverage','camera','character reference preparation','Compare front, side, rear and three-quarter views or mark coverage missing; compare expressions and full-body versus facial framing only against the same approved character.'),
 make('visual-wardrobe-boundary','continuity','wardrobe continuity','Do not treat a cut as a costume change. Review hair, makeup, accessories, footwear and fabric continuity across angles; commit changed values only at the approved beat.'),
 make('visual-fabric-contact','motion','wardrobe continuity','Carry layered fabric and accessories through motion with the approved material behavior; check handling, hem clearance and contact before approving the transition.'),
 make('visual-bookend-frames','edit','storyboarding','Pair opening and closing frames for each beat. Compare adjacent action phase and eye lines across the cut before spending; approved source references are not generated proof.'),
 make('visual-world-anchor','camera','production design','Establish stable spatial marks and a key-light source, then check alternate camera angles against the same layout. Review an unapproved reverse angle rather than asserting a new floor plan.'),
 make('visual-portal-handoff','continuity','scene continuity','Preserve the actor, moving direction, prop state and final action phase at a doorway or stair handoff. Do not restart a completed approach unless the story calls for it.'),
 make('visual-ensemble-intent','ensemble','performance direction','Assign approved extras distinct motives and timing, leave the lead a clear path, and only synchronize a group when explicitly choreographed.'),
 make('visual-rhythm-performance','performance','musical synchronization','Use verified vocal windows for the intended singer. Preserve mouth visibility and choose shot changes against actual score cues rather than uniformly slicing performance.'),
 make('visual-comparable-route','camera','AI production workflow','Compare exact model versions on matched shots using owner-reviewed outcomes. Do not mistake compatible inputs or one favorable image for production-validated consistency.'),
]);
const byId=new Map(cards.map(c=>[c.id,c]));
export const visualMemoryCards=cards;
export const isVisualMemoryCard=id=>byId.has(id);
export const isVisualStudyMatch=(id,discipline)=>byId.get(id)?.discipline===discipline&&byId.has(id);
const priority=Object.freeze({proven:1,promising:2,deprecated:3,failed:4});
const hardNegative=s=>s==='failed'||s==='deprecated';

export function getVisualMemory({ocme,engine,format,genre,task,shot,hasLayout,hasCast}={}){
 // Derive selection from structural shot requirements, never from arbitrary source advice or genre stereotypes.
 const relevant=new Set(['visual-bookend-frames','visual-comparable-route']);
 if(hasCast===true || shot?.policy?.referenceIds?.length || shot?.singing===true){
  relevant.add('visual-identity-anchors');relevant.add('visual-reference-coverage');
  relevant.add('visual-wardrobe-boundary');
 }
 if(shot?.policy?.continuityMode==='approved-change'||shot?.policy?.state?.wardrobe)relevant.add('visual-fabric-contact');
 if(hasLayout===true || task==='continuity' || shot?.policy?.continuityMode==='continue'){
  relevant.add('visual-world-anchor');relevant.add('visual-portal-handoff');
 }
 if(task==='ensemble'||shot?.policy?.extrasIds?.length)relevant.add('visual-ensemble-intent');
 if(shot?.singing===true||task==='performance')relevant.add('visual-rhythm-performance');
 let memory='unavailable';
 const reviewed=new Map();
 try{
  const rows=ocme?.directorReviewedTechniques?.({engine,format,genre,task});
  if(Array.isArray(rows)&&rows.length<=128){
   memory='checked';
   for(const r of rows){
    if(!relevant.has(r?.id)||!Object.hasOwn(priority,r.status))continue;
    if(!reviewed.has(r.id)||priority[r.status]>priority[reviewed.get(r.id)])reviewed.set(r.id,r.status);
   }
  }
 }catch{ /* Read failure is unavailable, never a passed qualification. */ }
 let research=[];
 try{
  const counts=ocme?.directorVisualResearch?.();
  if(Array.isArray(counts)&&counts.length<=cards.length){
   const dedup=new Map();
   for(const c of counts)if(relevant.has(c?.id)&&Number.isSafeInteger(c.count)&&c.count>0&&c.count<=10000)dedup.set(c.id,c.count);
   research=[...dedup].sort().map(([id,count])=>({id,count,status:'research',action:'review-only'}));
  }
 }catch{ /* The research quarantine cannot override any direction. */ }
 return {version:1,persistentMemory:memory,education:cards.filter(c=>relevant.has(c.id)&&!hardNegative(reviewed.get(c.id)))
   .map(({id,kernel,status,instruction})=>({id,kernel,status:reviewed.get(id)==='proven'?'proven':status,instruction})),
  reviewedTechniques:[...reviewed].sort().map(([id,status])=>({id,status,action:hardNegative(status)?'avoid':status==='proven'?'consider':'review-only'})),
  research};
}
