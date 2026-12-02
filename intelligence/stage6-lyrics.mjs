// Optional licensed provider gateway. Never send audio or customer identifiers.
export async function retrieveLyrics({title,artist}, {endpoint=process.env.CUTLOOPZ_LYRICS_ENDPOINT,token=process.env.CUTLOOPZ_LYRICS_TOKEN,fetcher=fetch}={}){
 if(!endpoint||!token||!title||!artist)return null;
 try{
 const url=new URL(endpoint);if(url.protocol!=='https:'||url.username||url.password)return null;
 const response=await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({title:title.slice(0,120),artist:artist.slice(0,120)})});
 if(!response.ok||!response.body)return null;
 const reader=response.body.getReader();let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>65536)return null;chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 const normalize=s=>typeof s==='string'?s.trim().toLowerCase().replace(/\s+/g,' '):'';
 if(data.authorizedForProduction!==true||normalize(data.title)!==normalize(title)||normalize(data.artist)!==normalize(artist)||typeof data.lyrics!=='string')return null;
 return data.lyrics.trim().slice(0,12000)||null;
 }catch{return null;}
}
