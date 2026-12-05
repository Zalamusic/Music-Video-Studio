import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveProviders,estimateLiveInputTokens,LIVE_PROVIDER_MODELS} from './intelligence/oacaa/live-providers.mjs';
const schema={type:'object',properties:{note:{type:'string'},keep:{type:'boolean'}},required:['note','keep'],additionalProperties:false};
const input={review:{mode:'test',lock:'original approved brief'}};
const value={note:'Leave identity unchanged.',keep:true};
const models={openai:'gpt-4.1-mini-2025-04-14',anthropic:'claude-haiku-4-5-20251001',gemini:'gemini-3.5-flash-lite'};
const env={OPENAI_API_KEY:'fake-openai-test-key',ANTHROPIC_API_KEY:'fake-anthropic-test-key',GOOGLE_API_KEY:'fake-gemini-test-key'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=','base64');
const image={approved:true,bytes:png,mimeType:'image/png'};
const serialized=JSON.stringify(value);
const openai={model:models.openai,status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:serialized}]}],usage:{input_tokens:22,output_tokens:11,total_tokens:33}};
const anthropic={model:models.anthropic,type:'message',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:serialized}],usage:{input_tokens:12,cache_creation_input_tokens:7,cache_read_input_tokens:3,output_tokens:11}};
const gemini={modelVersion:models.gemini,candidates:[{finishReason:'STOP',content:{role:'model',parts:[{text:serialized}]}}],usageMetadata:{promptTokenCount:22,candidatesTokenCount:9,thoughtsTokenCount:2,totalTokenCount:33}};
const fixtures={openai,anthropic,gemini};
for(const provider of Object.keys(fixtures)){
 test(provider+' official endpoint/input/structured JSON/usage',async()=>{
  let calls=0;
  const adapters=createLiveProviders({env,fetchImpl:async(url,options)=>{
   calls++;
   const expected={openai:'https://api.openai.com/v1/responses',anthropic:'https://api.anthropic.com/v1/messages',gemini:'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'};
   assert.equal(url,expected[provider]);
   assert.equal(options.redirect,'error');
   assert.equal(options.method,'POST');
   assert.equal(options.signal.aborted,false);
   assert.ok(!options.body.includes('fake-'));
   const body=JSON.parse(options.body);
   assert.equal(body.tools,undefined);
   assert.match(JSON.stringify(body),/approved brief/);
   if(provider==='openai'){
    assert.equal(options.headers.authorization,'Bearer '+env.OPENAI_API_KEY);
    assert.equal(body.store,false);
    assert.equal(body.text.format.strict,true);
    assert.deepEqual(body.text.format.schema,schema);
    assert.match(body.input[0].content[1].image_url,/^data:image\/png;base64,/);
   }else if(provider==='anthropic'){
    assert.equal(options.headers['x-api-key'],env.ANTHROPIC_API_KEY);
    assert.equal(options.headers['anthropic-version'],'2026-10-21');
    assert.deepEqual(body.output_config.format.schema,schema);
    assert.equal(body.messages[0].content[0].source.data,png.toString('base64'));
   }else{
    assert.equal(options.headers['x-goog-api-key'],env.GOOGLE_API_KEY);
    assert.equal(body.generationConfig.responseMimeType,'application/json');
    assert.deepEqual(body.generationConfig.responseJsonSchema,schema);
    assert.equal(body.contents[0].parts[1].inlineData.data,png.toString('base64'));
   }
   return Response.json(fixtures[provider]);
  }});
  const result=await adapters[provider].run({model:models[provider],input,schema,images:[image],maxOutputTokens:100});
  assert.equal(calls,1);
  assert.deepEqual(result,{value,usage:{inputTokens:22,outputTokens:11,totalTokens:33},provider,model:models[provider],responseModel:models[provider]});
 });
}
test('unknown and deprecated model, image approval, image count, schema, and input bounds reject before network',async()=>{
 const {openai,gemini}=createLiveProviders({env,fetchImpl:async()=>assert.fail('unexpected network')});
 const base={model:models.openai,input,schema};
 for(const [patch,code] of [[{model:'gpt-4.1-mini?leak'},'unsupported-live-model'],[{images:[{...image,approved:false}]},'invalid-or-unapproved-live-image'],[{images:[image,image,image]},'invalid-live-input'],[{schema:{...schema,patternProperties:{}}},'unsupported-live-schema-keyword'],[{input:{value:'X'.repeat(33000)}},'live-input-too-large']])
  await assert.rejects(openai.run({...base,...patch}),e=>e.code===code&&e.requestSent===false);
 await assert.rejects(gemini.run({...base,model:'gemini-2.5-flash'}),/unsupported-live-model/);
 assert.ok(!LIVE_PROVIDER_MODELS.gemini.includes('gemini-2.5-flash'));
 const bad=Buffer.from(png);bad.writeUInt32BE(1000000,16);
 await assert.rejects(openai.run({...base,images:[{...image,bytes:bad}]}),/invalid-live-image-size/);
 assert.equal(estimateLiveInputTokens({...base,images:[image]})-estimateLiveInputTokens(base),4096);
});
test('invalid transport outcomes make one attempt and reveal no keys or echoed response',async()=>{
 for(const mock of [
  async()=>{throw Error('secret echoed by fetch');},
  async()=>new Response('secret echoed by provider',{status:503}),
  async()=>new Response('ignored redirect',{status:302,headers:{Location:'https://arbitrary.invalid'}}),
  async()=>Response.json({...openai,model:'not-the-requested-model'}),
  async()=>new Response('A'.repeat(200000),{headers:{'content-type':'application/json'}}),
  async()=>Response.json({...openai,usage:{...openai.usage,total_tokens:1}}),
  async()=>Response.json({...openai,usage:{...openai.usage,input_tokens:50000,total_tokens:50011}}),
  async()=>Response.json({...openai,output:[{type:'function_call',name:'dispatch',arguments:'{}'}]}),
  async()=>Response.json({...openai,output:[{...openai.output[0],content:[{...openai.output[0].content[0],text:JSON.stringify({...value,tool:'dispatch'})}]}]}),
 ]){
  let calls=0;
  const {openai:adapter}=createLiveProviders({env,fetchImpl:async()=>{calls++;return mock();}});
  await assert.rejects(adapter.run({model:models.openai,input,schema}),e=>e.requestSent===true&&!e.message.includes('secret')&&!e.message.includes('fake-'));
  assert.equal(calls,1);
 }
});
test('missing key and abort are blocked without provider request',async()=>{
 const fetchImpl=async()=>assert.fail('unexpected network');
 const {openai}=createLiveProviders({env:{},fetchImpl});
 assert.equal(openai.available(),false);
 await assert.rejects(openai.run({model:models.openai,input,schema}),e=>e.requestSent===false&&e.code==='provider-credentials-unavailable');
 const {gemini}=createLiveProviders({env,fetchImpl});
 const controller=new AbortController();controller.abort();
 await assert.rejects(gemini.run({model:models.gemini,input,schema,signal:controller.signal}),e=>e.requestSent===false&&e.code==='live-request-aborted');
});

