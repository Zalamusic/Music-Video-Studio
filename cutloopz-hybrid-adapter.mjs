// Persist engine in receipt IDs so polling and assembly survive process restarts.
export function createHybridAdapter({minimax,ltx,kling}) {
 const engines={minimax,ltx,kling};
 function decode(id){const m=/^(minimax|ltx|kling):(.+)$/.exec(id);if(!m)throw Error('Invalid hybrid receipt');return [engines[m[1]],m[2]];}
 return {
 async submit(input){const engine=input.engine;if(!engines[engine])throw Error('Explicit scene engine required');if(['ltx','kling'].includes(engine)&&!input.sceneFramePath)throw Error('Provider requires a prepared scene frame');if(input.previousId&&!input.previousId.startsWith('minimax:'))throw Error('Video continuation requires MiniMax predecessor');if(input.previousId&&engine!=='minimax')throw Error('LTX requires frame continuity, not video continuation');const result=await engines[engine].submit({...input,photoPath:input.sceneFramePath||input.photoPath,photoPaths:engine==='ltx'?[input.sceneFramePath]:input.photoPaths,previousId:input.previousId?.slice(8)});return {...result,id:result.id?`${engine}:${result.id}`:null};},
 async status(id){const [a,r]=decode(id);return a.status(r);},
 async download(id,dest){const [a,r]=decode(id);return a.download(r,dest);}
 };
}
