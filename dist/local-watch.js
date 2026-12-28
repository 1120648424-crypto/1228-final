import {localFilmId,localFilmInfo} from './room-entry.mjs';
import {clockText} from './stand-collection.js';

const el=id=>document.getElementById(id);
const panel=el('copyPanel');
const button=el('pickCopy');
const bytesLabel=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':(n/1048576).toFixed(2)+' MB';

function inspect(file,signal){
  return new Promise((resolve,reject)=>{
    const test=document.createElement('video');
    const id=URL.createObjectURL(file);
    let done=false;
    const finish=(error,value)=>{
      if(done)return;
      done=true;clearTimeout(timer);
      test.onloadedmetadata=test.onerror=null;
      test.removeAttribute('src');test.load();URL.revokeObjectURL(id);
      signal.removeEventListener('abort',cancel);
      if(error)reject(new Error(error));
      else resolve(value);
    };
    const cancel=()=>finish('已取消');
    signal.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>finish('读取视频超时，请换一份文件重试。'),15000);
    test.onloadedmetadata=()=>{
      const marker=localFilmId(file.size,test.duration);
      if(!test.videoWidth||!test.videoHeight||!marker)finish('请使用时长明确的有效视频。');
      else finish(null,marker);
    };
    test.onerror=()=>finish('无法播放这份文件。请使用浏览器能解码的视频，例如 H.264 编码的 MP4。');
    test.preload='metadata';test.muted=true;test.playsInline=true;test.src=id;
  });
}

// Both copies stay inside their own tabs. The room holds only the length
// marker, not a path, download, reader, file object, filename or frame.
export function localWatch({controls,media,notify,player,modal}){
  let room,key,pending,probe,round=0,reported='',retry,request=0;
  // A host can see how many actual clients have decoded the first frame.
  // Do not report filenames or a per-person list, and never block playback.
  function prepared(){
    const line=el('copyReady'),status=room?.copyStatus;
    // The host's source POST can finish before the updated room stream.
    // Once the replay is on screen the server has already ended the copy
    // round. Also retire its pending retry instead of revoking a stale key.
    const film=key?media.film():null;
    const replay=film?.source?.kind==='stand'&&film.source.id==='arena';
    line.hidden=!key||!connected()||!status||status.round!==round||replay;
    if(line.hidden){
      reported='';clearTimeout(retry);request++;
      return;
    }
    const total=room.players.length,all=status.ready===total;
    const text=status.ready+'/'+total+' 就绪';
    if(line.textContent!==text)line.textContent=text;
    line.dataset.all=String(all);
    line.title=all?'全员就绪，可以开始放映':'好友选好视频、画面加载后会自动就绪';
    const node=film?.node;
    const ready=!!(film?.source?.localCopy&&film.source.id===key&&node?.readyState>=2&&!node.error);
    const marker=[room.selfId,round,ready].join('/');
    if(reported===marker)return;
    const initial=!reported;reported=marker;
    const seq=++request;
    clearTimeout(retry);
    if(initial&&!ready)return;
    const send=async()=>{
      if(request!==seq||!connected()||reported!==marker)return;
      const code=await controls.control('prepared',{round,ready});
      if(request===seq&&code===503)retry=setTimeout(send,2000);
    };
    void send();
  }
  const connected=()=>room?.status==='joined'&&room?.hostId&&window.ARENA_ENTRY?.mode!=='public';
  const host=()=>connected()&&room.hostId===room.selfId;
  function refresh(){
    const waiting=Boolean(document.querySelector('#screen [data-copy-waiting]'));
    el('chooseCopyBar').hidden=!(waiting&&key&&connected());
    el('startCopy').hidden=!host();
    el('startCopy').lastChild.textContent=key?'更换同步视频':'同片放映';
    prepared();
  }
  function hint(message){
    el('copyProblem').textContent=message||'';
    el('copyProblem').hidden=!message;
  }
  function reset(){
    room=null;key=pending=null;round=0;
    probe?.abort();probe=null;
    panel.close();refresh();
  }
  function open(){
    if(!connected()||!host()&&!key)return notify('等待房主连接。');
    if(host()&&(!el('stopLink').hidden||el('castNow').getAttribute('aria-pressed')==='true')){
      return notify('请先结束当前房间共享或投屏。');
    }
    hint();
    const info=localFilmInfo(key);
    el('copyDescription').textContent=host()?'选择视频后，好友在各自设备上选同一份文件。画面会先停在开头，等大家准备好再按播放。':'房主正在放映本地视频。请选择同一份文件，打开后会自动跟上房主。';
    el('copyFileInfo').hidden=host()||!info;
    if(info)el('copyFileInfo').textContent='时长 '+clockText(info.duration)+'   ·   文件大小 '+bytesLabel(info.bytes);
    button.disabled=false;
    modal('copyPanel');
  }
  function mount(id,file){
    media.copySource(id,file);player.bind();
    el('panel').hidden=true;
    panel.close();refresh();
  }
  function update(next){
    room=next;
    if(!connected()){refresh();return;}
    const id=next.source?.roomId;
    const valid=next.source?.platform==='stand'&&localFilmInfo(id);
    if(!valid){
      if(key&&!host())panel.close();
      key=null;round=0;refresh();
      return;
    }
    const selectedRound=next.copyStatus?.round||0;
    const changed=key!==id||(round>0&&round!==selectedRound);
    key=id;round=selectedRound;
    if(changed||pending?.id===id){
      const file=key===pending?.id?pending.file:null;
      pending=null;
      mount(key,file);
      if(file)notify('查看播放条的就绪人数，等好友选好后一起播放。');
    }else refresh();
  }
  async function select(file){
    if(!file||!connected())return;
    const session=room.selfId,expected=key,isHost=host();
    probe?.abort();
    const check=new AbortController();
    probe=check;button.disabled=true;hint('正在核对视频…');
    try{
      const id=await inspect(file,check.signal);
      if(check.signal.aborted||session!==room?.selfId||expected!==key)return;
      if(!isHost){
        if(id!==key)return hint('大小或时长与房主的视频不符，请重新选择同一份文件。');
        mount(id,file);
        notify('已连接房主的放映进度。');
        return;
      }
      pending={id,file};
      const status=await controls.control('source',{platform:'stand',roomId:id});
      if(status!==204){
        if(pending?.file===file)pending=null;
        return hint(status===409?'请先结束正在进行的链接共享或投屏。':'房间连接中断，请重新连接后再试。');
      }
      if(pending?.file===file&&session===room?.selfId){
        key=id;pending=null;mount(id,file);
        notify('已就绪。好友选好同一文件后，按播放一起看。');
      }
    }catch(error){if(!check.signal.aborted)hint(error.message);}
    finally{if(probe===check){button.disabled=false;probe=null;}}
  }
  panel.addEventListener('close',()=>{probe?.abort();probe=null;});
  el('startCopy').onclick=el('chooseCopy').onclick=open;
  button.onclick=()=>el('copyInput').click();
  el('copyInput').onchange=event=>{
    const file=event.target.files?.[0];event.target.value='';
    void select(file);
  };
  el('screen').addEventListener('loadeddata',prepared,true);
  el('screen').addEventListener('canplay',prepared,true);
  new MutationObserver(refresh).observe(el('screen'),{childList:true});
  return {reset,update};
}
