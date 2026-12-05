import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {buildContextV21} from '../intelligence/ocme-v2/context-v21.mjs';
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {curriculum,modelProfile,productionMap,reconstructV2,referenceCatalog} from '../intelligence/ocme-v2/director.mjs';
import {createOcme} from '../intelligence/ocme.mjs';

// Operator's private shell only. No external services or generation calls.
const [command,file,manifest]=process.argv.slice(2);
const root=process.env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
if((!root&&!['preview','reference-catalog'].includes(command))||!['preview','reference-catalog','init','status','import-research','review-technique','tenant-summary','erase-tenant-events'].includes(command))
 throw Error('Use reference-catalog or preview without a private root; other commands need a private root. Use init, status, import-research <existing OBIN export> <private operator manifest>, review-technique <reviewed JSON>, tenant-summary, or erase-tenant-events with OCME_TENANT_ID set.');
const work=createOcme({root,mode:'shadow'});
let data;
if(command==='import-research'){
 if(!file||!manifest)throw Error('Research import requires an existing export and a private operator review manifest.');
 try{
  const script=fileURLToPath(new URL('../obin/ocme_research_contract.py',import.meta.url));
  const {stdout}=await promisify(execFile)('python3',['-B',script,'--operator-reviews',manifest,'--candidates-only','--',file],{timeout:12000,maxBuffer:8*1024**2});
  data=JSON.parse(stdout);
 }catch{throw Error('Research review could not be verified; nothing imported.');}
}
if(['preview','review-technique'].includes(command)){
 if(!file)throw Error('A private local JSON file is required');
 const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const state=await fd.stat();if(!state.isFile()||state.size>4*1024**2)throw Error('Invalid bounded JSON file');data=JSON.parse(await fd.readFile('utf8'));}
 finally{await fd.close();}
}
const output=command==='reference-catalog'?{readsLocalIndexOnly:true,contents:referenceCatalog()}
 :command==='preview'?{previewOnly:true,educationCards:curriculum.length,model:modelProfile(data.context?.engine)?.role??null, ...reconstructV2(data.basePrompt,{context:{...data.context,contextV21:buildContextV21(data.job,data.shotIndex??0)},mode:'apply'}),...(data.job?{production:productionMap(data.job)}:{})}
 :command==='import-research'?{researchCandidatesImported:work.importResearch(data)}
 :command==='review-technique'?work.reviewTechnique(data):command==='erase-tenant-events'?{recordsErased:work.clearTenant(process.env.OCME_TENANT_ID)}
 :command==='tenant-summary'?{reviewSummary:work.tenantSummary(process.env.OCME_TENANT_ID)}
 :work.stats();
console.log(JSON.stringify(output,null,2));
