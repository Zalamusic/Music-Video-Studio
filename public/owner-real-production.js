'use strict';(()=>{
 const authVersion='real-production-cost-v1',root='/api/customer/owner/production',assetRoot='/api/customer/production/assets';
 const $=id=>document.getElementById(id), project=$('ownerProject'), confirm=$('confirmOwnerProject'), state=$('ownerState');
 const uuid=x=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x||'');
 const usd=x=>Number.isFinite(x)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:6}).format(x):'Not available';
 const stopStates=new Set(['complete','failed','needs-review','unavailable']);
 const openSocketStatus=new Set(['queued','preparing','created','submitting','processing','assembling']);
 let quote=null,poll=null,pollToken=0,uploadBusy=false,approving=false;
 async function get(url){const r=await fetch(url,{credentials:'same-origin',cache:'no-store'});if(r.status===401){location.assign('/account.html?return=owner-production');throw Error('Please sign in as the owner.');}if(!r.ok)throw Error('Owner production is temporarily unavailable.');return r.json();}
 async function mutate(url,body){
  const r=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CutLoopz-Owner-Production':authVersion},body:JSON.stringify(body)});
  const data=await r.json().catch(()=>null);if(!r.ok||!data)throw Error(data?.error||'Owner production request could not be completed.');return data;
 }
 async function upload(kind,file){
  const form=new FormData();form.append('file',file);
  const response=await fetch(assetRoot+'/'+kind,{method:'POST',credentials:'same-origin',body:form});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!uuid(result?.id))throw Error('A '+kind+' file was rejected. Check the file format and length.');
  return result.id;
 }
 project.addEventListener('input',()=>{quote=null;confirm.hidden=true;confirm.reset();});
 project.addEventListener('submit',async e=>{
  e.preventDefault();if(uploadBusy||approving)return;
  const data=new FormData(project),photos=data.getAll('photos').filter(f=>f.size>0),song=data.get('song');
  if(!song?.size||photos.length<1||photos.length>6){state.textContent='Choose one soundtrack and one to six photos.';return;}
  uploadBusy=true;quote=null;confirm.hidden=true;confirm.reset();$('quoteOwnerProject').disabled=true;
  const fieldset=[...project.elements];for(const input of fieldset)input.disabled=true;
  state.textContent='Uploading and checking your inputs. No render has been sent.';
  try{
   const songId=await upload('audio',song),photoIds=[];
   for(const file of photos)photoIds.push(await upload('image',file));
   const payload={songId,photoIds,audioRightsConfirmed:data.has('audioRightsConfirmed'),durationSeconds:Number(data.get('durationSeconds'))};
   for(const key of ['title','artistName','format','productionStyle','creativeDirectionMode','genre','vibe','creativeDirection'])payload[key]=data.get(key);
   quote=await mutate(root+'/quotes',payload);
   if(!uuid(quote.quoteId)||quote.terms!==authVersion)throw Error('Invalid production quote.');
   $('ownerQuote').textContent=quote.title+' · '+quote.durationSeconds+' seconds · '+quote.orientation+
    ' · maximum estimated render cost '+usd(quote.maxEstimatedRenderUSD)+'. Quote expires at '+new Date(quote.expiresAt).toLocaleTimeString()+'.';
   state.textContent='Your quote is ready. No provider request has been sent.';
   confirm.hidden=false;confirm.querySelector('input').focus();
  }catch(err){quote=null;state.textContent=err.message;}
  finally{uploadBusy=false;for(const input of fieldset)input.disabled=false;}
 });
 confirm.addEventListener('submit',async e=>{
  e.preventDefault();if(approving||uploadBusy||!quote||!confirm.elements.approvePaidRender.checked)return;
  approving=true;const button=confirm.querySelector('button');button.disabled=true;
  try{
   const q=quote;
   if(Date.now()>=Date.parse(q.expiresAt))throw Error('This quote expired. Request another before approving.');
   const result=await mutate(root+'/quotes/'+encodeURIComponent(q.quoteId)+'/approve',{
    approvePaidRender:true,approvalTerms:q.terms,approvalMicros:q.approvalMicros
   });
   if(!uuid(result.id))throw Error('Could not read your queued order.');
   quote=null;confirm.hidden=true;confirm.reset();
   state.textContent='Owner test approved and queued. No PayPal payment was taken.';
   history.replaceState(null,'',location.pathname+'?order='+encodeURIComponent(result.id));void watch(result.id);void recent();
  }catch(err){state.textContent=err.message;}
  finally{approving=false;button.disabled=false;}
 });
 async function watch(id){
  if(!uuid(id))return;clearTimeout(poll);const token=++pollToken;
  $('ownerJob').hidden=false;$('ownerJobStatus').textContent='Reading production status…';
  try{
   const job=await get(root+'/orders/'+encodeURIComponent(id));if(token!==pollToken)return;
   $('ownerJobStatus').textContent=job.title+': '+job.message+(job.totalScenes>0?' '+job.completedScenes+' of '+job.totalScenes+' scenes ready.':'');
   $('ownerCost').textContent='Maximum estimated render cost: '+usd(job.maxEstimatedRenderUSD)+'. Actual provider cost: '+(job.actualProviderCostUSD==null?'not verified.':usd(job.actualProviderCostUSD)+'.');
   const q=job.quality;
   $('ownerQuality').hidden=job.state!=='complete';
   $('ownerQuality').textContent=q?.technical==='verified'
    ? 'File checks passed: '+q.width+' × '+q.height+' at '+q.fps+' fps. '+(q.visualSamples?'Sampled stills were reviewed. ':'')+'Singing sync, natural motion and creative editing quality were not verified.'
    : 'No quality report is available for this production.';
   $('ownerShotList').replaceChildren();
   for(const shot of job.productionPlan?.shots??[]){
    const row=document.createElement('li');
    row.textContent=shot.startSeconds+'–'+shot.endSeconds+' s: '+(shot.purpose||'Coverage')+' · '+shot.endpoint+(shot.singing?' · singing planned ('+shot.vocals+')':' · no visible lead singing planned');
    $('ownerShotList').append(row);
   }
   $('ownerPlan').hidden=!$('ownerShotList').childElementCount;
   $('ownerPlanTime').textContent=Number.isFinite(job.productionPlan?.elapsedSeconds)?'Time from job creation to assembled file: '+job.productionPlan.elapsedSeconds+' s. This is not billed processing time.':'';
   $('ownerReceiptList').replaceChildren();
   for(const receipt of Array.isArray(job.providerRequests)?job.providerRequests:[]){
    const row=document.createElement('li'),code=document.createElement('code');
    row.textContent='Scene '+receipt.scene+' · '+receipt.engine+' · try '+receipt.attempt+': ';
    code.textContent=receipt.requestId;row.append(code);$('ownerReceiptList').append(row);
   }
   $('ownerReceipts').hidden=!$('ownerReceiptList').childElementCount;
   $('ownerResult').hidden=!(job.state==='complete'&&/^\/cinema\.html\?order=[a-f0-9-]{36}$/i.test(job.resultUrl||''));
   if(!$('ownerResult').hidden)$('ownerResult').href=job.resultUrl;
   if(!stopStates.has(job.state)&&openSocketStatus.has(job.state))poll=setTimeout(()=>watch(id),5000);
  }catch(err){if(token===pollToken){$('ownerJobStatus').textContent=err.message;poll=setTimeout(()=>watch(id),15000);}}
 }
 async function recent(){
  try{
   const {orders}=await get(root+'/orders');
   $('ownerRecentList').replaceChildren();
   for(const job of orders){
    if(!uuid(job.id))continue;
    const row=document.createElement('li'),link=document.createElement('a');
    link.href=location.pathname+'?order='+encodeURIComponent(job.id);
    link.textContent=job.title+' · '+job.state;
    row.append(link);$('ownerRecentList').append(row);
   }
   $('ownerRecent').hidden=!$('ownerRecentList').childElementCount;
  }catch{}
 }
 (async()=>{try{
  const cfg=await get(root+'/config');
  state.textContent=cfg.enabled?'Owner renders are available up to '+usd(cfg.maxEstimatedRenderUSD)+' estimated per job. Requesting a quote does not send a render.':'The owner render pathway is disabled. Previously queued jobs are still visible.';
  project.hidden=!cfg.enabled;
  const id=new URLSearchParams(location.search).get('order');if(id)void watch(id);
  void recent();
 }catch(err){state.textContent=err.message;}})();
 window.addEventListener('pagehide',()=>clearTimeout(poll));
})();
