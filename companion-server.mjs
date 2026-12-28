import {localModel} from './companion-local.mjs';
import {vault, configure, cloudReply, publicSettings} from './deepseek.mjs';

// The test switch lives for this process only and never changes saved cloud keys.
let localEnabled=process.env.ARENA_LOCAL_QWEN==='1';
async function settings(){
  const [saved,model]=await Promise.all([vault.read(),localModel()]);
  const local=!!model&&localEnabled&&!saved?.cloud;
  return {...publicSettings(saved),available:!!saved?.cloud||local,local,localModel:model};
}

// Only generated text goes back to the requesting tab. No room events or shared history.
export async function handleCompanion(req, res) {
  function respond(status, value = {}) {
    if (!res.destroyed) res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value));
  }
  if (!['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host) ||
      (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) return respond(403);
  if(req.method==='GET'){
    try{return respond(200,await settings());}catch{return respond(503);}
  }

  if (req.method !== 'POST') return respond(405);
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(415);
  let payload,requested;
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 8192) return respond(413);
      chunks.push(chunk);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString());
    if(body.action==='local'||body.action==='stop-local'){
      const info=await settings();
      if(body.action==='local'&&(info.cloud||!info.localModel))return respond(409);
      localEnabled=body.action==='local';
      return respond(200,{...info,local:localEnabled,available:info.cloud||localEnabled});
    }
    if(body.action)return configure(res,body,(status,value)=>{
      if(status===200)localEnabled=false;
      respond(status,value);
    });
    requested=body.provider??'deepseek';
    const {context,messages,schedule=[],useCloud}=body;
    if(!Array.isArray(schedule)||schedule.length>6)return respond(400);
    if (typeof context !== 'string' || !Array.isArray(messages) || !messages.length ||
        messages.length > 7 || messages.length % 2 === 0) return respond(400);
    const clean = s => s.replace(/[<>]/g,'').slice(0,320);
    payload = {intent:['pick','penalty','penaltyAdvice'].includes(body.intent)?body.intent:'chat',context:clean(context),schedule:schedule.map(clean),useCloud:useCloud===true,messages:messages.map(({content}, i) => ({
      role:i%2 ? 'assistant':'user', content:clean(content)
    }))};
  } catch { return respond(400); }
  let fallback;
  if(requested==='local'){
    if(!localEnabled||payload.useCloud)return respond(409,{fallback:'本机模式已停用，请重新选择模型'});
    const result=await cloudReply(null,payload,res,'local');
    return respond(result.provider==='local'?200:503,result);
  }
  const stored=payload.useCloud?await vault.read().catch(()=>null):null;
  if(res.destroyed)return;
  if(stored?.cloud&&requested===(stored.provider||'deepseek')){
    const result=await cloudReply(stored.key,payload,res,requested);
    if(res.destroyed)return;
    if(result.provider===requested)return respond(200,result);
    fallback=result.fallback;
  }else if(payload.useCloud)fallback='请重新连接';
  if(payload.intent==='pick')return respond(200,{provider:'schedule',fallback});
  return respond(503,{fallback:fallback||'请先在模型设置中启用 API'});
}
