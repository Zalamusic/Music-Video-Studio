// Bounded editing instructions; no arbitrary FFmpeg expressions.
export function validateEdit(edit){
 if(edit==null)return {entry:'cut',exit:'cut'};
 if(typeof edit!=='object'||!['cut','fade-black'].includes(edit.entry)||!['cut','fade-black'].includes(edit.exit))throw Error('Invalid cinematic edit');
 const frames=edit.beatCutFrames??0;
 if(!Number.isInteger(frames)||Math.abs(frames)>3)throw Error('Invalid beat cut offset');
 return {entry:edit.entry,exit:edit.exit,...(frames?{beatCutFrames:frames}:{})};
}
export function editFilters(edit,seconds){
 const e=validateEdit(edit),d=Math.min(.25,seconds/4),filters=[];
 if(e.entry==='fade-black')filters.push(`fade=t=in:st=0:d=${d}`);
 if(e.exit==='fade-black')filters.push(`fade=t=out:st=${seconds-d}:d=${d}`);
 return filters;
}
