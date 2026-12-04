#!/usr/bin/env node
// Offline preparation only. Exports no audio, video, reference photos, paths,
// provider secrets or customer metadata. No network client and no job launcher.
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {validateDirection} from '../intelligence/obin-director.mjs';
import {guardDirectorCandidate} from '../intelligence/obin-candidate-gate.mjs';

const visionModes=['obin','vision','collaborative'];
const styles=['auto','story','hybrid','performance'];
const routes=['minimax','ltx','kling'];
const safeId=s=>typeof s==='string'&&/^[a-z0-9_-]{3,100}$/.test(s);
const privateText=/https?:|file:\/\/|(?:^|[\s"])\/(?:home|mnt|app|workspace|tmp)\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:sk-[\w-]{14,}|Authorization:\s*Bearer\b)/i;
const phrase=(s,n)=>typeof s==='string'&&s.trim().length&&s.length<=n&&!privateText.test(s);
const fields=['identity','wardrobe','environment','props','actionProgress','screenDirection','lighting'];
const cleanTarget=b=>({
 startSeconds:b.startSeconds,singing:b.singing,action:b.action,engine:b.engine,
 cinematography:Object.fromEntries(['size','angle','movement','lens'].map(k=>[k,b.cinematography[k]])),
 continuity:Object.fromEntries(fields.map(k=>[k,b.continuity[k]])),
 blocking:{...Object.fromEntries(['lookId','locationId','changeLook','carryAction','wardrobe','setting','atmosphere','start','end','body'].map(k=>[k,b.blocking[k]])),
  extras:b.blocking.extras.map(e=>Object.fromEntries(['id','activity','trigger','reaction'].map(k=>[k,e[k]])))},
 ...(b.edit?{edit:{entry:b.edit.entry,exit:b.edit.exit}}:{})
});
export function prepareTraining(records,{minimumTrain=50,minimumValidation=10}={}){
 if(!Array.isArray(records)||records.length>5000)throw Error('Expected up to 5000 JSONL review rows');
 const train=[],validation=[],groups=new Map(),seen=new Set();
 for(const [i,r] of records.entries()){
  try{
   if(r?.verifiedBy!=='owner-review'||r.trainingRights!==true||r.rightsCleared!==true)throw Error('requires independent review and explicit training rights');
   if(!safeId(r.id)||!safeId(r.songGroup)||!['train','validation'].includes(r.split)||seen.has(r.id))throw Error('invalid or duplicate group/record identifier');
   if(/baddie|heldout/.test(r.songGroup)||/baddie|heldout/.test(r.id))throw Error('reserved acceptance data may not enter export');
   if(groups.has(r.songGroup)&&groups.get(r.songGroup)!==r.split)throw Error('song-group leakage');
   const d=r.brief;
   if(!d||!phrase(d.genre,120)||!phrase(d.mood,120)||!phrase(d.goal,500)||!visionModes.includes(d.creativeDirectionMode)||!styles.includes(d.productionStyle)||
    !['vertical','landscape'].includes(d.format)||!Array.isArray(d.timeline)||d.timeline.length<2||d.timeline.length>72)throw Error('invalid curated creative brief');
   const baseline=d.timeline.map((cue,i)=>{
    if(cue?.startSeconds!==i*5||typeof cue.allowSinging!=='boolean'||!['low','medium','high'].includes(cue.energy))throw Error('invalid five-second audio cue');
    return {startSeconds:i*5,vocalActivity:cue.allowSinging,singing:cue.allowSinging};
   });
   const beats=validateDirection(r.approvedBeats,baseline,routes);
   guardDirectorCandidate(beats,d,baseline);
   if(d.productionStyle==='story'&&beats.some(b=>b.singing)||d.productionStyle==='hybrid'&&(beats.every(b=>b.singing)||beats.every(b=>!b.singing))||
     d.productionStyle==='performance'&&baseline.some(b=>b.singing)&&beats.every(b=>!b.singing))throw Error('production style ignored');
   const target={beats:beats.map(cleanTarget)};
   if(privateText.test(JSON.stringify(target)))throw Error('remove private URLs, paths, email addresses or tokens');
   const input={genre:d.genre,mood:d.mood,goal:d.goal,format:d.format,creativeDirectionMode:d.creativeDirectionMode,productionStyle:d.productionStyle,
    suppliedCues:d.timeline.map(c=>({startSeconds:c.startSeconds,allowSinging:c.allowSinging,energy:c.energy}))};
   if(/\bi['’]?m a baddie\b/i.test(input.goal))throw Error('reserved acceptance data may not enter export');
   const row={messages:[{role:'system',content:'You are OBIN, a music-video director. Plan purposeful connected five-second shots. Honor the supplied timing and visible vocal restrictions. Return a JSON object with a beats array and no extra text.'},
    {role:'user',content:JSON.stringify(input)},{role:'assistant',content:JSON.stringify(target)}]};
   seen.add(r.id);groups.set(r.songGroup,r.split);
   (r.split==='train'?train:validation).push(row);
  }catch(e){throw Error('Review row '+(i+1)+': '+e.message);}
 }
 if(train.length<minimumTrain||validation.length<minimumValidation)throw Error('Need at least '+minimumTrain+' reviewed training rows and '+minimumValidation+' validation rows from different song groups');
 return {train,validation};
}
async function main(){
 const [inFile,outDir,...rest]=process.argv.slice(2);
 if(!inFile||!outDir||rest.length||(await stat(inFile)).size>32*1024*1024)throw Error('Usage: node scripts/obin-prepare-training.mjs REVIEWS.jsonl NEW_PRIVATE_DIR');
 const records=(await readFile(inFile,'utf8')).split(/\r?\n/).filter(x=>x.trim()).map(s=>JSON.parse(s));
 const result=prepareTraining(records);
 const out=path.resolve(outDir);await mkdir(out,{mode:0o700});
 for(const [k,rows] of Object.entries(result))await writeFile(path.join(out,k+'.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({train:result.train.length,validation:result.validation.length,uploaded:false,trainingStarted:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
