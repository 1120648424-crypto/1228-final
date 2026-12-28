import {providers,knownProvider} from './model-providers.mjs';
const el=id=>document.getElementById(id);
const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);

export function initProvider(onSwitch){
 const form=el('acConnect'),input=el('acKey'),note=el('acConfigNote');
 const disconnect=el('acDisconnect'),status=el('acStatus'),remove=el('acDelete');
 const select=el('acProvider'),link=el('acConsole');
 let loading,localOn=false,localReady=false;
 const localButton=el('acLocal');
 let active=null,saved=[],revision=0;
 for(const [id,{name,model}] of Object.entries(providers))select.add(new Option(name+' · '+model,id));
 function update(message=''){
  const id=select.value,model=providers[id],connected=active===id;
  localButton.hidden=!!active||!localReady;
  localButton.textContent=localOn?'停用本机 Qwen4':'启用本机 Qwen4';
  status.textContent=localOn?'Qwen4 · 本机 API':active?providers[active].name+' · 云端':'未连接 API';
  note.textContent=message||(localOn?'本机 Qwen4 已启用，仅本次服务运行期间有效。':active?'当前使用 '+providers[active].name+'，切换服务后会清空对话上下文。':'选择服务，验证密钥后即可开启 AI 陪聊。');
  for(const option of select.options){
   const item=providers[option.value];
   option.textContent=item.name+' · '+item.model+(active===option.value?' ✓':saved.includes(option.value)?' · 已保存':'');
  }
  disconnect.hidden=remove.hidden=!saved.includes(id);
  disconnect.textContent=connected?'停用 API，保留密钥':'启用已保存的 '+model.name+' 密钥';
  remove.textContent='删除 '+model.name+' 密钥';
  form.querySelector('button').textContent=saved.includes(id)?'验证并更换密钥':'验证并启用 '+model.name;
  input.placeholder=id==='gemini'?'Gemini API Key':id==='qwen'?'北京地域 · sk-…':'sk-…';
  link.href=model.console;link.textContent='获取 '+model.name+' 密钥 ↗';
 }
 function clearSecret(){input.value='';}
 function sync(info,id,keepSelection=false){
  const selected=knownProvider(info.provider)?info.provider:id;
  saved=Array.isArray(info.savedProviders)?info.savedProviders.filter(knownProvider):info.saved?[selected]:[];
  active=info.cloud?selected:null;
  localOn=info.enabled!==false&&!!info.local&&!active;
  if('localModel' in info)localReady=!!info.localModel;

  if(!keepSelection)select.value=selected;
  update();
 }
 async function refresh(){
  const current=++revision,initialSelection=select.value;
  active=null;localOn=false;saved=[];clearSecret();update();
  if(!local){
   form.hidden=link.hidden=true;
   update('请在运行看台服务的设备上通过 localhost 打开模型设置。');return;
  }
  try{
   const res=await fetch('/arena-companion');
   if(!res.ok){if(current===revision)update('无法读取系统加密存储，请检查当前用户权限。');return;}
   const info=await res.json();
   if(info.enabled===false){if(current===revision)status.textContent='本机记分 · 仅自己可见';return;}
   // A key typed while Keychain is loading belongs to the service the user saw.
   if(current===revision)sync(info,'deepseek',select.value!==initialSelection||!!input.value);
  }catch{if(current===revision)update('请使用看台本地服务打开此页面。');}
 }
 async function configure(action){
  const key=input.value.trim(),provider=select.value;
  clearSecret();
  const current=++revision;
  localButton.disabled=input.disabled=select.disabled=form.querySelector('button').disabled=disconnect.disabled=remove.disabled=true;
  note.textContent=action==='connect'?'正在验证…':'正在更新设置…';
  try{
   const res=await fetch('/arena-companion',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(action==='connect'?{action,key,provider}:{action,provider})});
   if(current!==revision)return;
   if(!res.ok){
    const errors={400:'密钥格式不正确',401:'密钥无效',402:'账户余额不足',403:'当前连接受限',409:'服务状态已改变，请重新打开设置',422:'服务拒绝了请求，请检查密钥和模型权限',429:'请求过多，请稍后再试',503:'无法访问系统加密存储'};
    note.textContent=(errors[res.status]||'无法连接 '+providers[provider].name)+'。原设置保持不变。';return;
   }
   const info=await res.json();
   if(info.enabled===false){if(current===revision)status.textContent='本机记分 · 仅自己可见';return;}
   if(current!==revision)return;
   const previous=active;
   sync(info,provider);
   if(previous!==active||action==='connect'||action.endsWith('local'))onSwitch();
   if(action.endsWith('local')){update(localOn?'Qwen4 已启用，推理请求只发往本机。':'本机 Qwen4 已停用。');return;}
   update(action==='delete'?'已删除 '+providers[provider].name+' 密钥。':active?'已启用 '+providers[active].name+'，密钥保存在系统加密存储。':'已停用 API，密钥仍保留。');
  }catch{if(current===revision)note.textContent='无法连接本机服务。';}
  finally{localButton.disabled=input.disabled=select.disabled=form.querySelector('button').disabled=disconnect.disabled=remove.disabled=false;}
 }
 localButton.onclick=()=>void configure(localOn?'stop-local':'local');
 select.onchange=()=>{clearSecret();update();};
 form.onsubmit=event=>{event.preventDefault();void configure('connect');};
 disconnect.onclick=()=>void configure(active===select.value?'disconnect':'resume');
 remove.onclick=()=>{
  if(confirm('从系统加密存储删除 '+providers[select.value].name+' 密钥？'))void configure('delete');
 };
 return {
  refresh:()=>loading=refresh(),ready:()=>loading,clearSecret,settings:()=>({useCloud:!!active,provider:localOn?'local':active}),enabled:()=>localOn||!!active,
  showResult(result){
   if(result.fallback){
    status.textContent=(result.provider==='schedule'?'首页推荐':'API')+' · '+result.fallback;
    note.textContent=result.fallback+'，请检查 API 设置。';
   }else update();
  }
 };
}
