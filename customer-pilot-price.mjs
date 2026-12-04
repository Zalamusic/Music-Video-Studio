import {FULL_VIDEO_TIER,videoPriceCents} from './public/cutloopz-video-pricing.js';
// Legacy defaults for old imports and historical migrations, not new quotes.
export const PILOT_PRICE_CENTS = 6999;
export const PILOT_PRICE_USD = (PILOT_PRICE_CENTS / 100).toFixed(2);
export const LIVE_VIDEO_PRICE_CENTS = FULL_VIDEO_TIER.cents;
export const SHORT_VIDEO_MAX_SECONDS = 60;
export const SHORT_VIDEO_RENDER_CAP_USD = 12;
export function customerVideoPriceCents(environment,durationSeconds) {
 if(!['live','sandbox'].includes(environment))throw Error('Unrecognized PayPal environment');
 const cents=videoPriceCents(durationSeconds);
 if(cents===null)throw Object.assign(Error('Choose 10, 15, 20, 30, or 60 seconds, or a full-length video up to 6 minutes.'),{expose:true});
 return cents;
}
