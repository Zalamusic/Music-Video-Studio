const edges=['cut','fade-black'];
const kinds=['match-action','cutaway','slow-motion'];
// Bounded, typed edit instructions. Never insert arbitrary text into FFmpeg.
export function validateEdit(edit){
 if(edit==null)return {entry:'cut',exit:'cut'};
 if(typeof edit!=='object'||!edges.includes(edit.entry)||!edges.includes(edit.exit))throw Error('Invalid cinematic edit');
 const frames=edit.beatCutFrames??0;
 if(!Number.isInteger(frames)||Math.abs(frames)>3)throw Error('Invalid beat cut offset');
 const {kind,sourceRate,grade,exitFadeMs}=edit;
 if(exitFadeMs!==undefined&&(edit.exit!=='fade-black'||!Number.isSafeInteger(exitFadeMs)||exitFadeMs<1||exitFadeMs>2000))
  throw Error('Invalid locked fade duration');
 if(kind!==undefined&&!kinds.includes(kind))throw Error('Invalid edit kind');
 if(sourceRate!==undefined&&(kind!=='slow-motion'||!Number.isFinite(sourceRate)||sourceRate<.8||sourceRate>.95))throw Error('Invalid slow-motion rate');
 if(kind==='match-action'&&edit.entry!=='cut')throw Error('Match action requires a visible hard cut');
 if(grade!==undefined&&(!grade||typeof grade!=='object'||!Number.isFinite(grade.saturation)||grade.saturation<.9||grade.saturation>1.1||!Number.isFinite(grade.brightness)||Math.abs(grade.brightness)>.025))throw Error('Invalid color trim');
 return {entry:edit.entry,exit:edit.exit,...(exitFadeMs===undefined?{}:{exitFadeMs}),...(frames?{beatCutFrames:frames}:{}),...(kind?{kind}:{}),...(kind==='slow-motion'?{sourceRate:sourceRate??.88}:{}),...(grade?{grade:{saturation:grade.saturation,brightness:grade.brightness}}:{})};
}
export function editFilters(edit,seconds,frames){
 const e=validateEdit(edit),d=Math.min(.25,seconds/4),filters=[];
 if(e.grade)filters.push(`eq=saturation=${e.grade.saturation}:brightness=${e.grade.brightness}`);
 if(e.entry==='fade-black')filters.push(`fade=t=in:st=0:d=${d}`);
 if(e.exitFadeMs!==undefined){
  const count=Math.max(1,Math.round(e.exitFadeMs*24/1000));
  if(!Number.isSafeInteger(frames)||frames<2||count>=frames)throw Error('Invalid locked fade frame span');
  filters.push(`fade=t=out:s=${frames-Math.max(2,count)}:n=${Math.max(1,count-1)}`);
 }else if(e.exit==='fade-black')filters.push(`fade=t=out:st=${seconds-d}:d=${d}`);
 return filters;
}

// Source generation windows stay fixed. Move only the final cut and only when
// both neighboring scenes are explicitly non-singing. Preserve total length
// exactly and never retime the visible vocal performance.
export function planFrameEdits(clips,fps=24){
 const edits=clips.map(c=>validateEdit(c.intelligence?.edit));
 const offsets=edits.map(({beatCutFrames:f},i)=>{
  if(f&&(i===0||clips[i].intelligence?.singing!==false||clips[i-1].intelligence?.singing!==false))throw Error('Unsafe edit next to singing');
  return f??0;
 });
 offsets.push(0);
 return edits.map((edit,i)=>{
  const c=clips[i];
  if(edit.kind==='match-action'&&(i===0||!c.intelligence?.blocking?.carryAction||edits[i-1].exit!=='cut'))throw Error('Match action requires an adjacent carrying shot without a fade');
  if(edit.kind==='slow-motion'&&(c.intelligence?.singing!==false||c.intelligence?.blocking?.carryAction||clips[i+1]?.intelligence?.blocking?.carryAction))throw Error('Slow motion requires an isolated non-singing cutaway');
  const frames=c.durationSeconds*fps+offsets[i+1]-offsets[i];
  if(frames<1)throw Error('Empty cinematic edit');
  return {edit,frames,sourceSeconds:c.durationSeconds*(edit.sourceRate??1),startFrame:Math.round(c.startSeconds*fps)+offsets[i],beatCutFrames:offsets[i]};
 });
}
