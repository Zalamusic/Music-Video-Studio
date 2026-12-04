import { quoteGlamourTerm } from './cutloopz-glamour-membership.js';

export function verifiedMembershipOrder({response,order,merchantId,states}) {
 const quote=quoteGlamourTerm(order.termId);
 const amount=(quote.amountCents/100).toFixed(2);
 const p=response, u=p?.purchase_units?.[0];
 if(p?.id!==order.paypalId || p.intent!=='CAPTURE' || !states.includes(p.status) ||
    p.purchase_units?.length!==1 || u?.reference_id!==order.id || u.custom_id!==order.id ||
    u.payee?.merchant_id!==merchantId || u.amount?.currency_code!=='USD' || u.amount?.value!==amount)
  throw Error('Membership order verification failed');
 return {u,amount,quote};
}

// The order comes from the persistent membership registry, never from browser data.
export function createMembershipPaymentVerifier({request,merchantId,store,enabled=false}) {
 if(enabled!==true || typeof request!=='function' || !merchantId || !store) throw Error('Membership payment disabled');
 return async function verifyAndActivate({user,order}) {
  if(!user?.id || order?.customerId!==user.id || !/^[A-Za-z0-9_-]{1,100}$/.test(order.id||'') || !/^[A-Za-z0-9_-]{1,100}$/.test(order.paypalId||'')) throw Error('Membership order unavailable');
  const response=await request('GET','/v2/checkout/orders/'+order.paypalId);
  const {u,amount,quote}=verifiedMembershipOrder({response,order,merchantId,states:['COMPLETED']});
  const captures=u.payments?.captures, c=captures?.[0];
  if(captures?.length!==1 || c?.status!=='COMPLETED' || c.amount?.currency_code!=='USD' ||
     c.amount?.value!==amount || !c.id || !Number.isFinite(Date.parse(c.create_time)))
   throw Error('Membership payment verification failed');
  return store.recordVerifiedCapture({customerId:user.id,termId:order.termId,captureId:c.id,amountCents:quote.amountCents,currency:'USD',capturedAt:c.create_time});
 };
}
