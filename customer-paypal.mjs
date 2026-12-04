function price(o){
 if(!Number.isSafeInteger(o.priceCents)||o.priceCents<=0)throw Error('Invalid authorized order price');
 return (o.priceCents/100).toFixed(2);
}
const providerId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
// The amount/account/order are all taken from trusted storage. Browser approval
// data is a correlation check only and is never evidence that money was paid.
export function createCheckout({orders,request,merchantId,environment='sandbox'}){
 if(!['sandbox','live'].includes(environment)||!merchantId||typeof request!=='function')throw Error('PayPal checkout configuration required');
 function owned(user,id){const o=orders.get(id);if(!user?.id||o?.userId!==user.id||o.ownerAuthorization)throw Error('Order unavailable');return o;}
 function matchingUnit(p,o){
  if(p?.id!==o.paypalId||!Array.isArray(p.purchase_units)||p.purchase_units.length!==1)throw Error('Payment verification failed');
  const u=p.purchase_units[0];
  if(u?.reference_id!==o.id||u.custom_id!==o.id||u.payee?.merchant_id!==merchantId)throw Error('Payment verification failed');
  return u;
 }
 function matchingAmount(amount,o){return amount?.currency_code==='USD'&&amount.value===price(o);}
 return {
  async create(user,id){
   const o=owned(user,id);
   if(o.payment&&o.payment.environment!==environment)throw Error('Payment environment mismatch');
   if(o.paypalId)return o.paypalId;
   const p=await request('POST','/v2/checkout/orders',{
    intent:'CAPTURE',
    purchase_units:[{reference_id:id,custom_id:id,payee:{merchant_id:merchantId},amount:{currency_code:'USD',value:price(o)}}]
   },`create-${id}`);
   if(!providerId(p?.id))throw Error('Missing PayPal order');
   orders.bind(id,p.id);
   return p.id;
  },
  async capture(user,id,approvedId){
   const o=owned(user,id);
   if(!providerId(o.paypalId))throw Error('Checkout not created');
   if(approvedId!==undefined&&(!providerId(approvedId)||approvedId!==o.paypalId))throw Error('Checkout reference mismatch');
   if(o.payment){if(o.payment.environment!==environment)throw Error('Payment environment mismatch');return o.payment;}
   const url='/v2/checkout/orders/'+o.paypalId;
   let p=await request('GET',url);
   if(p?.status==='APPROVED'){
    const unit=matchingUnit(p,{...o,id});
    if(p.intent!=='CAPTURE'||!matchingAmount(unit.amount,o))throw Error('Payment verification failed');
    // Reconcile after a transport error as well, because the original capture
    // might have succeeded. Never advance if the authoritative GET cannot confirm.
    let mutationError;
    try{await request('POST',url+'/capture',{},`capture-${id}`);}catch(error){mutationError=error;}
    p=await request('GET',url);
    if(p?.status!=='COMPLETED'&&mutationError)throw mutationError;
   }
   const u=matchingUnit(p,{...o,id}),c=u.payments?.captures?.[0];
   if(p.status!=='COMPLETED'||(p.intent!==undefined&&p.intent!=='CAPTURE')||
      (u.amount!==undefined&&!matchingAmount(u.amount,o))||
      u.payments?.captures?.length!==1||c?.status!=='COMPLETED'||!matchingAmount(c.amount,o)||!providerId(c.id))throw Error('Payment verification failed');
   const payment={verified:true,status:'COMPLETED',currency:'USD',amountCents:o.priceCents,captureId:c.id,environment};
   orders.record(id,o.paypalId,payment);
   return payment;
  }
 };
}
