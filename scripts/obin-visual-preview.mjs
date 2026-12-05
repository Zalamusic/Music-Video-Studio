import {createDirectProductionPlanner} from '../customer-direct-production.mjs';
import {configuredProductionBudget} from '../customer-production-capabilities.mjs';
import {readPrivateMusicJson} from '../customer-advanced-music-direction.mjs';
import {createOcme} from '../intelligence/ocme.mjs';
import {renderContactSheet} from '../intelligence/visual-contact-sheet.mjs';
// Private operator shell only. No provider requests or dispatch path. Use a private file for output.
try{
 const [input,option,...extra]=process.argv.slice(2),root=process.env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT;
 if(!input||extra.length||(option&&option!=='--svg'))throw Error('Invalid visual preview invocation');
 const raw=await readPrivateMusicJson(root,input);
 if(!raw||Object.keys(raw).some(k=>!['order','controls','candidate','visual'].includes(k)))throw Error('Invalid visual operator manifest');
 const budget=configuredProductionBudget(process.env);
 const ocme=createOcme({root,mode:process.env.CUTLOOPZ_OCME_MODE,
  modelRevisions:{minimax:process.env.CUTLOOPZ_OCME_MINIMAX_REVISION,kling:process.env.CUTLOOPZ_OCME_KLING_REVISION,ltx:process.env.CUTLOOPZ_OCME_LTX_REVISION}});
 const planner=createDirectProductionPlanner({root,budget,ocme,fetchImpl:async()=>{throw Error('No external requests in visual staging');}});
 const out=await planner.previewVisualPreproduction(raw);
 if(option&&out.visual.board.length===0)throw Error('No board yet: review the required vocal windows');
 console.log(option?renderContactSheet(out.visual.board):JSON.stringify(out,null,2));
}catch(e){
 console.error(process.env.OBIN_MUSIC_OPERATOR_ERRORS==='enabled'?'OBIN visual preview refused: '+String(e.message).replace(/[\r\n]/g,' ').slice(0,240):'OBIN visual preview refused; check the private staging manifest and required approvals.');
 process.exitCode=1;
}
