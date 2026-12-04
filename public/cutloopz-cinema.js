'use strict';(()=>{
 const params=new URLSearchParams(location.search),share=params.get('share'),job=params.get('job');
 const expired=document.getElementById('cinemaExpired');
 const video=document.getElementById('reviewVideo'),empty=document.getElementById('emptyScreen'),status=document.getElementById('cinemaStatus'),download=document.getElementById('downloadCinemaVideo'),shareButton=document.getElementById('shareCinemaVideo');
 const isId=s=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s||'');
 const order=params.get('order');
 if(isId(order)){
  status.textContent='Checking your production…';
  shareButton.hidden=true;
  fetch('/api/customer/notification-result/'+encodeURIComponent(order),{credentials:'same-origin',cache:'no-store'}).then(async response=>{
   if(response.status===401){location.replace('/account.html?return=cinema&order='+encodeURIComponent(order));return;}
   if(!response.ok)throw Error('Order unavailable');
   const result=await response.json();status.textContent=result.message||'Production status unavailable';
   if(result.state==='unavailable')expired.hidden=false;
   if(!result.canPlay)return;
   if(Number.isFinite(Date.parse(result.expiresAt)))status.textContent+=' Download by '+new Date(result.expiresAt).toLocaleString()+'.';
   const base='/api/customer/videos/'+encodeURIComponent(order);
   const social=document.getElementById('cinemaSocial'), deviceShare=document.getElementById('cinemaDeviceShare');
   const socialStatus=document.getElementById('cinemaSocialStatus');
   let shareFile=null;
   function clearFile(){shareFile=null;deviceShare.textContent='Prepare video for device sharing';}
   window.addEventListener('pagehide',clearFile);
   if(typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&typeof File==='function'&&
     navigator.canShare({files:[new File([''],'CutLoopz.mp4',{type:'video/mp4'})]})){
    deviceShare.hidden=false;
    deviceShare.addEventListener('click',async()=>{
     if(shareFile){
      try{await navigator.share({files:[shareFile],title:'CutLoopz Music Video'});socialStatus.textContent='Video handed to your selected app.';}
      catch(e){if(e.name!=='AbortError')socialStatus.textContent='Sharing did not open. Use Download video instead.';}
      return;
     }
     const sizeLimit=32*1024*1024;
     deviceShare.disabled=true;socialStatus.textContent='Getting your MP4 ready…';
     try{
      const head=await fetch(base+'/download',{method:'HEAD',credentials:'same-origin',cache:'no-store',redirect:'error'});
      const size=Number(head.headers.get('Content-Length'));
      if(!head.ok||!Number.isSafeInteger(size)||size<1||size>sizeLimit)throw Error('Size unavailable or unsupported');
      const response=await fetch(base+'/download',{credentials:'same-origin',cache:'no-store',redirect:'error'});
      if(!response.ok||response.headers.get('Content-Type')!=='video/mp4'||Number(response.headers.get('Content-Length'))!==size)throw Error('Video unavailable');
      const clip=await response.blob();
      if(clip.size!==size||social.hidden)throw Error('Video unavailable');
      shareFile=new File([clip],'CutLoopz-Music-Video.mp4',{type:'video/mp4'});
      if(!navigator.canShare({files:[shareFile]})){clearFile();throw Error('File unsupported');}
      deviceShare.textContent='Share MP4 with an app';socialStatus.textContent='Ready. Tap Share MP4 with an app to choose where it goes.';
     }catch{socialStatus.textContent='Device sharing is unavailable for this file. Download the video and upload it to your platform instead.';}
     finally{deviceShare.disabled=false;}
    });
   }
   video.addEventListener('loadedmetadata',()=>{empty.hidden=true;expired.hidden=true;video.classList.add('is-ready');download.href=base+'/download';download.hidden=false;social.hidden=false;});
   video.addEventListener('error',()=>{expired.hidden=false;empty.hidden=false;video.classList.remove('is-ready');download.hidden=true;social.hidden=true;clearFile();status.textContent='Video unavailable or expired.';});
   video.src=base+'/play';
  }).catch(()=>{status.textContent='Unable to access this production. Please try again.';});
  return;
 }
 let activeShareUrl=isId(share)?location.origin+'/watch/'+encodeURIComponent(share):null;
 if(!isId(share)&&!isId(job))return;
 const url=isId(share)?'/stream/'+encodeURIComponent(share):'/api/cutloopz-production/local/jobs/'+encodeURIComponent(job)+'/video';
 const downloadUrl=isId(share)?'/download/'+encodeURIComponent(share):url;
 status.textContent='Checking your video access…';
 video.addEventListener('loadedmetadata',()=>{expired.hidden=true;empty.hidden=true;video.classList.add('is-ready');download.hidden=false;download.href=downloadUrl;status.textContent='Your video is ready to review.';
  shareButton.hidden=false;shareButton.textContent=isId(share)?'Share review link':'Create 7-day review link';
 });
 video.addEventListener('error',()=>{expired.hidden=false;video.classList.remove('is-ready');empty.hidden=false;status.textContent='This video is unavailable, the review link expired, or this account is not authorized. Sign in to the owner account or request a new link.';download.hidden=true;shareButton.hidden=true;});
 video.src=url;
 shareButton.addEventListener('click',async()=>{
  if(!activeShareUrl){
   if(!isId(job))return;
   shareButton.disabled=true;status.textContent='Creating a 7-day private review link…';
   try{
    const response=await fetch('/api/cutloopz-production/local/jobs/'+encodeURIComponent(job)+'/share',{method:'POST',credentials:'same-origin'});
    const result=await response.json();
    if(!response.ok||!result.ok||!/^\/watch\/[0-9a-f-]{36}$/i.test(result.url))throw Error(result.error||'Unable to create a share link.');
    activeShareUrl=location.origin+result.url;
    document.getElementById('cinemaShareManual').href=activeShareUrl;document.getElementById('cinemaShareFallback').hidden=false;
    shareButton.textContent='Share review link';status.textContent='Private review link created. It expires in seven days; anyone with the link can view it.';
   }catch(error){status.textContent=error.message||'Share link could not be created.';shareButton.disabled=false;return;}
   shareButton.disabled=false;
  }
  if(navigator.share){try{await navigator.share({title:'CutLoopz Artist Cinema',url:activeShareUrl});return;}catch(e){if(e.name==='AbortError')return;}}
  try{await navigator.clipboard.writeText(activeShareUrl);status.textContent='Private review link copied. Anyone with the link can view it until expiration.';}
  catch{status.textContent='Sharing is unavailable on this device. The 7-day link was created; please use a browser that supports Copy or Share.';}
 });
 if(isId(job))status.textContent='Private owner preview. Sign in with the authorized CutLoopz account. To share with others, first issue an expiring review link.';
})();
