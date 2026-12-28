// Deliberately fixed to a dedicated loopback port. Never forward cloud credentials.
const base='http://127.0.0.1:18187/v1';
const expected='qwen4-35b-a3b-ud-q4_k_xl';

export async function localModel(){
  try{
    const res=await fetch(base+'/models',{redirect:'error',signal:AbortSignal.timeout(1800)});
    if(!res.ok){await res.body?.cancel();return null;}
    const body=await res.json();
    return body.data?.some(m=>m.id===expected)?expected:null;
  }catch{return null;}
}

export async function localComplete(messages,signal){
  const model=await localModel();
  if(!model)throw Error('Qwen4 offline');
  const response=await fetch(base+'/chat/completions',{
    method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,messages,stream:false,max_tokens:320,temperature:.62,
      chat_template_kwargs:{enable_thinking:false}})
  });
  if(!response.ok){
    await response.body?.cancel();
    throw Error('Qwen4 response unavailable');
  }
  const data=await response.json();
  const content=data.choices?.[0]?.message?.content;
  if(typeof content!=='string'||!content.trim()||data.model!==model||content.includes('<think>'))throw Error('Invalid Qwen4 response');
  return {text:content.trim().slice(0,720),model,tokens:Number(data.usage?.total_tokens)||0};
}
