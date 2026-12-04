// A browser-originated customer mutation must come from this website. Native
// clients without Origin are still subject to the existing session checks.
export function isSameCustomerOrigin(req){
 const origin=req.get?.('origin');
 if(!origin)return req.get?.('sec-fetch-site')!=='cross-site';
 const host=req.get?.('host');
 return !!host&&(req.protocol==='http'||req.protocol==='https')&&origin===req.protocol+'://'+host;
}
