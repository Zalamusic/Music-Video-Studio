import {createHash} from 'node:crypto';
import nodemailer from 'nodemailer';
import {readCustomerAccountState} from './cutloopz-account-store.js';

const minute=60_000, day=24*60*minute;
const thresholds=[20,10,3,0];
const validEmail=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
export function dueGlamourReminder(expiresAt, now=Date.now()) {
 const delta=(Date.parse(expiresAt)-now)/day;
 if(!Number.isFinite(delta)||delta<=-1||delta>20)return null;
 if(delta<=0)return 0;
 return thresholds.filter(n=>n>0&&delta<=n).at(-1)??null;
}

function makeMailer({env,fetchImpl}) {
 const sender=env.RESEND_FROM_EMAIL || env.CUTLOOPZ_MAIL_FROM;
 if(env.RESEND_API_KEY&&sender)return async ({email,subject,body,id})=>{
  const response=await fetchImpl('https://api.resend.com/emails',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'glamour-'+id},
   body:JSON.stringify({from:sender.includes('<')?sender:`CutLoopz Media <${sender}>`,to:[email],subject,text:body})
  });
  if(!response.ok||!(await response.json())?.id)throw Error('Glamour email provider did not confirm acceptance');
 };
 if(!env.SMTP_USER||!env.SMTP_PASS)return null;
 const transport=nodemailer.createTransport({
  host:'smtp.gmail.com',port:465,secure:true,connectionTimeout:12000,greetingTimeout:12000,socketTimeout:15000,
  auth:{user:env.SMTP_USER,pass:env.SMTP_PASS}
 });
 return async({email,subject,body,id})=>{
  const result=await transport.sendMail({from:{name:'CutLoopz Media',address:env.CUTLOOPZ_MAIL_FROM || env.SMTP_USER},to:email,subject,text:body,messageId:`<glamour-${id}@cutloopz.com>`});
  if(!result.accepted?.length)throw Error('Glamour reminder not accepted');
 };
}
function dashboardLink(env){
 try{
  const url=new URL('/glamour-dashboard.html',env.CUTLOOPZ_APP_URL||env.RENDER_EXTERNAL_URL||'https://cutloopz.com');
  if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;
 }catch{}
 return 'https://cutloopz.com/glamour-dashboard.html';
}

export function buildGlamourReminders({
 store,outputDirectory,recordInApp,env=process.env,fetchImpl=fetch,clock=Date.now,
 listCustomers=async()=>{const {users}=await readCustomerAccountState(outputDirectory);return users.map(({id,email})=>({id,email}));},
 sendMail=makeMailer({env,fetchImpl}),onError=message=>console.warn('[CutLoopz Glamour] '+message),intervalMs=60*minute
}) {
 let timer=null, running=null, stopped=false;
 const ready=typeof recordInApp==='function'||typeof sendMail==='function';
 const link=dashboardLink(env);
 const lastAttempts=new Map();
 async function scan(){
  if(!ready)return;
  const now=clock();
  if(lastAttempts.size>1000)for(const [key,value] of lastAttempts)if(now-value>24*60*minute)lastAttempts.delete(key);
  let emails;
  for(const m of await store.list()){
   if(stopped)break;
   if(m?.status!=='active'||typeof m.customerId!=='string')continue;
   const n=dueGlamourReminder(m.expiresAt,now);
   if(n===null)continue;
   const id=createHash('sha256').update(JSON.stringify([m.customerId,m.expiresAt,n])).digest('hex');
   const state=await store.deliveryState(id);
   const stillCurrent=async()=>m.expiresAt===(await store.get(m.customerId))?.expiresAt;
   const note={
    userId:m.customerId,id:'glamour-'+id,kind:`glamour-expiry-${n}`,
    createdAt:new Date(now).toISOString(),expiresAt:m.expiresAt,url:'/glamour-dashboard.html'
   };
   if(typeof recordInApp==='function'&&!state?.inApp&&await stillCurrent()){
    try{
     if(await recordInApp(note)!==false)await store.markDelivery(id,'inApp',m);
    }catch{onError('Could not record Glamour renewal notification; will retry.');}
   }
   if(typeof sendMail==='function'&&!state?.email&&now-(lastAttempts.get(id)??-Infinity)>=15*minute&&await stillCurrent()){
    try{
     emails??=new Map((await listCustomers()).map(u=>[u.id,u.email]));
     const email=emails.get(m.customerId);
     if(!validEmail(email))continue;
     lastAttempts.set(id,now);
     const date=new Date(m.expiresAt).toLocaleDateString('en-US',{dateStyle:'long',timeZone:'UTC'});
     const subject=n===0?'Your CutLoopz Glamour term has ended':`Your CutLoopz Glamour term ends on ${date}`;
     const body=(n===0?`Your prepaid Glamour membership expired on ${date} (UTC).`:`Your prepaid Glamour membership expires on ${date} (UTC).`)+
      `\n\nThere is no automatic renewal or charge. Review your membership or renew here: ${link}\n\nCutLoopz Media`;
     if(!await stillCurrent())continue;
     await sendMail({email,subject,body,id});
     await store.markDelivery(id,'email',m);
    }catch{onError('Could not deliver a Glamour renewal email; will retry during the current reminder period.');}
   }
  }
 }
 function tick(){
  if(stopped)return Promise.resolve();
  if(!running)running=scan().finally(()=>{running=null;});
  return running;
 }
 function scheduled(){void tick().catch(()=>onError('Glamour reminder scan failed; will retry.'));}
 return {ready,emailConfigured:typeof sendMail==='function',tick,
  start(){if(!timer&&ready){stopped=false;timer=setInterval(scheduled,intervalMs);timer.unref();scheduled();}},
  stop(){stopped=true;if(timer)clearInterval(timer);timer=null;},
  async drain(){await running?.catch(()=>{});}
 };
}
