// Prompt conditioning only; not a motion detector or a verified physical simulator.
const rules=[
 [/\b(walk\w*|runway|tarmac|approach\w*|stride\w*)\b/i,'Locomotion: grounded alternating steps, coordinated pelvis and shoulders, believable weight transfer, no foot sliding.'],
 [/\b(stairs?|ascend\w*|descend\w*|climb\w*)\b/i,'Stairs: one foot lands securely before weight transfer; maintain balance, natural handrail contact if used.'],
 [/\b(turn\w*|rotat\w*|look\w*)\b/i,'Orientation: eyes and head lead natural torso rotation; maintain spatial orientation and intended gaze target.'],
 [/\b(hug\w*|embrace\w*|greet\w*|handshake\w*)\b/i,'Interaction: reciprocal gaze and response, approach before contact, plausible arm placement and release; address the intended person, not the camera.'],
 [/\b(toast\w*|glass\w*|champagne)\b/i,'Props: stable grip, consistent object geometry, believable contact and separation without interpenetration.'],
 [/\b(danc\w*|rhythm\w*|bop\w*)\b/i,'Rhythm: respond to supplied music with natural weight shifts and individual timing; avoid identical mirrored gestures unless choreography requires it.'],
 [/\b(friend\w*|crowd\w*|pilot\w*|group\w*|people|characters)\b/i,'Ensemble: preserve each established identity and outfit; distinguish unspecified supporting characters by appearance, posture and independent reactions.']
];
export function behaviorDirection(scene){
 if(typeof scene!=='string'||!scene.trim())throw Error('Scene direction required');
 const active=rules.filter(([pattern])=>pattern.test(scene)).map(([,rule])=>rule);
 return ['Human performance: natural blinking, breathing, relaxed hands, plausible inertia and subtle expressions. Preserve the requested action, setting and wardrobe; do not add actions or people.',...active,'Follow the scene’s explicit singing or non-singing direction; do not invent lyrics or dialogue.'].join('\n');
}
