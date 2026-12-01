// Pure policy only. Checkout remains sandbox-only; never grant live rewards from it.
export function qualifyingCaptureIds(orders,userId){
 if(!userId) throw Error('Authentication required');
 return [...new Set(orders.filter(o=>o.userId===userId && o.payment?.environment==='live' && o.payment?.verified===true && o.payment?.status==='COMPLETED' && o.payment?.currency==='USD' && Number.isSafeInteger(o.priceCents) && o.priceCents>0 && o.payment.amountCents===o.priceCents && o.captureId && o.captureId===o.payment.captureId && o.deliveryPath && !o.reviewRequired).map(o=>o.captureId))];
}
export function discountedPriceCents(price){
 if(!Number.isSafeInteger(price)||price<=0||price>Math.floor(Number.MAX_SAFE_INTEGER/4)) throw Error('Invalid price');
 return Math.round(price*4/5);
}
