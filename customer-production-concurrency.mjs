// These are ceilings, not promises about capacity at the provider or on Render.
export function productionConcurrency(env=process.env){
 const bounded=(name,otherwise,max)=>{
  const raw=env[name];
  if(raw==null||raw==='')return otherwise;
  const n=Number(raw);
  if(!Number.isSafeInteger(n)||n<1||n>max)throw Error(name+' must be an integer from 1 to '+max);
  return n;
 };
 return {jobWorkers:bounded('CUTLOOPZ_PRODUCTION_JOB_WORKERS',2,4),sceneWindow:bounded('CUTLOOPZ_PRODUCTION_SCENE_WINDOW',2,3)};
}
