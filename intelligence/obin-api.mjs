// Selected GPT-6.2 models use Responses; existing explicitly configured models retain their legacy contract.
export async function requestObinJson({env,fetchImpl,system,content,timeout=90000}){
 const model=env.CUTLOOPZ_OBIN_MODEL;
 const modern=/^gpt-6\.2-(sol|astra)(?:-|$)/.test(model);
 const input=typeof content==='string'?content:content.map(x=>x.type==='text'?{type:'input_text',text:x.text}:{type:'input_image',image_url:x.image_url.url,detail:'high'});
 const body=modern?{model,store:false,max_output_tokens:typeof content==='string'?36000:1800,reasoning:{effort:typeof content==='string'?'medium':'low'},instructions:system,input:[{role:'user',content:input}],text:{format:{type:'json_object'}}}:{model,response_format:{type:'json_object'},messages:[{role:'system',content:system},{role:'user',content}]};
 const res=await fetchImpl('https://api.openai.com/v1/'+(modern?'responses':'chat/completions'),{method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},signal:AbortSignal.timeout(timeout),body:JSON.stringify(body)});
 if(!res.ok)throw Error('Obin model unavailable');
 const data=await res.json();
 if(modern&&data.status!=='completed')throw Error('Incomplete Obin response');
 const value=modern?(data.output??[]).filter(m=>m.type==='message'&&m.role==='assistant').flatMap(m=>m.content??[]).filter(c=>c.type==='output_text').map(c=>c.text).join(''):data.choices?.[0]?.message?.content;
 if(typeof value!=='string'||!value||value.length>500000)throw Error('Invalid Obin response size');
 return JSON.parse(value);
}
