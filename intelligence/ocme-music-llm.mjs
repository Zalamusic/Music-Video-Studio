// Separate, opt-in text-only planning transport. Never writes keys to artifacts,
// follows redirects, selects a vendor from a customer request, or retries POST.
const vendors=Object.freeze({
 openai:{url:'https://api.openai.com/v1/responses',key:'OPENAI_API_KEY'},
 anthropic:{url:'https://api.anthropic.com/v1/messages',key:'ANTHROPIC_API_KEY'}
});
const name='obin_cinematic_music_plan';
// Provider schema subsets differ. Local validator enforces length/list limits;
// retain required keys, exact types and enums in both wire contracts.
const wireShape=x=>Array.isArray(x)?x.map(wireShape):x&&typeof x==='object'?Object.fromEntries(
 Object.entries(x).filter(([k])=>!['maxItems','maxLength'].includes(k)).map(([k,v])=>[k,wireShape(v)])):x;
const integer=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
const modelId=/^[A-Za-z0-9][A-Za-z0-9._:-]{1,120}$/;
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1000;
export function estimateMusicDirectorCost({inputTokens,outputTokens,inputUSDPerMillion,outputUSDPerMillion}={}){
 if(!integer(inputTokens,0,1e7)||!integer(outputTokens,1,1e6)||!number(inputUSDPerMillion)||!number(outputUSDPerMillion))throw Error('Invalid planning cost inputs');
 return Math.ceil((inputTokens*inputUSDPerMillion+outputTokens*outputUSDPerMillion))/1e6;
}
async function boundedJson(response){
 if(!response.ok||!response.body)throw Error('Director provider did not return a successful response; do not retry automatically');
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;if(total>2*1024**2){await reader.cancel();throw Error('Director provider response exceeds maximum size');}
   chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }catch{throw Error('Invalid or incomplete director provider response');}
 finally{reader.releaseLock();}
}
export async function requestMusicDirector({env=process.env,fetchImpl=fetch,schema,system,data,approvedTextDisclosure=false}={}){
 if(env.OBIN_MUSIC_DIRECTOR_REMOTE!=='enabled'||approvedTextDisclosure!==true)throw Error('Remote director requires server opt-in and explicit one-time approval of text disclosure');
 const provider=env.OBIN_MUSIC_DIRECTOR_PROVIDER,model=env.OBIN_MUSIC_DIRECTOR_MODEL;
 if(!Object.hasOwn(vendors,provider??'')||!modelId.test(model??''))throw Error('Configure a supported OBIN director provider and model');
 const choice=vendors[provider],secret=env[choice.key];
 if(typeof secret!=='string'||!secret.trim()||/[\r\n]/.test(secret))throw Error('Missing director credential in server secrets');
 const inputRate=Number(env.OBIN_MUSIC_DIRECTOR_INPUT_USD_PM),outputRate=Number(env.OBIN_MUSIC_DIRECTOR_OUTPUT_USD_PM);
 const cap=Number(env.OBIN_MUSIC_DIRECTOR_CEILING_USD),limit=Number(env.OBIN_MUSIC_DIRECTOR_OUTPUT_TOKENS??12000);
 if(!number(inputRate)||inputRate<=0||!number(outputRate)||outputRate<=0||!Number.isFinite(cap)||cap<=0||cap>2||!integer(limit,1024,32000))
  throw Error('Explicit planning model rates, output budget and a maximum planning estimate are required');
 if(typeof system!=='string'||!schema||typeof data!=='object'||data===null)throw Error('Invalid planning request');
 const input=JSON.stringify(data);
 const wireSchema=wireShape(schema);
 // Deliberate over-estimate for text transport: UTF-8 byte count plus overhead.
 // It is an admission check, not a provider-enforced spending cap.
 const estimatedInput=Buffer.byteLength(input)+Buffer.byteLength(system)+Buffer.byteLength(JSON.stringify(schema))+1024;
 if(estimatedInput>125000)throw Error('Planning request exceeds the private text envelope');
 const projectedUsd=estimateMusicDirectorCost({inputTokens:estimatedInput,outputTokens:limit,inputUSDPerMillion:inputRate,outputUSDPerMillion:outputRate});
 if(projectedUsd>cap)throw Error('Director planning estimate exceeds configured ceiling');
 const headers={'content-type':'application/json'};
 const body=provider==='openai'
  ? (headers.authorization='Bearer '+secret,{model,store:false,include:[],instructions:system,input,max_output_tokens:limit,text:{format:{type:'json_schema',name,strict:true,schema:wireSchema}}})
  : (headers['x-api-key']=secret,headers['anthropic-version']='2023-06-01',{model,system,max_tokens:limit,messages:[{role:'user',content:input}],output_config:{format:{type:'json_schema',schema:wireSchema}}});
 let response;
 try{response=await fetchImpl(choice.url,{method:'POST',redirect:'error',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});}
 catch{throw Error('Director request status is uncertain; do not retry automatically');}
 const result=await boundedJson(response);
 const value=provider==='openai'
  ? (result.status==='completed'&&Array.isArray(result.output)?result.output.filter(x=>x.type==='message'&&x.role==='assistant').flatMap(x=>x.content??[]).filter(x=>x.type==='output_text').map(x=>x.text).join(''):null)
  : (result.stop_reason==='end_turn'&&Array.isArray(result.content)?result.content.filter(x=>x.type==='text').map(x=>x.text).join(''):null);
 if(typeof value!=='string'||!value||value.length>500000)throw Error('Director response refused, truncated, or missing structured output');
 let candidate;
 try{candidate=JSON.parse(value);}catch{throw Error('Director response is not valid JSON');}
 const u=result.usage??{},usedInput=provider==='openai'?u.input_tokens:u.input_tokens+(u.cache_read_input_tokens??0)+(u.cache_creation_input_tokens??0);
 const usedOutput=provider==='openai'?u.output_tokens:u.output_tokens;
 return {candidate,receipt:{provider,model,projectedUsd,
  inputTokens:integer(usedInput,0,1e7)?usedInput:null,outputTokens:integer(usedOutput,0,1e6)?usedOutput:null,
  invoiceVerified:false}};
}
