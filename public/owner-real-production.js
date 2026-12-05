'use strict';(()=>{
 const authVersion='real-production-cost-v1',root='/api/customer/owner/production',assetRoot='/api/customer/production/assets';
 const $=id=>document.getElementById(id), project=$('ownerProject'), confirm=$('confirmOwnerProject'), state=$('ownerState');
 const uuid=x=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x||'');
 const usd=x=>Number.isFinite(x)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:6}).format(x):'Not available';
 const stopStates=new Set(['complete','failed','needs-review','unavailable']);
 const openSocketStatus=new Set(['queued','preparing','created','submitting','processing','assembling']);
 let quote=null,heldVariablePayload=null,pendingVariablePayload=null,poll=null,pollToken=0,uploadBusy=false,approving=false;
 async function get(url){const r=await fetch(url,{credentials:'same-origin',cache:'no-store'});if(r.status===401){location.assign('/account.html?return=owner-production');throw Error('Please sign in as the owner.');}if(!r.ok)throw Error('Owner production is temporarily unavailable.');return r.json();}
 async function mutate(url,body){
  const r=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CutLoopz-Owner-Production':authVersion},body:JSON.stringify(body)});
  const data=await r.json().catch(()=>null);if(!r.ok||!data)throw Error(data?.error||'Owner production request could not be completed.');return data;
 }
 async function prepareVariable(body){
  let r,plan;
  for(let attempt=0;attempt<60;attempt++){
   r=await fetch('/api/customer/production/preparation',{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   plan=await r.json().catch(()=>null);
   if(!(plan?.preparationId===body.requestId&&plan?.status==='vocal-preparing'&&r.status===202))break;
   const wait=$('ownerVariablePlan');wait.hidden=false;wait.textContent='Checking the isolated vocal locally. No upload to a generator, request or charge.';
   if(attempt===59)throw Error('Vocal preparation is still running. Select Request quote again to refresh this same preparation without re-uploading.');
   await new Promise(resolve=>setTimeout(resolve,2500));
  }
  if(plan?.preparationId===body.requestId&&plan?.vocalPilot?.status==='lead-and-start-frame-review-required'){
   const voice=plan.vocalPilot, note=$('ownerVariablePlan');
   note.hidden=false;note.textContent='Local vocal candidate '+(voice.window.startMs/1000)+'–'+(voice.window.endMs/1000)+
    ' sec. Review '+voice.candidateDigest+' · preparation '+plan.preparationId;
   throw Error('The exact isolated lead and starting photo need one staging review. No shot was submitted.');
  }
  const reason={
   'not-requested':'Visible singing was not requested.',
   'outside-qualified-duration':'Isolated vocal qualification is available for 15–60 second owner staging tests.',
   'no-verified-audio-driven-route':'No verified audio-driven route was available.',
   'isolated-vocal-path-disabled':'The isolated vocal staging path was not enabled.',
   'held-no-verified-vocal-window':'No exact aligned lead-vocal window was verified.',
   'held-no-reliable-word-evidence':'No exact window had enough reliable local word-timing evidence.',
   'locked-vocal-window-not-in-plan':'The approved vocal window did not survive planning; this quote is on hold.'
  }[plan?.vocalPilot?.status];
  if(!r.ok||plan?.preparationId!==body.requestId||plan?.variableQualification?.renderer!=='oacaa-variable-production-v1'||
   !/^[a-f0-9]{64}$/.test(plan.variableQualification.reviewDigest||'')||plan.variableQualification.dispatchApproved!==false)
   throw Error((reason?reason+' ':'This music-driven plan is not eligible for staging. ')+'Nothing was sent or charged. The fixed renderer was not selected.');
  const note=$('ownerVariablePlan'),singing=plan.timeline.filter(s=>s.lipSync==='planned').length;
  note.hidden=false;note.textContent=plan.timeline.length+' reviewed shots · '+singing+' audio-driven singing '+(singing===1?'shot':'shots')+' planned'+
   (!singing&&reason?' ('+reason+')':'')+' · staged estimate '+usd(plan.variableQualification.estimatedRenderUSD)+
   ' · preparation '+plan.preparationId+' · review '+plan.variableQualification.reviewDigest;
  return {id:body.requestId,renderer:plan.variableQualification.renderer,reviewDigest:plan.variableQualification.reviewDigest};
 }
 async function upload(kind,file){
  const form=new FormData();form.append('file',file);
  const response=await fetch(assetRoot+'/'+kind,{method:'POST',credentials:'same-origin',body:form});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!uuid(result?.id))throw Error('A '+kind+' file was rejected. Check the file format and length.');
  return result.id;
 }
 project.addEventListener('input',()=>{quote=null;heldVariablePayload=null;pendingVariablePayload=null;$('ownerVariablePlan').hidden=true;confirm.hidden=true;confirm.reset();});
 project.addEventListener('submit',async e=>{
  e.preventDefault();if(uploadBusy||approving)return;
  const data=new FormData(project),photos=data.getAll('photos').filter(f=>f.size>0),song=data.get('song');
  if(!song?.size||photos.length<1||photos.length>6){state.textContent='Choose one soundtrack and one to six photos.';return;}
  uploadBusy=true;quote=null;confirm.hidden=true;confirm.reset();$('quoteOwnerProject').disabled=true;
  const fieldset=[...project.elements];for(const input of fieldset)input.disabled=true;
  state.textContent='Uploading and checking your inputs. No render has been sent.';
  try{
   let payload=heldVariablePayload??pendingVariablePayload;
   if(!payload){
    const songId=await upload('audio',song),photoIds=[];
    for(const file of photos)photoIds.push(await upload('image',file));
    payload={songId,photoIds,audioRightsConfirmed:data.has('audioRightsConfirmed'),durationSeconds:Number(data.get('durationSeconds'))};
    for(const key of ['title','artistName','format','productionStyle','creativeDirectionMode','genre','vibe','creativeDirection'])payload[key]=data.get(key);
    if(data.has('variableTimeline')){
     payload.title=String(payload.title||'').trim()||'Owner Production Test';
     payload.requestId=crypto.randomUUID();
     pendingVariablePayload=payload;
    }
   }
   if(pendingVariablePayload){
    payload.obinReview=await prepareVariable(payload);
    heldVariablePayload=payload;pendingVariablePayload=null;
   }
   quote=await mutate(root+'/quotes',payload);
   if(payload.obinReview&&quote.renderer!==payload.obinReview.renderer)throw Error('Wrong renderer returned; no render was sent.');
   if(!uuid(quote.quoteId)||quote.terms!==authVersion)throw Error('Invalid production quote.');
   $('ownerQuote').textContent=quote.title+' · '+quote.durationSeconds+' seconds · '+quote.orientation+
    ' · maximum estimated render cost '+usd(quote.maxEstimatedRenderUSD)+'. Quote expires at '+new Date(quote.expiresAt).toLocaleTimeString()+'.';
   state.textContent='Your quote is ready. No provider request has been sent.';
   confirm.hidden=false;confirm.querySelector('input').focus();
  }catch(err){quote=null;state.textContent=heldVariablePayload?'Variable quote held for staging authorization. No render or charge. Request the quote again after the operator clears this review.':err.message;}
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
   quote=null;heldVariablePayload=null;pendingVariablePayload=null;confirm.hidden=true;confirm.reset();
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
   const shots=job.productionPlan?.shots??[];
   const plannedSinging=shots.filter(shot=>shot.singing).length;
   const recordedSinging=shots.filter(shot=>shot.singing&&shot.recordedEndpoint==='fal-ai/ltx-2.3/audio-to-video').length;
   const pictureOnlyReason={
    'picture-only-style':'The selected style does not request visible singing.',
    'no-verified-audio-driven-route':'No verified audio-driven route was configured.',
    'audio-route-outside-reserved-budget':'The audio-driven route did not fit the reserved budget.',
    'no-local-vocal-activity-evidence':'No local vocal participation evidence was available to Auto.',
    'no-local-vocal-activity-detected':'Local vocal stem analysis did not detect activity.',
    'no-singing-shot-fit':'Measured activity did not fit a singing shot under the reviewed plan.'
   }[job.productionPlan?.vocalPlanning?.reason];
   const singingEvidence=plannedSinging
    ? recordedSinging+' of '+plannedSinging+' planned singing '+(plannedSinging===1?'shot has':'shots have')+
     ' an audio-to-video execution receipt. Mouth accuracy still needs review.'
    : shots.length?'No singing shot was planned. '+(pictureOnlyReason?pictureOnlyReason+' ':'')+
     'Picture-only mouth movement is not lip synchronization.':'No shot plan or provider-linked singing evidence is available.';

   $('ownerQuality').hidden=job.state!=='complete';
   $('ownerQuality').textContent=q?.technical==='verified'
    ? 'File checks passed: '+q.width+' × '+q.height+' at '+q.fps+' fps. '+(q.visualSamples?'Sampled stills were reviewed. ':'') +singingEvidence+' Natural motion and creative editing quality were not verified.'
    : 'No quality report is available for this production.';
   $('ownerShotList').replaceChildren();
   for(const shot of job.productionPlan?.shots??[]){
    const row=document.createElement('li');
    row.textContent=shot.startSeconds+'–'+shot.endSeconds+' s: '+(shot.phase?shot.phase+' · ':'')+(shot.purpose||'Coverage')+' · '+(shot.recordedEndpoint?shot.recordedEndpoint+' (execution receipt)':(shot.endpoint+' (planned; no execution receipt)'))+(shot.singing?' · singing planned ('+shot.vocals+')':' · no visible lead singing planned');
    $('ownerShotList').append(row);
   }
   $('ownerPlan').hidden=!$('ownerShotList').childElementCount;
   $('ownerPlanTime').textContent=Number.isFinite(job.productionPlan?.elapsedSeconds)?'Time from job creation to assembled file: '+job.productionPlan.elapsedSeconds+' s. This is not billed processing time.':'';
   $('ownerReceiptList').replaceChildren();
   for(const receipt of Array.isArray(job.providerRequests)?job.providerRequests:[]){
    const row=document.createElement('li'),code=document.createElement('code');
    row.textContent='Scene '+receipt.scene+' · '+(receipt.endpoint||receipt.engine)+' · try '+receipt.attempt+(receipt.current?' · current':' · earlier')+(receipt.pipelineStatus?' · '+receipt.pipelineStatus:'')+': ';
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
  project.hidden=!cfg.enabled;$('ownerVariableMode').hidden=cfg.variablePreview!==true;
  const id=new URLSearchParams(location.search).get('order');if(id)void watch(id);
  void recent();
 }catch(err){state.textContent=err.message;}})();
 window.addEventListener('pagehide',()=>clearTimeout(poll));
})();