test('new OpenAI mini requests no reasoning and discards opaque reasoning before final JSON',async()=>{
 const {openai:adapter}=createLiveProviders({env,fetchImpl:async(_url,options)=>{
  assert.deepEqual(JSON.parse(options.body).reasoning,{effort:'none'});
  return Response.json({...openai,model:'gpt-5.4-mini-2026-03-17',output:[{type:'reasoning',summary:[{text:'private opaque'}]},...openai.output]});
 }});
 const answer=await adapter.run({model:'gpt-5.4-mini',input,schema});
 assert.equal(answer.responseModel,'gpt-5.4-mini-2026-03-17');
 assert.ok(!JSON.stringify(answer).includes('private opaque'));
});
test('current Haiku 5.5 uses authorized stable Messages version with exact model ID',async()=>{
 const {anthropic:adapter}=createLiveProviders({env,fetchImpl:async(_url,options)=>{
  assert.equal(options.headers['anthropic-version'],'2026-10-21');
  assert.equal(JSON.parse(options.body).model,'claude-haiku-5-5');
  return Response.json({...anthropic,model:'claude-haiku-5-5'});
 }});
 const answer=await adapter.run({model:'claude-haiku-5-5',input,schema});
 assert.equal(answer.responseModel,'claude-haiku-5-5');
});
test('metadata probe for each vendor sends one credential-header GET, never inference or input',async()=>{
 let calls=0;
 const evidence=[
  ['openai','gpt-5.4-mini','https://api.openai.com/v1/models/gpt-5.4-mini','authorization','Bearer '+env.OPENAI_API_KEY,{object:'model',id:'gpt-5.4-mini-2026-03-17',owned_by:'ignored'}],
  ['anthropic','claude-haiku-5-5','https://api.anthropic.com/v1/models/claude-haiku-5-5','x-api-key',env.ANTHROPIC_API_KEY,{type:'model',id:'claude-haiku-5-5',display_name:'ignored'}],
  ['gemini','gemini-3.5-flash-lite','https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite','x-goog-api-key',env.GOOGLE_API_KEY,{name:'models/gemini-3.5-flash-lite',supportedGenerationMethods:['generateContent'],description:'ignored'}],
 ];
 for(const [provider,model,expected,header,key,ret] of evidence){
  const adapters=createLiveProviders({env,fetchImpl:async(url,options)=>{
   calls++;assert.equal(url,expected);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
   assert.equal(options.body,undefined);assert.equal(options.headers[header],key);
   return Response.json(ret);
  }});
  assert.deepEqual(await adapters[provider].probe({model,input:'never sent'}),{provider,model,status:'model-metadata-verified',inference:false});
 }
 assert.equal(calls,3);
 const {openai:adapter}=createLiveProviders({env,fetchImpl:async()=>Response.json({object:'model',id:'non-permitted'})});
 await assert.rejects(adapter.probe({model:'gpt-5.4-mini'}),e=>e.code==='live-probe-model-mismatch');
});

