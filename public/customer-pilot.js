const form=document.querySelector('#intake');
const status=document.querySelector('#status');
const receipt=document.querySelector('#receipt');
const button=form.querySelector('button');
async function upload(kind,file){
 const data=new FormData();data.append('file',file);
 const response=await fetch('/api/customer/pilot/assets/'+kind,{method:'POST',credentials:'same-origin',body:data});
 if(response.status===401)throw Error('Please sign in before uploading.');
 if(!response.ok)throw Error('Upload rejected. Check the file format and size.');
 const result=await response.json();if(typeof result.id!=='string'||result.kind!==kind)throw Error('Invalid upload response');return result.id;
}
form.addEventListener('submit',async event=>{
 event.preventDefault();if(button.disabled)return;
 const f=form.elements;const photos=Array.from(f.photos.files);const song=f.song.files[0];
 if(!song||photos.length<1||photos.length>6||!f.rights.checked){status.textContent='Choose a soundtrack, one to six photos and confirm audio rights.';return;}
 if(song.size>100*1024*1024||photos.some(p=>p.size>20*1024*1024)){status.textContent='Audio must be under 100 MB and each photo under 20 MB.';return;}
 button.disabled=true;receipt.textContent='';
 try{status.textContent='Uploading soundtrack…';const songId=await upload('audio',song);const photoIds=[];
 for(const [i,p] of photos.entries()){status.textContent=`Uploading photo ${i+1} of ${photos.length}…`;photoIds.push(await upload('image',p));}
 const draft={songId,photoIds,artistName:f.artistName.value,durationSeconds:Number(f.durationSeconds.value),format:f.format.value,creativeDirection:f.creativeDirection.value,audioRightsConfirmed:true};
 const saved=await fetch("/api/customer/pilot/drafts",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(draft)});if(!saved.ok)throw Error("Draft validation failed");const draftSaved=await saved.json();receipt.textContent="Draft saved: "+draftSaved.id;showStoryboardButton(draftSaved.id);status.textContent='Assets uploaded. Narrative approval is still required. No order or payment has been created.';
 }catch(e){status.textContent=e.message+' Previously accepted uploads may remain in private storage.';}finally{button.disabled=false;}
});
const reviewPanel=document.createElement('section');receipt.after(reviewPanel);
function element(tag,text,parent){const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;}
async function post(id,step,body={}){const r=await fetch('/api/customer/pilot/drafts/'+encodeURIComponent(id)+'/'+step,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error(step+' failed ('+r.status+').');return r.json();}
function action(parent,label,fn){const b=element('button',label,parent);b.type='button';b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){status.textContent=e.message;}finally{b.disabled=false;}};return b;}
function showStoryboardButton(id){reviewPanel.replaceChildren();action(reviewPanel,'Prepare storyboard',async()=>{status.textContent='Analyzing music and preparing storyboard…';const proposal=await post(id,'storyboard');showReview(id,proposal);status.textContent='Review your storyboard and suggested performance modes.';});}
function showReview(id,proposal){
 reviewPanel.replaceChildren();element('h2','Your music video storyboard',reviewPanel);
 element('p',`${proposal.beats.length} scenes. Open any scene to edit its action or singing mode. Suggested modes are based on available vocal analysis; check them before approving.`,reviewPanel);
 const rows=proposal.beats.map((beat,i)=>{
  const group=element('details','',reviewPanel);group.style.margin='8px 0';
  const summary=element('summary',`Scene ${i+1} · ${beat.startSeconds}–${beat.endSeconds}s`,group);summary.style.cursor='pointer';summary.style.padding='12px';
  const a=element('textarea','',group);a.value=beat.action;a.setAttribute('aria-label','Scene action');
  const mode=element('select','',group);mode.setAttribute('aria-label','Performance mode');
  for(const [v,t] of [['','Choose performance mode'],['false','Cinematic / no visible singing'],['true','Visible singing']]){const o=element('option',t,mode);o.value=v;}
  mode.value=String(typeof beat.singing==='boolean'?beat.singing:beat.vocalActivity===true);
  if(beat.singing==null&&beat.vocalActivity==null)element('p','Vocal timing unavailable; cinematic mode suggested. Change to visible singing where appropriate.',group);
  const update=()=>{summary.textContent=`Scene ${i+1} · ${beat.startSeconds}–${beat.endSeconds}s · ${mode.value==='true'?'Singing':'Cinematic'}`;};mode.addEventListener('change',update);update();
  const technical=element('details','',group);element('summary','Advanced continuity',technical);const fields={};
  for(const [k,v] of Object.entries(beat.continuity)){const label=element('label',k.replace(/([A-Z])/g,' $1'),technical);const input=element('input','',label);input.value=v;fields[k]=input;}
  return {beat,a,mode,fields,group};
 });
 const notice=element('p','',reviewPanel);notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');
 const button=element('button','Approve storyboard & continue',reviewPanel);button.type='button';button.className='gold';
 button.onclick=async()=>{if(button.disabled)return;button.disabled=true;notice.textContent='Saving storyboard…';try{
  const bad=rows.findIndex(r=>!r.mode.value||!r.a.value.trim());if(bad>=0){rows[bad].group.open=true;throw Error(`Complete the action and performance mode for scene ${bad+1}.`);}
  const beats=rows.map(r=>({startSeconds:r.beat.startSeconds,singing:r.mode.value==='true',action:r.a.value,continuity:Object.fromEntries(Object.entries(r.fields).map(([k,v])=>[k,v.value]))}));
  const review=await post(id,'narrative',{reviewConfirmed:true,beats});showFrames(id,review);const done=element('p','Storyboard approved. Review your scene references next. No payment or rendering has started.',reviewPanel);done.setAttribute('role','status');reviewPanel.prepend(done);status.textContent=done.textContent;reviewPanel.scrollIntoView({block:'start'});
 }catch(e){notice.textContent=e.message;status.textContent=e.message;}finally{button.disabled=false;}};
}
function showFrames(id,review){reviewPanel.replaceChildren();element('h2','Approve scene references',reviewPanel);element('p','Supply a distinct reviewed starting image for each singing scene. Generate starting images automatically or supply your own.',reviewPanel);const rows=review.scenes.map((scene,i)=>{const group=element('fieldset','',reviewPanel);element('legend',`Scene ${i+1} · ${scene.engine}`,group);element('p',scene.prompt,group);if(scene.engine!=='ltx')return null;const input=element('input','',group);input.type='file';input.accept='image/jpeg,image/png,image/webp';input.setAttribute('aria-label',`Starting image for scene ${i+1}`);return input;});let generated=null;const count=rows.filter(Boolean).length;if(count)action(reviewPanel,'Generate '+count+' starting images',async()=>{const raw=window.prompt('Enter maximum authorized total image generation cost in USD.');if(raw===null)return;const maxCostUSD=Number(raw);if(!Number.isFinite(maxCostUSD)||maxCostUSD<=0)throw Error('Invalid budget');if(!window.confirm('Authorize paid generation of '+count+' images up to $'+maxCostUSD+'?'))return;status.textContent='Preparing scene images…';generated=await post(id,'generate-frames',{narrativeId:review.id,authorizedFrameCount:count,paidFramesConfirmed:true,maxCostUSD});generated.frameAssetIds.forEach((asset,i)=>{if(asset){const img=element('img','',rows[i].parentElement);img.src='/api/customer/pilot/assets/image/'+encodeURIComponent(asset);img.alt='Generated scene '+(i+1);img.style.maxWidth='100%';}});confirmed.checked=false;status.textContent='Review generated images before approval.';});const label=element('label','I reviewed the scene prompts and selected starting images.',reviewPanel);const confirmed=element('input','',label);confirmed.type='checkbox';action(reviewPanel,'Approve production plan',async()=>{if(!confirmed.checked||rows.some((r,i)=>r&&!r.files[0]&&!generated?.frameAssetIds[i]))throw Error('Complete visual review and supply every required frame.');const frameAssetIds=[];for(const [i,r] of rows.entries())frameAssetIds.push(r?(r.files[0]?await upload('image',r.files[0]):generated.frameAssetIds[i]):null);const result=await post(id,'approve-plan',{narrativeId:review.id,visualReviewConfirmed:true,frameAssetIds});receipt.textContent='Approved plan: '+result.planId;status.textContent='Plan approved for checkout. No payment or rendering has started.';reviewPanel.replaceChildren();showCheckout(id,result.planId);});}

