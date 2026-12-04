// Quotes are selected from the validated server duration; persisted orders keep
// their original price, including any already-reserved reward.
export const PILOT_PRICE_CENTS = 6999;
export const PILOT_PRICE_USD = (PILOT_PRICE_CENTS / 100).toFixed(2);
export const LIVE_VIDEO_PRICE_CENTS = 7999;
export const SHORT_VIDEO_PRICE_CENTS = 2499;
export const SHORT_VIDEO_MAX_SECONDS = 60;
export const SHORT_VIDEO_RENDER_CAP_USD = 12;
export function customerVideoPriceCents(environment,durationSeconds) {
 if(!['live','sandbox'].includes(environment))throw Error('Unrecognized PayPal environment');
 if(Number.isInteger(durationSeconds)&&durationSeconds>=15&&durationSeconds<=SHORT_VIDEO_MAX_SECONDS&&durationSeconds%5===0)return SHORT_VIDEO_PRICE_CENTS;
 return environment==='live'?LIVE_VIDEO_PRICE_CENTS:PILOT_PRICE_CENTS;
}
