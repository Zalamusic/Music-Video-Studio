// Preserve the exact reviewed prompts, not a later reconstruction.
export function applyReviewedPrompts(plan,scenes){
 if(!Array.isArray(scenes)||scenes.length!==plan.sceneEngines.length)throw Error('Complete reviewed prompts required');
 const scenePrompts=scenes.map((s,i)=>{
 if(s?.startSeconds!==i*5||s.engine!==plan.sceneEngines[i]||typeof s.prompt!=='string'||!s.prompt.trim()||s.prompt.length>5000)throw Error('Invalid reviewed prompt');
 return {startSeconds:s.startSeconds,prompt:s.prompt};
 });
 return {...plan,scenePrompts};
}
