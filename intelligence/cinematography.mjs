// Optional validated shot guidance, not physical camera control.
const sizes=['EWS','WS','MWS','MS','MCU','CU','ECU'];
const angles=['eye-level','low','high','dutch','over-the-shoulder','POV'];
const moves=['static','push-in','pull-back','tracking','whip-pan','orbit','handheld','crane'];
export function cinematographyGuidance(s){
 if(s==null)return '';
 if(!sizes.includes(s.size)||!angles.includes(s.angle)||!moves.includes(s.movement)||![16,18,21,24,28,32,35,40,50,65,75,85,100,135].includes(s.lens))throw Error('Invalid cinematography specification');
 if(typeof s.singing!=='boolean')throw Error('Explicit performance flag required');
 if(s.singing&&(!['MS','MCU','CU'].includes(s.size)||['POV','over-the-shoulder'].includes(s.angle)))throw Error('Performance framing requires visible mouth');
 const fields=['identity','wardrobe','environment','props','actionProgress','screenDirection','lighting'];
 const continuity=fields.map(k=>{const v=s.continuity?.[k];if(typeof v!=='string'||!v.trim()||v.length>300)throw Error('Missing or excessive continuity field: '+k);return `${k}: ${v}`;}).join('; ');
 return `Framing ${s.size}, ${s.angle}, ${s.movement}, ${s.lens}mm lens aesthetic. ${continuity}. Natural weight transfer, breathing and motivated gestures when appropriate. ${s.singing?'Keep mouth visible and synchronize to supplied vocal timing.':'Follow specified narrative action without inventing singing.'}`;
}