async function orderRequest(path,body){const r=await fetch('/api/customer/pilot/orders'+path,{credentials:'same-origin',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});if(!r.ok)throw Error('Order request failed ('+r.status+').');return r.json();}
function showCheckout(draftId,planId){
 element('h2','Sandbox checkout — $69.99 USD',reviewPanel);
 element('p','Test payment only. Verified capture can queue a render if the server enables paid generation.',reviewPanel);
 let orderId=null;
 action(reviewPanel,'Create test checkout',async()=>{
 if(!orderId){const r=await fetch('/api/customer/pilot/drafts/'+encodeURIComponent(draftId),{credentials:'same-origin'});if(!r.ok)throw Error('Draft unavailable');const d=await r.json();const o=await orderRequest('',{...d,planId});orderId=o.id;receipt.textContent='Order: '+orderId;}
 const p=await orderRequest('/'+encodeURIComponent(orderId)+'/checkout',{});
 if(!/^[A-Za-z0-9_-]+$/.test(p.paypalId))throw Error('Invalid checkout ID');
 reviewPanel.replaceChildren();const a=element('a','Open PayPal sandbox approval',reviewPanel);a.href='https://www.sandbox.paypal.com/checkoutnow?token='+encodeURIComponent(p.paypalId);a.target='_blank';a.rel='noopener noreferrer';
 action(reviewPanel,'Verify approved payment and queue video',async()=>{const result=await orderRequest('/'+encodeURIComponent(orderId)+'/capture',{});status.textContent=result.message;});
 action(reviewPanel,'Refresh production status',async()=>{const result=await orderRequest('/'+encodeURIComponent(orderId));status.textContent=result.message+' ('+result.completedScenes+'/'+result.totalScenes+' scenes)';if(result.state==='complete'&&!reviewPanel.querySelector('[data-download]')){const link=element('a','Download video',reviewPanel);link.dataset.download='true';link.href='/api/customer/videos/'+encodeURIComponent(orderId)+'/download';}});
 });
}
