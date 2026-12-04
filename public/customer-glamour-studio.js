const MIN_SECONDS=10,MAX_SECONDS=360;
const validAsset=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
const make=(tag,label)=>{const el=document.createElement(tag);if(label!==undefined)el.textContent=label;return el;};

// Mount once in the existing artist-reference field. No purchase is needed
// for the regular one-photo Studio; entitlement is rechecked on the server.
export function mountGlamourStudio({container,readPhotos,readDuration,readIdentity=()=>null}){
 const panel=make('details'),summary=make('summary','Glamour wardrobe');
 const message=make('p');message.className='hint';message.setAttribute('role','status');
 const saved=make('div'), segments=make('div');
 const link=make('a','Manage saved looks');link.href='/glamour-dashboard.html';
 panel.append(summary,message,saved,segments,link);container.append(panel);
 let active=false, loaded=false, loading=null, looks=[], selection=new Set(), assignments=[], lastIdentity=readIdentity();
 function syncIdentity(){
  const next=readIdentity();
  if(lastIdentity!==next){active=false;loaded=false;looks=[];selection=new Set();assignments=[];lastIdentity=next;}
 }
 async function refresh(){
  syncIdentity();
  if(loading)return loading;
  const identity=lastIdentity;
  loading=(async()=>{
   try{
    const response=await fetch('/api/glamour/wardrobe',{credentials:'same-origin',cache:'no-store'});
    if(identity!==lastIdentity)return;
    if(!response.ok)throw Error();
    const data=await response.json();
    if(identity!==lastIdentity)return;
    active=data.active===true;
    looks=Array.isArray(data.looks)?data.looks.filter(x=>validAsset(x.assetId)&&typeof x.label==='string'):[];
    selection=new Set([...selection].filter(id=>active&&looks.some(x=>x.assetId===id)));loaded=true;
   }catch{active=false;selection=new Set();looks=[];loaded=false;}
   render();
  })().finally(()=>{loading=null;});
  return loading;
 }
 function state(){
  const photos=readPhotos()||[], preferred=looks.filter(x=>selection.has(x.assetId));
  const choices=[...photos.map((file,i)=>i===0?'Lead photo':file.name),...preferred.map(x=>x.label)];
  const duration=Number(readDuration());
  const n=Number.isInteger(duration)&&duration>=MIN_SECONDS&&duration<=MAX_SECONDS&&duration%5===0?duration/5:0;
  return {photos,preferred,choices,n};
 }
 function render(){
  const {photos,choices,n}=state();
  message.textContent=!loaded?'Open this panel to check Glamour availability.':!active?'Your additional artist photos still work as identity references. An active Glamour membership adds saved outfits and scene-level look assignments.':
   'Select saved looks or assign your uploaded looks to five-second segments. Use up to five total photos for a wardrobe plan, or keep up to six identity references without assignments.';
  saved.replaceChildren();segments.replaceChildren();
  if(!active)return;
  for(const look of looks){
   const label=make('label'),input=make('input');input.type='checkbox';input.checked=selection.has(look.assetId);
   input.disabled=!input.checked&&choices.length>=5;
   input.addEventListener('change',()=>{input.checked?selection.add(look.assetId):selection.delete(look.assetId);assignments=[];render();});
   label.append(input,document.createTextNode(' '+look.label));const row=make('div');row.append(label);saved.append(row);
  }
  if(!photos.length||choices.length<2||choices.length>5||!n)return;
  const shotPicker=make('details'),title=make('summary','Assign looks to video segments');shotPicker.append(title);segments.append(shotPicker);
  for(let i=0;i<n;i++){
   const row=make('div'),label=make('label',`${i*5}–${(i+1)*5}s `),select=make('select');
   choices.forEach((name,j)=>{const opt=make('option',name);opt.value=String(j);select.append(opt);});
   const val=assignments[i];select.value=Number.isInteger(val)&&val<choices.length?String(val):'0';
   select.addEventListener('change',()=>{assignments[i]=Number(select.value);});
   label.append(select);row.append(label);shotPicker.append(row);
  }
 }
 panel.addEventListener('toggle',()=>{if(panel.open)void refresh();});
 function changed(){syncIdentity();assignments=[];render();}
 function reset(){syncIdentity();selection=new Set();assignments=[];render();}
 async function payload(){
  syncIdentity();
  const {choices}=state();
  if(choices.length===1)return {savedPhotoIds:[],wardrobeAssignments:null};
  if(!loaded)await refresh();
  const current=state();
  const hasWardrobe=current.preferred.length>0||assignments.some(Number.isInteger);
  if(!hasWardrobe||current.choices.length<2)return {savedPhotoIds:[],wardrobeAssignments:null};
  if(!active)throw Error('An active Glamour membership is required to assign wardrobe looks.');
  if(current.choices.length>5)throw Error('Choose no more than five total photos for a Glamour wardrobe plan.');
  const schedule=Array.from({length:current.n},(_,i)=>assignments[i]??0);
  return {savedPhotoIds:current.preferred.map(x=>x.assetId),wardrobeAssignments:schedule};
 }
 render();
 return {changed,reset,payload};
}
