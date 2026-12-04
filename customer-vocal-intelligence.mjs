import {spawn} from 'node:child_process';
// Analyze an isolated vocal stem, not the full mix. Activity is advisory, never proof of lead singing.
export async function analyzeVocalStem(file,{durationSeconds,thresholdDb=-38}={}){
 if(!Number.isFinite(durationSeconds)||durationSeconds<=0||durationSeconds>600||!Number.isFinite(thresholdDb)||thresholdDb>0||thresholdDb< -90)throw Error('Invalid vocal analysis settings');
 const pcm=await new Promise((resolve,reject)=>{
 const p=spawn('ffmpeg',['-v','error','-nostdin','-i',file,'-t',String(durationSeconds),'-vn','-ac','1','-ar','8000','-f','f32le','pipe:1']);let chunks=[],size=0;
 const timer=setTimeout(()=>{p.kill('SIGKILL');reject(Error('Vocal decode timeout'));},60000);
 p.stdout.on('data',b=>{size+=b.length;if(size>8000*4*(durationSeconds+1)){p.kill();reject(Error('Vocal size limit'));}else chunks.push(b)});p.stderr.resume();p.on('error',e=>{clearTimeout(timer);reject(e)});p.on('close',c=>{clearTimeout(timer);c===0?resolve(Buffer.concat(chunks)):reject(Error('Vocal decode failed'))});
 });
 if(Math.abs(pcm.length/32000-durationSeconds)>.15)throw Error('Vocal stem duration mismatch');
 const windows=[];for(let offset=0;offset+3200<=pcm.length;offset+=3200){let energy=0;for(let j=offset;j<offset+3200;j+=4){const v=pcm.readFloatLE(j);if(!Number.isFinite(v))throw Error('Invalid PCM');energy+=v*v;}const db=10*Math.log10(Math.max(energy/800,1e-12));windows.push({startSeconds:offset/32000,endSeconds:(offset+3200)/32000,active:db>=thresholdDb});}
 const intervals=[];for(const w of windows){if(!w.active)continue;const last=intervals.at(-1);if(last&&Math.abs(last.endSeconds-w.startSeconds)<1e-6)last.endSeconds=w.endSeconds;else intervals.push({startSeconds:w.startSeconds,endSeconds:w.endSeconds});}
 return {source:'isolated-vocal-stem',method:'rms-energy',intervals:intervals.filter(x=>x.endSeconds-x.startSeconds>=.29),performanceReviewed:false};
}

// Advisory vocal-activity only: energy cannot distinguish lead, backing, or lyrics.
export function vocalWindow(intervals,start,end){
 if(!Array.isArray(intervals))return {vocalActivity:null,vocalCoverage:null,vocalRanges:[]};
 const clip=intervals.filter(x=>Number.isFinite(x?.startSeconds)&&Number.isFinite(x?.endSeconds)&&x.startSeconds<end&&x.endSeconds>start)
  .map(x=>[Math.max(0,x.startSeconds-start),Math.min(end-start,x.endSeconds-start)]).filter(([a,b])=>b-a>=.18)
  .sort(([a],[b])=>a-b);
 const merged=[];
 for(const [a,b] of clip){const last=merged.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else merged.push([a,b]);}
 return {vocalActivity:merged.length>0,vocalCoverage:Number((merged.reduce((t,[a,b])=>t+b-a,0)/(end-start)).toFixed(3)),
  vocalRanges:merged.map(r=>r.map(x=>Number(x.toFixed(2))))};
}
