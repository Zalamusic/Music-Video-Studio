// Persistent cast descriptions; prompt guidance, not motion conditioning.
export function ensembleGuidance(cast=[]){
 if(!Array.isArray(cast)||cast.length>12)throw Error('Invalid cast');
 const ids=new Set();
 const lines=cast.map(c=>{if(typeof c.id!=='string'||!c.id.trim()||ids.has(c.id))throw Error('Unique cast IDs required');ids.add(c.id);return [c.id,c.appearance,c.wardrobe,c.activity,c.position,c.relationship].map(x=>String(x||'').slice(0,250)).join(' | ')});
 return lines.length?`Persistent cast (identity | appearance | wardrobe | activity | position | relationship):\n${lines.join('\n')}\nPreserve distinct faces and physiques, independent timing, reciprocal gaze, grounded feet and plausible contact. Do not clone characters or reset completed actions.`:'';
}
