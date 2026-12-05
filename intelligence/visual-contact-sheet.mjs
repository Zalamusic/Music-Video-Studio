// Review-only SVG/storyboard. Input is the already-scoped visual preview, never a URL
// or raw media file. Floor marks depict the plan, not a model's rendered output.
const MAX_SHOTS=72, MAX_ACTORS=24;
const finite=Number.isFinite;
function str(s,max=120){
 if(typeof s!=='string')return '';
 let out='',seen=0;
 for(const c of s){
  if(seen++>=max)break;
  const cp=c.codePointAt(0);
  out+=(cp<0x20||cp===0x7f||(cp>=0xd800&&cp<=0xdfff)||(cp&0xffff)>=0xfffe)?' ':c;
 }
 return out.replace(/\s+/g,' ').trim();
}
const esc=s=>s.replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&apos;','"':'&quot;'}[c]));
const list=(x,n)=>Array.isArray(x)?x.slice(0,n):[];
const prop=(o,k)=>o&&typeof o==='object'?o[k]:undefined;
const bounded=(a,l,h)=>l<=a&&a<=h;

function bounds(raw){
 return Array.isArray(raw)&&raw.length===4&&raw.every(x=>finite(x)&&Math.abs(x)<=1e6)
 &&raw[2]-raw[0]>=1e-6&&raw[3]-raw[1]>=1e-6?[...raw]:null;
}
function layout(p,room){
 if(!room||!Array.isArray(p)||p.length!==2||!p.every(finite)||!bounded(p[0],room[0],room[2])||!bounded(p[1],room[1],room[3]))return null;
 return [(p[0]-room[0])/(room[2]-room[0]),(p[1]-room[1])/(room[3]-room[1])];
}
function panel(p,room,other,atMs,kind){
 const cameraSide=prop(p,'cameraSide'), actors=list(prop(p,'actors'),MAX_ACTORS);
 const trajectories=kind==='opening'&&room?new Map(list(prop(other,'actors'),MAX_ACTORS).map(a=>[prop(a,'actorId'),a])):new Map();
 return {kind,atMs,cameraSide:['left','right','neutral'].includes(cameraSide)?cameraSide:null,
  lightKey:str(prop(p,'lightKey'),55)||null,
  actors:actors.flatMap(a=>{
   const actorId=str(prop(a,'actorId'),32);
   if(!actorId)return [];
   const progress=prop(a,'progress'),actionId=str(prop(a,'actionId'),46)||null;
   const position=layout(prop(a,'position'),room),mate=trajectories.get(prop(a,'actorId'));
   return [{actorId,actionId,progress:finite(progress)?progress:null,position,
    trajectoryEnd:position&&mate&&actionId&&prop(a,'actionId')===prop(mate,'actionId')?layout(prop(mate,'position'),room):null}];
  })};
}
export function prepareContactSheet(board){
 if(!Array.isArray(board)||board.length>MAX_SHOTS)throw Error('Invalid contact sheet shot count');
 const ids=new Set();
 let prev=0;
 return {version:1,kind:'schematic-not-generated',shots:board.map(b=>{
  if(!b||typeof b!=='object'||typeof b.id!=='string'||!(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/).test(b.id)||ids.has(b.id)||
    !Number.isInteger(b.startMs)||!Number.isInteger(b.endMs)||b.startMs<prev||b.endMs<=b.startMs||b.endMs>24*60*60*1000)throw Error('Invalid contact sheet timeline or shot ID');
  prev=b.endMs;
  ids.add(b.id);
  const room=bounds(b.roomBounds),camera=b.camera??{};
  return {id:b.id,startMs:b.startMs,endMs:b.endMs,objective:str(b.objective,220),environmentId:str(b.environmentId,60)||null,
   roomAspect:room?(room[2]-room[0])/(room[3]-room[1]):null,
   section:str(b.section,42)||null,energy:str(b.energy,24)||null,boundary:str(b.boundary,50)||null,
   lipSync:str(b.lipSync,38)||null,transition:str(prop(b.transition,'transition')??b.transition,38)||null,
   ...(Number.isInteger(prop(b.transition,'durationMs'))&&bounded(b.transition.durationMs,0,2000)?{transitionDurationMs:b.transition.durationMs}:{}),
   status:['blocked','blocking-checked','review','unverified','ready','awaiting-review','held'].includes(b.status)?b.status:'unverified',
   lighting:str(b.lighting,140),color:str(b.color,140),camera:{size:str(camera.size,20),angle:str(camera.angle,38),movement:str(camera.movement,38),
    lens:finite(camera.lens)&&bounded(camera.lens,10,300)?camera.lens:null},
   referenceIds:[...new Set(list(b.referenceIds,12).map(r=>str(r,32)).filter(Boolean))],
   backgroundGuidance:list(b.backgroundGuidance,12).map(g=>str(g,130)).filter(Boolean),
   opening:panel(b.opening,room,b.closing,b.startMs,'opening'),closing:panel(b.closing,room,null,b.endMs,'closing')};
 })};
}
const stamp=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+String(ms%1000).padStart(3,'0');
const num=x=>Number(x.toFixed(3));
const statusColor={blocked:'#FF9E9A','blocking-checked':'#8BDCBB',ready:'#8BDCBB',review:'#FFD79A','awaiting-review':'#FFD79A',held:'#FFD79A',unverified:'#BDC9DA'};
const text=(x,y,value,cls='')=>`<text x="${x}" y="${y}" class="${cls}">${esc(value)}</text>`;
const trim=(s,n)=>Array.from(s).length>n?Array.from(s).slice(0,n-1).join('')+'…':s;
function lines(value,max,count){
 let remaining=value;
 const out=[];
 while(remaining&&out.length<count){
  const pts=Array.from(remaining);
  if(pts.length<=max){out.push(pts.join(''));break;}
  if(out.length+1===count){out.push(trim(remaining,max));break;}
  const part=pts.slice(0,max).join('');
  const cut=part.lastIndexOf(' ');
  const used=cut>max*.50?cut:part.length;
  out.push(remaining.slice(0,used));remaining=remaining.slice(used).trimStart();
 }
 return out;
}
function panelSvg(x,y,p,aspect) {
 const name=(p.kind==='opening'?'OPEN':'CLOSE')+' · '+stamp(p.atMs);
 const known=Boolean(aspect);
 const w=known?Math.min(192,107*aspect):192,h=known?Math.min(107,192/aspect):107;
 const x0=x+12+(192-w)/2,y0=y+42+(107-h)/2;
 const point=xy=>[num(x0+xy[0]*w),num(y0+(1-xy[1])*h)];
 const dots=[],moves=[];
 for(const a of p.actors){
  if(!a.position)continue;
  const [cx,cy]=point(a.position),palette=['#B3F4D6','#A7D5FF','#FFCD97','#DFBFFF','#F5E49B','#FFA9CF'];
  const stable=Array.from(a.actorId).reduce((n,c)=>(n*31+c.codePointAt(0))%palette.length,0);
  const color=palette[stable],legend=trim(a.actorId,17);
  if(a.trajectoryEnd){
   const [tx,ty]=point(a.trajectoryEnd);
   if(Math.hypot(tx-cx,ty-cy)>3)moves.push(`<line x1="${cx}" y1="${cy}" x2="${tx}" y2="${ty}" stroke="${color}" stroke-dasharray="4 4" opacity=".62"/>`);
  }
  dots.push(`<g><title>${esc([a.actorId,a.actionId,a.progress===null?null:'progress '+a.progress].filter(x=>x!==null).join(' · '))}</title><circle cx="${cx}" cy="${cy}" r="4" fill="${color}"/>${text(cx+5,cy-6,legend,'actor')}</g>`);
 }
 const unknown=p.actors.filter(a=>!a.position).map(a=>a.actorId);
 const camX=p.cameraSide==='left'?x0:p.cameraSide==='right'?x0+w:x0+w/2;
 const mark=p.cameraSide&&known?`<path d="M ${num(camX-5)} ${num(y0+h+7)} h 10 l -5 -6 z" fill="#81C4FF"/>`:'';
 return [
  `<g><rect x="${x}" y="${y}" width="216" height="191" rx="9" class="panel"/>`,
  text(x+12,y+21,name,'panel-title'),
  `<rect x="${num(x0)}" y="${num(y0)}" width="${num(w)}" height="${num(h)}" rx="2" class="floor"/>`,
  ...moves,...dots,mark,
  !known?text(x+21,y+99,'Layout not supplied','dim'):dots.length===0?text(x+21,y+99,'No verified floor marks','dim'):'',
  text(x+12,y+170,trim('Camera '+(p.cameraSide??'unmapped')+' · '+(p.lightKey??'key unmapped'),31),'dim'),
  unknown.length?text(x+12,y+184,trim('Unmapped: '+unknown.join(', '),32),'dim'):'',
  '</g>'
 ].join('');
}
export function renderContactSheet(board) {
 const {shots}=prepareContactSheet(board);
 const width=1040,row=270,header=126,height=header+Math.max(1,shots.length)*row+12;
 const duration=shots.at(-1)?.endMs??0;
 const pieces=[
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="title desc">`,
  '<title id="title">OBIN private pre-production contact sheet</title>',
  '<desc id="desc">Opening and closing floor schematics for review. Not generated imagery or proof of identity, movement, lighting, or render readiness.</desc>',
  '<style>.sheet{fill:#101823}.outer{fill:#172435;stroke:#2B4059}.panel{fill:#101A27;stroke:#39526D}.floor{fill:#182D41;stroke:#59718C;stroke-dasharray:4 4}text{font:14px system-ui,sans-serif;fill:#E6EDF6}.title{font-size:23px;font-weight:700}.head{font-size:16px;font-weight:700}.dim{font-size:12px;fill:#B7C9DE}.panel-title{font-size:13px;font-weight:700;letter-spacing:1px}.actor{font:10px system-ui,sans-serif;paint-order:stroke;stroke:#102031;stroke-width:3;stroke-linejoin:round}.position{font-size:11px}.rhythm{fill:#A9C7E9;font-size:12px}</style>',
  `<rect class="sheet" width="${width}" height="${height}"/>`,
  text(24,36,'OBIN · Visual pre-production','title'),
  text(24,62,'Private schematic contact sheet · Not generated footage · Verify against approved references before spending','dim'),
  duration?`<rect x="24" y="79" width="992" height="10" rx="3" fill="#2B4059"/>`:'',
  ...shots.map((s,i)=>{
   const xA=24+992*s.startMs/duration,xB=24+992*s.endMs/duration;
   return `<rect x="${num(xA)}" y="79" width="${num(Math.max(.1,xB-xA-.8))}" height="10" fill="${statusColor[s.status]??(i%2?'#8DBDF0':'#96D2EF')}"><title>${esc(s.id+' '+stamp(s.startMs)+'–'+stamp(s.endMs)+' · '+(s.boundary??'cue unavailable'))}</title></rect>`;
  }),
  text(24,109,duration?stamp(0)+'  →  '+stamp(duration):'No shot timeline available','rhythm'),
  ...(shots.length?[]:[text(24,154,'No opening or closing panels are available.','dim')])
 ];
 for(const [i,s] of shots.entries()){
  const y=header+i*row;
  const cam=[s.camera.size,s.camera.angle,s.camera.movement,s.camera.lens&&s.camera.lens+' mm'].filter(Boolean).join(' / ');
  const editing=[s.transition,s.transitionDurationMs?s.transitionDurationMs+' ms':null].filter(Boolean).join(' / ');
  const metadata=[
   'Camera: '+(cam||'unplanned'),
   'Environment: '+(s.environmentId??'not mapped'),
   'Light: '+(s.lighting||'not specified'),
   'Color: '+(s.color||'not specified'),
   'Edit: '+(editing||'not specified')+' · Lip sync: '+(s.lipSync??'unknown'),
   'Approved refs: '+(s.referenceIds.join(', ')||'none assigned'),
   'Background: '+(s.backgroundGuidance.join(' · ')||'no background assignments documented')
  ];
  pieces.push(`<g><rect x="16" y="${y}" width="1008" height="258" rx="9" class="outer"/>`,
    text(28,y+24,trim(s.id,42)+'  ·  '+stamp(s.startMs)+'–'+stamp(s.endMs),'head'),
    text(28,y+47,trim([s.section??'section unknown',s.energy??'energy unknown',s.boundary??'cue unavailable'].join(' · '),63),'rhythm'),
    `<circle cx="866" cy="${y+21}" r="4" fill="${statusColor[s.status]??statusColor.unverified}"/>`,text(877,y+25,s.status,'dim'),
    panelSvg(28,y+56,s.opening,s.roomAspect),panelSvg(253,y+56,s.closing,s.roomAspect));
  let lineY=y+64;
  for(const part of lines(s.objective||'Objective pending',65,2)){
   pieces.push(text(490,lineY,part,'head'));lineY+=19;
  }
  lineY+=4;
  metadata.forEach((label,i)=>{
   for(const part of lines(label,76,i===6?3:i===5?2:1)){
    pieces.push(text(490,lineY,part,'dim'));lineY+=15;
   }
  });
  pieces.push('</g>');
 }
 return pieces.join('')+'</svg>';
}
