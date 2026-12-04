// Unlike SDK queue.submit, this paid POST never retries after an uncertain response.
// The caller's durable job state must already be marked "submitting".
const models=new Set(['minimax/h3-max/reference-to-video','fal-ai/ltx-2.3/audio-to-video','fal-ai/kling-video/v3/standard/image-to-video']);
export function createSingleFalSubmit({fetchImpl=fetch,credentials=()=>process.env.FAL_KEY}={}){
 return async (model,{input}={})=>{
  const key=typeof credentials==='function'?credentials():credentials;
  if(!models.has(model)||typeof key!=='string'||!key.trim()||!input||typeof input!=='object')throw Error('Managed queue configuration required');
  const response=await fetchImpl('https://queue.fal.run/'+model,{
   method:'POST',redirect:'error',headers:{Authorization:'Key '+key,'Content-Type':'application/json',Accept:'application/json'},
   body:JSON.stringify(input),signal:AbortSignal.timeout(40000)
  });
  const valid=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(id);
  const providerReceipt=response.headers?.get('x-fal-request-id');
  const uncertain=message=>{
   const error=Error(message);
   if(valid(providerReceipt))error.providerReceipt=providerReceipt;
   return error;
  };
  if(!response.ok)throw uncertain('Managed queue request not confirmed; reconcile before retry');
  const data=await response.json().catch(()=>null);
  if(!valid(data?.request_id))throw uncertain('Missing managed queue receipt; reconcile before retry');
  return {request_id:data.request_id};
 };
}
