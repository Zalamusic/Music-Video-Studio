// Private staging perimeter for the existing web service. No deployment,
// identity store, cross-environment permission, or charge is granted here.
import {createHash,timingSafeEqual} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest();
export function isolatedStagingReady(env=process.env){
 if(env.CUTLOOPZ_ISOLATED_STAGING!=='true')return true;
 const token=env.CUTLOOPZ_STAGE_HTTP_TOKEN;
 // Produce values with 32 random bytes encoded as base64url. Alphabet/length
 // validation prevents accidental blank or short Render secret configuration.
 return typeof token==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(token)&&env.CUTLOOPZ_PUBLIC_LAUNCH!=='true'&&
  env.CUTLOOPZ_LIVE_CHECKOUT_ENABLED!=='true'&&env.PAYPAL_ENV!=='live'&&env.CUTLOOPZ_MEMBERSHIP_CHECKOUT_ENABLED!=='true';
}
export function createIsolatedStagingGuard({env=process.env}={}){
 if(env.CUTLOOPZ_ISOLATED_STAGING!=='true')return (_req,_res,next)=>next();
 const ready=isolatedStagingReady(env);
 const expected=ready?digest('staging:'+env.CUTLOOPZ_STAGE_HTTP_TOKEN):null;
 return (req,res,next)=>{
  res.set('Cache-Control','private, no-store').set('X-Robots-Tag','noindex, nofollow, noarchive');
  if(!ready)return res.status(503).json({error:'Isolated staging is not configured.'});
  if((req.method==='GET'||req.method==='HEAD')&&req.path==='/healthz')return next();
  const auth=req.get('authorization');
  const match=typeof auth==='string'&&auth.length<=256?/^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(auth):null;
  if(match){
   const raw=Buffer.from(match[1],'base64').toString('utf8');
   if(raw.startsWith('staging:')&&timingSafeEqual(digest(raw),expected))return next();
  }
  return res.set('WWW-Authenticate','Basic realm="CutLoopz Staging", charset="UTF-8"').status(401).json({error:'Staging access required.'});
 };
}
