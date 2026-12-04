// Check the delivered mix against the original soundtrack at several
// points. This measures alignment/identity of the mix, not the singer's mouth.
const SAMPLE_RATE=8000;
const WINDOW=.4;
function cosine(a,b){
 let xy=0,xx=0,yy=0;
 for(let i=0;i<a.length;i+=2){const x=a.readInt16LE(i),y=b.readInt16LE(i);xy+=x*y;xx+=x*x;yy+=y*y;}
 if(xx/a.length<8){if(yy/a.length>128)throw Error('Unexpected audio in quiet soundtrack window');return {energy:'quiet',similarity:null};}
 return {energy:'audible',similarity:yy===0?0:xy/(Math.sqrt(xx)*Math.sqrt(yy))};
}
export async function compareSoundtrack({original,final,seconds,extract}){
 const times=[.18,.44,.72,.91].map(f=>Math.max(0,Math.min(seconds-WINDOW-.02,seconds*f)));
 let compared=0,quiet=0;
 const samples=[];
 for(const t of new Set(times)){
  const [source,render]=await Promise.all([extract(original,t,WINDOW,SAMPLE_RATE),extract(final,t,WINDOW,SAMPLE_RATE)]);
  if(!Buffer.isBuffer(source)||!Buffer.isBuffer(render)||source.length!==render.length||source.length<WINDOW*SAMPLE_RATE*2-10||source.length%2!==0)throw Error('Unable to compare original soundtrack');
  const result=cosine(source,render);
  if(result.energy==='quiet'){quiet++;continue;}
  const similarity=Number(result.similarity.toFixed(4));
  samples.push({timeSeconds:Number(t.toFixed(3)),similarity});compared++;
  if(similarity<.67)throw Error('Final soundtrack differs from original or is misaligned');
 }
 return {status:compared?'matched-at-sampled-times':'inconclusive-quiet-samples',compared,quiet,samples,lossless:false};
}

// Technical indicators only. A deliberate fade, freeze frame, or low-key
// scene can be valid; none are enough on their own to reject a creative edit.
export function readPictureSignals(stderr){
 const dark=[],freeze=[];
 for(const line of String(stderr).split('\n')){
  if(/(?:Parsed_)?blackdetect[_ @]/i.test(line)){
   const m=line.match(/black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)/);
   if(m&&dark.length<32)dark.push({start:Number(m[1]),end:Number(m[2]),duration:Number(m[3])});
  }else if(/(?:Parsed_)?freezedetect[_ @]/i.test(line)){
   const m=line.match(/lavfi\.freezedetect\.([a-z_]+): ([\d.]+)/);
   if(m?.[1]==='freeze_start'&&freeze.length<32)freeze.push({start:Number(m[2]),end:null});
   if(m?.[1]==='freeze_end'&&freeze.length&&freeze.at(-1).end===null)freeze.at(-1).end=Number(m[2]);
  }
 }
 return {scope:'near-black-or-nearly-static-frames-only',dark,freeze};
}
