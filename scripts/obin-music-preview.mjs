import {createDirectProductionPlanner} from '../customer-direct-production.mjs';
import {configuredProductionBudget} from '../customer-production-capabilities.mjs';
import {readPrivateMusicJson} from '../customer-advanced-music-direction.mjs';
import {createOcme} from '../intelligence/ocme.mjs';
// Private operator shell only. Do not expose through the HTTP API or order worker.
try{
 const [input,option,...extra]=process.argv.slice(2),root=process.env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(!input||extra.length||(option&&!['--request-text-preview'].includes(option)))throw Error('Invalid preview invocation');
 const raw=await readPrivateMusicJson(root,input);
 if(!raw||Object.keys(raw).some(k=>!['order','controls','candidate'].includes(k)))throw Error('Invalid operator manifest');
 const budget=configuredProductionBudget(process.env);
 const ocme=createOcme({root,mode:process.env.CUTLOOPZ_OCME_MODE,
  modelRevisions:{minimax:process.env.CUTLOOPZ_OCME_MINIMAX_REVISION,kling:process.env.CUTLOOPZ_OCME_KLING_REVISION,ltx:process.env.CUTLOOPZ_OCME_LTX_REVISION}});
 const planner=createDirectProductionPlanner({root,budget,ocme});
 const runRemote=option==='--request-text-preview';
 const out=await planner.previewAdvancedMusic({...raw,runRemote,approvedTextDisclosure:runRemote});
 console.log(JSON.stringify(out,null,2));
}catch(e){
 // Return no underlying FFmpeg/vendor details, paths, credentials or payloads.
 const debug=process.env.OBIN_MUSIC_OPERATOR_ERRORS==='enabled';
 console.error(debug?'OBIN music preview refused: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,240):'OBIN music preview refused; check the private manifest, staging score, approval, and operator configuration.');
 process.exitCode=1;
}
