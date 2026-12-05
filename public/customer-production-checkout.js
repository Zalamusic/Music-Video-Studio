import {durationLabel} from './cutloopz-video-pricing.js';
const ROOT='/api/customer/production';
const isId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const validPayPalId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const pendingStates=new Set(['queued','created','submitting','processing','assembling','awaiting-production','planned','preparing']);
let sdkSession;
async function getPayPal(config){
 if(!['sandbox','live'].includes(config.environment)||typeof config.clientId!=='string'||!config.clientId)throw Error('Missing PayPal checkout configuration.');
 const key=config.environment+':'+config.clientId;
 if(sdkSession?.key===key)return sdkSession.promise;
 if(sdkSession)throw Error('Checkout configuration changed. Reload this page before paying.');
 const script=document.createElement('script');
 const query=new URLSearchParams({'client-id':config.clientId,currency:'USD',intent:'capture',components:'buttons'});
 script.src='https://www.paypal.com/sdk/js?'+query;
 script.async=true;
 script.dataset.namespace='cutloopzVideoPayPal';
 const promise=new Promise((resolve,reject)=>{
  const fail=()=>{clearTimeout(timer);script.remove();if(sdkSession?.key===key)sdkSession=null;reject(Error('PayPal could not load. Check your connection or ad blocker, then resume checkout.'));};
  const timer=setTimeout(fail,20000);
  script.addEventListener('error',fail,{once:true});
  script.addEventListener('load',()=>{if(!window.cutloopzVideoPayPal?.Buttons)return fail();clearTimeout(timer);resolve(window.cutloopzVideoPayPal);},{once:true});
 });
 sdkSession={key,promise};
 document.head.append(script);
 return promise;
}
function node(tag,caption,parent){
 const el=document.createElement(tag);
 if(caption)el.textContent=caption;
 parent.append(el);return el;
}
function action(parent,text,run){
 const button=node('button',text,parent);
 button.type='button';button.className='gold';
 button.addEventListener('click',async()=>{if(button.disabled)return;button.disabled=true;try{await run();}finally{button.disabled=false;}});
 return button;
}
async function result(response,message){
 let data;try{data=await response.json();}catch{}
 if(response.status===401)throw Error('Please sign in before creating a video.');
 if(!response.ok||!data)throw Error(data?.message||data?.error||message);
 return data;
}
async function request(path,body,base=ROOT+'/orders'){
 const res=await fetch(base+path,{credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
 return result(res,'Production service is temporarily unavailable. Your Studio draft is safe.');
}
async function preparationAvailable(){
 const res=await fetch(ROOT+'/preparation',{credentials:'same-origin',cache:'no-store'});
 if(res.status===404)return false;
 const state=await result(res,'OBIN preparation is unavailable. Your Studio draft is safe.');
 return state.available===true&&state.paidDispatch===false;
}
async function availability(){
 const config=await request('/availability',undefined,ROOT);
 if(!config.available)throw Error('Video checkout is unavailable. Your Studio draft is safe.');
 return config;
}
async function upload(kind,file){
 const body=new FormData();body.append('file',file);
 const response=await fetch('/api/customer/production/assets/'+kind,{method:'POST',credentials:'same-origin',body});
 const uploaded=await result(response,'Upload rejected. Check the file format and size.');
 if(!validPayPalId(uploaded.id)||uploaded.kind!==kind)throw Error('Invalid upload response.');
 return uploaded.id;
}

export function mountProductionCheckout({status,receipt,results,progressText,progress,video,download,cinema,jobId,resume,onActiveOrder=()=>{}}){
 const panel=document.createElement('section');panel.className='v57-review';receipt.after(panel);
 let active=null,timer=null,snapshot=null,buttons=null;
 const clearTimer=()=>{if(timer!==null){clearTimeout(timer);timer=null;}};
 const closeButtons=()=>{const prior=buttons;buttons=null;if(prior)Promise.resolve().then(()=>prior.close()).catch(()=>{});};
 const notify=(message,bad=false)=>{status.textContent=message;status.style.color=bad?'#ffafaa':'';};
 const orderPath=(id,step='')=>'/'+encodeURIComponent(id)+step;
 const clearResult=()=>{
  results.hidden=true;video.hidden=true;download.hidden=true;cinema.hidden=true;
  video.removeAttribute('src');download.removeAttribute('href');jobId.textContent='';
 };
 function select(id){
  if(!isId(id))throw Error('Invalid order reference.');
  clearTimer();closeButtons();panel.replaceChildren();clearResult();
  active=id;resume.hidden=false;receipt.textContent='Order: '+id;onActiveOrder(id);
 }
 function describe(order){
  const duration=Number.isInteger(order.durationSeconds)&&order.durationSeconds>0?' · '+durationLabel(order.durationSeconds):'';
  return (order.title||'Music video')+duration;
 }
 function showStatus(order){
  if(active!==order.id)return;
  clearTimer();
  notify(order.message||'Check your order status again shortly.');
  if(!order.paid)return;
  if(/^\d+\.\d{2}$/.test(order.price)&&order.currency==='USD'){
   receipt.textContent=describe(order)+' · '+(order.environment==='sandbox'?'Sandbox payment: ':'Paid: ')+'$'+order.price+' USD';
  }
  closeButtons();panel.replaceChildren();results.hidden=false;jobId.textContent='Order: '+order.id;
  const complete=order.state==='complete';
  progress.value=complete?100:order.totalScenes?Math.round(100*order.completedScenes/order.totalScenes):0;
  progressText.textContent=complete?'Video ready':order.totalScenes?`${order.completedScenes} of ${order.totalScenes} scenes ready`:'Payment verified · Production updates appear here';
  cinema.href='/cinema.html?order='+encodeURIComponent(order.id);cinema.hidden=false;
  if(complete){
   video.src='/api/customer/videos/'+encodeURIComponent(order.id)+'/play';video.hidden=false;
   download.href='/api/customer/videos/'+encodeURIComponent(order.id)+'/download';download.hidden=false;
  }else if(pendingStates.has(order.state)||!['failed','needs-review','unavailable'].includes(order.state)){
   const id=order.id;timer=setTimeout(()=>void poll(id),8000);
  }
 }
 async function poll(id){
  if(id!==active)return;
  try{const current=await request(orderPath(id));if(active===id)showStatus(current);}
  catch{if(active===id)notify('Production status is temporarily unavailable. Use Resume My Order to check again.',true);}
 }
 function bindOrder(id){return request(orderPath(id,'/checkout'),{});}
 async function verify(id,paypalId){
  try{
   if(!validPayPalId(paypalId))throw Error('Invalid PayPal approval reference.');
   const current=await request(orderPath(id,'/capture'),{paypalId});
   if(active===id){
    if(current.paid!==true)throw Error('Payment not yet confirmed.');
    showStatus(current);
   }
  }catch(error){
   if(active===id)notify('Payment not verified yet. Use “Check approved payment” if you already approved it in PayPal. Do not place a second order.',true);
   throw error;
  }
 }
 async function showCheckout(order,config){
  const id=order.id;if(active!==id)return;
  closeButtons();panel.replaceChildren();
  if(order.environment!==config.environment||order.currency!=='USD'||!/^\d+\.\d{2}$/.test(order.price))throw Error('Checkout price could not be verified.');
  node('h4',config.environment==='sandbox'?'PayPal sandbox checkout':'PayPal checkout',panel);
  node('p',describe(order),panel);
  node('p',config.environment==='sandbox'?`Test amount: $${order.price} USD. Do not use a real payment account.`:`Total: $${order.price} USD. OBIN begins production after PayPal confirms payment.`,panel);
  const mount=node('div','',panel);
  let verifying=false,started=order.checkoutStarted===true;
  const recovery=action(panel,'Check approved payment',async()=>{
   try{
    const {paypalId}=await bindOrder(id);await verify(id,paypalId);
   }catch{if(active===id)notify('Payment not verified. If you have not approved payment, use the PayPal button above. If you already approved, check again before placing a new order.',true);}
  });
  recovery.hidden=!started;
  const sdk=await getPayPal(config);
  if(active!==id||!mount.isConnected)return;
  const instance=sdk.Buttons({
   createOrder:async()=>{
    if(active!==id)throw Error('This checkout is no longer open.');
    const {paypalId}=await bindOrder(id);
    if(!validPayPalId(paypalId))throw Error('Invalid PayPal order reference.');
    started=true;recovery.hidden=false;return paypalId;
   },
   onApprove:async data=>{
    verifying=true;recovery.disabled=true;
    if(active===id)notify('Verifying PayPal payment…');
    try{await verify(id,data?.orderID);}
    finally{verifying=false;recovery.disabled=false;}
   },
   onCancel:()=>{if(active===id)notify('PayPal closed without confirming payment. You can resume this order.');},
   onError:()=>{if(active===id&&!verifying)notify(started?'PayPal did not finish. If you approved it, use “Check approved payment” before placing another order.':'Could not start PayPal. Use Resume My Order to try again.',true);}
  });
  buttons=instance;
  if(!instance.isEligible())throw Error('PayPal is unavailable in this browser. Try resuming your order in another supported browser.');
  await instance.render(mount);
  if(active===id&&!status.textContent.includes('Verifying'))notify('Your order is ready for PayPal checkout.');
 }
 async function restore(id){
  if(!isId(id))throw Error('Invalid order reference.');
  notify('Checking your saved order…');
  const current=await request(orderPath(id));
  if(current.id!==id)throw Error('Order unavailable.');
  select(id);
  if(current.paid){showStatus(current);return;}
  await showCheckout(current,await availability());
 }
 async function create({song,photos,savedPhotoIds=[],...details}){
  const fileRefs=[song,...photos];
  const signature=JSON.stringify({...details,savedPhotoIds});
  if(!snapshot||snapshot.signature!==signature||snapshot.files.length!==fileRefs.length||fileRefs.some((file,i)=>file!==snapshot.files[i])){
   snapshot={signature,files:fileRefs,requestId:crypto.randomUUID(),songId:null,photoIds:[]};
  }
  if(snapshot.order){await restore(snapshot.order.id);return;}
  const stage=snapshot;
  const useObin=await preparationAvailable();
  if(snapshot!==stage)return;
  const config=useObin?null:await availability(); // old release: preserve checkout availability before upload
  notify('Uploading your soundtrack…');
  stage.songId ||=await upload('audio',song);
  for(const [i,file] of photos.entries()){
   if(snapshot!==stage)return;
   if(!stage.photoIds[i]){notify(`Uploading artist photo ${i+1} of ${photos.length}…`);stage.photoIds[i]=await upload('image',file);}
  }
  if(snapshot!==stage)return;
  const payload={...details,songId:stage.songId,photoIds:[...stage.photoIds,...savedPhotoIds],requestId:stage.requestId,audioRightsConfirmed:true};
  async function proceed(obinReview){
   if(snapshot!==stage)return;
   const checkoutConfig=config??await availability();
   if(snapshot!==stage)return;
   notify('Checking your files and preparing checkout…');
   const order=await request('',{...payload,...(obinReview?{obinReview}:{})});
   if(!isId(order.id))throw Error('Invalid order reference.');
   if(snapshot!==stage)return;
   stage.order=order;select(order.id);await showCheckout(order,checkoutConfig);
  }
  if(!useObin){await proceed();return;}
  notify('OBIN is analyzing your music and preparing a private shot plan…');
  stage.preparation ||= await request('/preparation',payload,ROOT);
  if(snapshot!==stage)return;
  const p=stage.preparation;
  if(p.preparationId!==stage.requestId||p.variableDispatch!==false)throw Error('This production review could not be verified.');
  clearTimer();closeButtons();active=null;panel.replaceChildren();
  node('h4','Review your OBIN preparation',panel);
  node('p',`${details.title||'Music video'} · ${details.durationSeconds} seconds`,panel);
  node('p',p.message||'Your media remains private. Nothing was charged.',panel);
  if(Array.isArray(p.cinematicKnowledge?.applied)&&p.cinematicKnowledge.applied.length){
   const descriptions={
    'visual-bookend-frames':'Compare opening and closing poses across cuts',
    'visual-world-anchor':'Keep floor marks and key lighting stable across camera angles',
    'visual-identity-anchors':'Compare returning characters to approved visual anchors',
    'visual-wardrobe-boundary':'Review wardrobe continuity across cuts',
    'visual-reference-coverage':'Check approved reference coverage before choosing angles',
    'visual-fabric-contact':'Check fabric and accessory clearance before the next shot',
    'visual-portal-handoff':'Continue motion from the prior doorway or stair beat',
    'visual-ensemble-intent':'Give approved background characters distinct timing and actions',
    'visual-rhythm-performance':'Use the score and verified vocal windows for the performance',
   };
   const list=node('ul','',panel);
   for(const lesson of p.cinematicKnowledge.applied.slice(0,9)){
    if(!Object.hasOwn(descriptions,lesson.id)||!Number.isInteger(lesson.shots)||lesson.shots<1||lesson.shots>72)continue;
    node('li',descriptions[lesson.id]+' ('+lesson.shots+' '+(lesson.shots===1?'shot':'shots')+')',list);
   }
  }
  if(Array.isArray(p.timeline)&&p.timeline.length){
   const list=node('ol','',panel);
   for(const shot of p.timeline.slice(0,72)){
     if(!Number.isFinite(shot.startMs)||!Number.isFinite(shot.endMs)||shot.endMs<=shot.startMs)continue;
     node('li',`${(shot.startMs/1000).toFixed(1)}–${(shot.endMs/1000).toFixed(1)}s · ${String(shot.task||'Shot').slice(0,160)}`,list);
   }
  }
  node('p','The variable-shot preview is not the current paid render plan. Checkout uses CutLoopz’s existing production renderer. No charge until you approve checkout.',panel);
  action(panel,'Continue with current production renderer',async()=>{
   try{await proceed({id:p.preparationId,renderer:'existing-fixed-production'});}
   catch(error){notify(error.message,true);}
  });
  notify('Review your plan before continuing. Nothing has been charged.');
 }
 return {create,restore,reset(){clearTimer();closeButtons();active=null;snapshot=null;panel.replaceChildren();receipt.textContent='';clearResult();notify('');}};
}
