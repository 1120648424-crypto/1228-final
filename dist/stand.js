import {initCaptions} from './stand-captions.js';
import {houseLights} from './house-lights.js';
import {localWatch} from './local-watch.js';
import {filmTransport} from './stand-film.js';
import {mountReel} from './reel.js';
import {mountOpening} from './opening.js';
import {joinMatrix} from './join-qr.mjs';
import {inviteURL,localHost,readSharing} from './stand-invite.mjs';
import {VENUE_THEMES} from './venue-themes.mjs';

const el=id=>document.getElementById(id);
const all=q=>document.querySelectorAll(q);
const replay={platform:'stand',roomId:'arena'};
const read=(key,fallback)=>{try{return localStorage.getItem('stand.'+key)??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem('stand.'+key,value);}catch{}};
const solo=document.documentElement.dataset.edition==='local';
const failures={
  missing:['没找到这间好友房','请核对邀请码，确认房主和你打开的是同一个看台服务。'],
  offline:['暂时连不上好友房','请确认本机服务仍然开启，并检查两台设备的网络。'],
  conflict:['房号已被使用','回到大厅创建好友房，会获得新的邀请码。'],
  ended:['这场同看已结束','房主已离开。可以回到大厅继续看，或者重新开房。'],
  full:['这间厅人数已满','等一位观众退出房间后再试，或返回大厅换个厅。']
};
let hideTimer;
function notify(text){
  const host=el('standMessage');
  host.textContent=text;host.hidden=false;
  clearTimeout(hideTimer);hideTimer=setTimeout(()=>host.hidden=true,3400);
}
function closeMenus(){
  all(':popover-open').forEach(pop=>pop.hidePopover());
}
function closeDialogs(except){
  all('dialog.stand-dialog[open],#fixturePreview[open]').forEach(d=>{if(except!==d)d.close();});
  closeMenus();
}
function modal(id){
  const dialog=el(id);
  closeDialogs(dialog);
  if(!dialog.open)dialog.showModal();
}
function invitation(text){
  const value=text.trim();
  if(/^[a-zA-Z0-9]{4,16}$/.test(value))return value.toUpperCase();
  try{
    const url=new URL(value);
    if(url.origin!==location.origin||url.pathname!==location.pathname)return null;
    const p=new URLSearchParams(url.hash.slice(1));
    const code=p.get('join')||(p.get('mode')==='guest'&&p.get('room'));
    if(code&&/^[a-zA-Z0-9]{4,16}$/.test(code))return code.toUpperCase();
  }catch{}
  return null;
}
function qr(url){
  const slot=el('inviteQr');
  slot.replaceChildren();
  try{
    const matrix=joinMatrix(url),canvas=document.createElement('canvas');
    canvas.width=canvas.height=(matrix.length+8)*8;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#070f20';
    matrix.forEach((row,y)=>row.forEach((value,x)=>{if(value)ctx.fillRect(32+x*8,32+y*8,8,8);}));
    canvas.setAttribute('aria-label','扫码打开好友房');
    slot.append(canvas);
  }catch{/* The text link works for longer host names. */}
}
export function initStand({arena,media,controls,enter,createCode,watch,visit}){
  let theme=read('theme','esports'),capacity=Number(read('capacity',16));
  if(!Object.hasOwn(VENUE_THEMES,theme))theme='esports';
  if(![6,16].includes(capacity))capacity=16;
  let fans=read('fans','yes')!=='no';
  let room,admitted,seatPending=false,showOnce=false,showedProblem=false;
  let sourceFile,pickPending;
  const selection=()=>({theme,capacity});
  // Service features are opt-in. A static viewer needs no account or API key.
  if(!solo)fetch('./arena-mode',{cache:'no-store',signal:AbortSignal.timeout(5000)}).then(r=>{
    if(!r.ok||r.headers.get('X-Venue-Rooms')!=='1')return;
    const mode=document.documentElement.dataset;
    if(r.headers.get('X-Stand-Reel')==='1')mode.reelFeed='on';
    if(r.headers.get('X-Stand-Local')==='0')mode.schedule='on';
    if(r.headers.get('X-Stand-Models')==='1')mode.models='on';
  }).catch(()=>{});
  const hub=el('home');
  const view=()=>({
    theme:room?.theme||theme,capacity:room?.capacity||capacity,
    name:room?.players.find(player=>player.id===room.selfId)?.name,
    seat:arena?.state().seatedSeat,admitted
  });
  initCaptions();
  const lights=houseLights({arena,notify});
  const player=filmTransport({media,controls,view,notify});
  const reel=mountReel({media,player,notify,join,modal,read,save});
  const opening=mountOpening({arena,reel,media,onToggle:refreshRoster});
  let halls=[],rosterTimer,rosterRequest;
  const publicHall=(t=theme,c=capacity)=>halls.find(h=>h.theme===t&&h.capacity===c);
  function audience(){
    const live=publicHall(),line=el('heroAudience');
    line.hidden=!live;
    line.textContent=live?live.online+' 人在看':'';
    el('heroKicker').hidden=!!live;
    for(const b of all('button[data-hall]')){
      const h=publicHall(b.dataset.hall);
      if(h){
        b.dataset.online=h.online;
        b.title=capacity+' 座各公共频道共有 '+h.online+' 人在线';
      }else{
        delete b.dataset.online;
        b.removeAttribute('title');
      }
    }
  }
  function pauseRoster(){
    clearTimeout(rosterTimer);
    rosterRequest?.abort();rosterRequest=null;
  }
  async function refreshRoster(){
    pauseRoster();
    if(solo||document.hidden||hub.hidden||hub.hasAttribute('data-entry'))return;
    const controller=rosterRequest=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),4000);
    let rows=[];
    try{
      const response=await fetch('./arena-room/foyer?view=public',{cache:'no-store',signal:controller.signal});
      if(!response.ok)return;
      const data=await response.json();
      if(Array.isArray(data.halls))rows=data.halls.filter(h=>h&&Number.isInteger(h.online)&&h.online>0&&Number.isSafeInteger(h.online)&&Array.isArray(h.occupied));
    }catch{}finally{
      clearTimeout(timeout);
      if(rosterRequest===controller){
        rosterRequest=null;
        halls=rows;audience();
        if(!hub.hidden&&!document.hidden)rosterTimer=setTimeout(refreshRoster,6500);
      }
    }
  }
  document.addEventListener('visibilitychange',refreshRoster);
  window.addEventListener('pagehide',pauseRoster);
  window.addEventListener('pageshow',e=>{if(e.persisted)refreshRoster();});
  const copies=localWatch({controls,media,notify,player,modal});
  function updateFans(){
    arena?.enableFans(fans);
    all('[data-fans]').forEach(b=>{
      b.setAttribute('aria-checked',String(fans));
      b.title='虚拟观众仅烘托气氛，实际选座时会自动让位';
    });
  }
  function choose(t,c,persist=true){
    theme=t;capacity=c;
    if(persist){save('theme',theme);save('capacity',String(c));}
    all('button[data-hall]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.hall===theme)));
    all('[data-capacity]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.capacity)===capacity)));
    if(!hub.hidden)arena?.setVenue(theme,capacity);
    hub.dataset.hall=theme;
    reel.theme(theme);
    audience();
    const last=read('seat.'+capacity,'');
    el('sitStart').title=!arena?'试看内置回放':/^[B-E]0[3-6]$/.test(last)?'试看内置回放，优先回到 '+last:'入座试看内置回放';
  }
  function lobby(){
    room=undefined;admitted=0;
    halls=[];void refreshRoster();
    player.room(null);
    // Rendering the initial selection must never overwrite preferences
    // with defaults after a temporarily unavailable store or a file reload.
    choose(theme,capacity,false);
    arena?.setLobby(true);
    updateFans();
    media.policy('local');
    media.openLobby();
    player.bind();
    reel.start();opening.sync();
    if(!arena)el('sitStart').lastChild.textContent='试看回放';
    if(solo)el('friendsStart').hidden=true;
    el('standInvite').hidden=true;
    document.body.classList.remove('private-room','stand-guest');
    el('roomFile').hidden=false;el('roomReplay').hidden=false;
  }
  function showLive(mode){
    closeDialogs();
    document.querySelector('.home-tab[data-tab="'+mode+'"]').click();
    el(mode==='guest'?'inviteCode':mode+'RoomId').focus();
  }
  // Refresh the launcher's confirmed address while the invitation is open.
  let shareTimer, shareRequest, inviteHref='';
  function stopCheckingShare(){
    clearTimeout(shareTimer);
    shareRequest?.abort();shareRequest=null;
  }
  function displayInvite(code,mode='',share=''){
    const loopback=localHost(location.hostname);
    const url=inviteURL({room:code},null,share);
    if(!url)return;
    const active=!!share,local=loopback&&!active;
    const hint=active?'连上同一私人网络，扫码或打开链接就能入座。停止分享后，二维码和同网链接失效。':
      !loopback?'扫码或打开邀请链接即可加入。请只发给受邀的朋友。':
      mode==='mac'?'本机可在另一个窗口打开此链接。在 Mac 启动器中开启「同网分享」，这里会显示邀请二维码。':
      mode==='terminal'?'此链接仅本机可用。在启动窗口输入 share，选择私人网络并输入 yes 确认，这里会显示邀请二维码。':
      '本机可在另一个窗口打开此链接。跨设备请用看台.app 或联机版启动脚本开房并开启同网分享。';
    if(el('shareHint').textContent!==hint)el('shareHint').textContent=hint;
    if(inviteHref===url)return;
    el('copyInvite').textContent=local?'复制本机邀请链接':active?'复制同网邀请链接':'复制邀请链接';
    inviteHref=url;
    el('inviteLink').value=inviteHref;
    el('friendNotice').textContent='';
    el('inviteQr').replaceChildren();
    if(!local){
      qr(inviteHref);
      if(!el('inviteQr').childElementCount)el('shareHint').textContent='请把邀请链接发给受邀的朋友，打开后即可加入。';
    }
  }
  async function checkShare(code){
    stopCheckingShare();
    if(solo||!localHost(location.hostname)||!el('standFriends').open||el('shareRoom').hidden||document.hidden)return;
    const controller=shareRequest=new AbortController();
    const {mode,share,retry}=await readSharing(controller);
    if(controller!==shareRequest||!el('standFriends').open||el('shareRoom').hidden||code!==el('standCode').textContent)return;
    shareRequest=null;
    displayInvite(code,mode,share);
    if(mode||retry)shareTimer=setTimeout(()=>checkShare(code),retry?3500:1500);
  }
  el('standFriends').addEventListener('close',()=>{
    if(!el('standFriends').open)stopCheckingShare();
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)stopCheckingShare();
    else if(el('standFriends').open&&!el('shareRoom').hidden)checkShare(el('standCode').textContent);
  });
  function openFriends(){
    stopCheckingShare();
    el('prepareRoom').hidden=false;
    el('shareRoom').hidden=true;
    el('friendsTitle').textContent='好友同看';
    el('selectedHall').textContent=VENUE_THEMES[theme]+'厅 · '+capacity+' 座。可以一起看直播，也能由房主投屏或同步播放同一份视频。'+(hub.hidden?'创建或加入后将离开当前公共厅。':'');
    el('codeWarn').hidden=true;el('friendNotice').textContent='';
    el('codeValue').value='';
    modal('standFriends');
  }
  function leaveIfNeeded(){
    if(hub.hidden)el('exitArena').click();
  }
  function shared(){
    const entry=window.ARENA_ENTRY;
    if(!entry?.room)return openFriends();
    if(room?.status!=='joined'||!room.hostId)return notify('等待房主连接完成。');
    const code=entry.room;
    el('prepareRoom').hidden=true;el('shareRoom').hidden=false;
    el('friendsTitle').textContent=arena?'邀请好友入座':'邀请好友同看';
    el('readyWatch').textContent=arena?'回到座位':'开始同看';
    el('friendNotice').textContent='';
    el('invitationHeading').textContent=VENUE_THEMES[room.theme]+'厅  /  '+room.players.length+' 人已连接  /  '+room.capacity+' 座';
    el('standCode').textContent=code;
    inviteHref='';
    displayInvite(code);
    modal('standFriends');
    checkShare(code);
  }
  async function copy(value){
    try{
      await navigator.clipboard.writeText(value);
      el('friendNotice').textContent='已复制';
    }catch{
      const field=el('inviteLink'),old=field.value;
      field.value=value;field.focus();field.select();
      let ok=false;
      try{ok=document.execCommand('copy');}catch{}
      el('friendNotice').textContent=ok?'已复制':'已选中，请按复制键或长按复制。';
      if(ok)field.value=old;
      else field.addEventListener('blur',()=>field.value=inviteHref||old,{once:true});
    }
  }
  function join(entry){
    leaveIfNeeded();
    enter({...entry,sit:true});
  }
  function beforeEnter(entry,value){
    reel.leave();opening.skip();
    pauseRoster();closeDialogs();
    pickPending=value.pickSeat;
    seatPending=Boolean(value.sit)&&!pickPending;showOnce=entry.mode==='host'&&!value.restored;
    showedProblem=false;sourceFile=value.file||null;
    admitted=Date.now();
    choose(entry.theme,entry.capacity);
    arena?.setLobby(false);
    const guest=entry.mode==='guest',privateRoom=entry.mode!=='public';
    document.body.classList.toggle('private-room',privateRoom);
    document.body.classList.toggle('stand-guest',guest);
    el('standInvite').hidden=solo;
    el('standInvite').querySelector('span').textContent=privateRoom?'房号':'邀好友';
    el('roomFile').hidden=privateRoom;
    el('roomReplay').hidden=guest;
    el('roomLive').hidden=guest;
    el('sourcePrivacy').textContent=solo?'可换直播、投屏或播放自己的文件。当前看台仅自己可见。':privateRoom?'同片放映时每台设备各自选同一份视频。也可直接投屏给好友。':'视频在本机播放，消息发往公共厅。需要同步进度可用好友同看。';
    if(guest)media.waiting(false);
  }
  function entered(entry){
    if(sourceFile){
      if(!player.open(sourceFile))notify('当前房间无法读取本地视频。');
      sourceFile=null;
    }
    player.bind();
    if(!arena&&entry.mode==='public')watch.open();
  }
  function beforeExit(){
    if(room?.theme)choose(room.theme,room.capacity);
    lights.leave();
    copies.reset();player.remember();player.room(null);
    closeDialogs();
    seatPending=false;showOnce=false;room=undefined;
    if(!el('standMessage').hidden)el('standMessage').hidden=true;
    el('resumeFilm').hidden=true;
  }
  function changed(next){
    room=next;
    copies.update(next);
    player.room(next);
    const entry=window.ARENA_ENTRY;
    if(!entry)return;
    const problem=failures[next.status];
    if(problem){
      if(showedProblem)return;
      showedProblem=true;
      watch.close();
      el('failureTitle').textContent=problem[0];
      el('failureInfo').textContent=problem[1];
      el('tryAgain').hidden=['ended','conflict'].includes(next.status);
      modal('standProblem');
      return;
    }
    if(!['joined','local'].includes(next.status))return;
    if(el('standProblem').open)el('standProblem').close();
    showedProblem=false;
    if(next.theme!==theme||next.capacity!==capacity)choose(next.theme,next.capacity);
    const me=next.players.find(p=>p.id===next.selfId);
    const mySeat=me?.seatId;
    if(me?.seated&&mySeat&&read('seat.'+next.capacity,'')!==mySeat)save('seat.'+next.capacity,mySeat);
    if(next.invitation==='reconnecting'&&entry.mode==='guest'){
      if(!el('standFriends').open)el('standInvite').title='等待房主重连';
    }else el('standInvite').title=entry.mode==='public'?'创建或加入好友房':'邀请好友';
    if(pickPending&&arena){
      const label=pickPending;
      pickPending=null;
      queueMicrotask(()=>{if(window.ARENA_ENTRY===entry)controls.pickSeat(label);});
    }
    if(seatPending&&arena&&!mySeat&&!arena.state().seatedSeat&&!arena.state().destination){
      seatPending=false;
      // Finish the room callback before a synchronous offline reservation.
      queueMicrotask(()=>{
        if(!window.ARENA_ENTRY||room?.scope!==next.scope||room?.selfId!==next.selfId)return;
        if(!watch.active()&&!document.body.classList.contains('playing'))controls.autoSeat(entry.mode==='guest'?next.hostId:null,entry.mode==='guest'?'':read('seat.'+next.capacity,''));
      });
    }
    if(showOnce&&next.hostId&&next.hostId===next.selfId){
      showOnce=false;shared();
    }else if(el('standFriends').open&&!el('shareRoom').hidden){
      el('invitationHeading').textContent=VENUE_THEMES[room.theme]+'厅  /  '+room.players.length+' 人已连接  /  '+room.capacity+' 座';
    }
  }
  all('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  all('[data-guide]').forEach(b=>b.onclick=()=>modal('standGuide'));
  all('button[data-hall]').forEach(b=>b.onclick=()=>choose(b.dataset.hall,capacity));
  all('[data-capacity]').forEach(b=>b.onclick=()=>choose(theme,Number(b.dataset.capacity)));
  all('[data-fans]').forEach(b=>b.onclick=()=>{
    fans=!fans;save('fans',fans?'yes':'no');updateFans();
    if(hub.hidden)notify(fans?'已开启虚拟球迷，入座时会自动让位。':'已隐藏虚拟球迷。');
  });
  el('homeTools').addEventListener('click',e=>{if(e.target.closest('button'))closeMenus();});
  for(const btn of all('#liveStart,#calendarLive'))btn.onclick=()=>showLive('public');
  el('sitStart').onclick=()=>join({mode:'public',...replay});
  const hitArea=el('standPickView'),hint=el('chairHint');
  el('pickStart').onclick=()=>visit('map');
  function indicate(event){
    if(!event||event.pointerType==='touch'||hub.hidden||document.querySelector('aside:not([hidden]),dialog[open],:popover-open')){
      hint.hidden=true;hitArea.style.cursor='';return;
    }
    const hit=arena?.pickLobby(event.clientX,event.clientY);
    hitArea.style.cursor=hit?'pointer':'';
    hint.hidden=!hit||hit==='screen';
    if(!hint.hidden){
      hint.textContent=hit==='cat'?'和阿橙聊聊':hit+(!el('tuneId').value.trim()&&publicHall()?.occupied.includes(hit)?'  ·  已占用':'  ·  点此入座');
      hint.style.left=Math.min(innerWidth-78,Math.max(78,event.clientX))+'px';
      hint.style.top=event.clientY+'px';
    }
  }
  hitArea.addEventListener('pointermove',indicate);
  hitArea.addEventListener('pointerleave',()=>indicate());
  hitArea.addEventListener('click',event=>{
    if(document.querySelector('aside:not([hidden]),dialog[open],:popover-open'))return;
    const hit=arena?.pickLobby(event.clientX,event.clientY);
    indicate();
    if(hit==='cat')el('homeCompanionBtn').click();
    else if(hit==='screen')el('heroToggle').click();
    else if(hit)visit(hit);
  });
  el('partnerMenu').onclick=()=>el('companionToggle').click();
  el('clubMenu').onclick=()=>el('fanToggle').click();
  el('speakMenu').onclick=()=>el('recordVoice').click();
  const soundLabel=()=>el('soundMenu').lastChild.textContent='应援音效 · '+el('crowdMuteState').textContent;
  el('soundMenu').onclick=()=>el('mute').click();
  new MutationObserver(soundLabel).observe(el('crowdMuteState'),{childList:true});
  soundLabel();
  el('roomReplay').onclick=async()=>{
    if(window.ARENA_ENTRY?.mode==='guest')return;
    if(window.ARENA_ENTRY?.mode==='host'){
      if(!el('stopLink').hidden)el('stopLink').click();
      media.endCast?.();
      if(room?.source?.platform!=='stand'||room?.source?.roomId!=='arena'){
        const status=await controls.control('source',replay);
        if(status!==204)return notify('切换回放失败，请稍后再试。');
      }
      if(window.ARENA_ENTRY?.mode!=='host')return;
      Object.assign(window.ARENA_ENTRY,replay);
    }
    el('panel').hidden=true;player.remember();media.openRoom('stand','arena');player.bind();
  };
  el('localStart').onclick=el('roomFile').onclick=()=>el('localFilm').click();
  el('localFilm').onchange=()=>{
    const input=el('localFilm'),file=input.files?.[0];
    if(!file)return;
    input.value='';
    if(!file.size)return notify('文件为空，请选择有画面的视频。');
    clearTimeout(hideTimer);el('standMessage').hidden=true;
    if(hub.hidden){
      if(player.open(file))el('panel').hidden=true;
      else notify('好友房请用投屏分享视频。');
    }else join({mode:'public',platform:'stand',roomId:'lobby',file});
  };
  el('friendsStart').onclick=openFriends;
  el('standInvite').onclick=shared;
  el('codeEntry').onsubmit=e=>{
    e.preventDefault();
    const code=invitation(el('codeValue').value);
    if(!code){
      el('codeWarn').textContent='请填入 4 至 16 位字母或数字，或粘贴本站邀请链接。';
      el('codeWarn').hidden=false;
      return;
    }
    join({mode:'guest',room:code});
  };
  el('createFriends').onclick=()=>join({mode:'host',room:createCode(),...replay});
  el('createLive').onclick=()=>{leaveIfNeeded();showLive('host');};
  el('copyCode').onclick=()=>copy(el('standCode').textContent);
  el('copyInvite').onclick=()=>copy(inviteHref);
  el('readyWatch').onclick=()=>el('standFriends').close();
  el('standProblem').oncancel=event=>{event.preventDefault();el('chooseRoom').click();};
  el('chooseRoom').onclick=()=>el('exitArena').click();
  el('tryAgain').onclick=()=>{
    const entry={...window.ARENA_ENTRY};
    leaveIfNeeded();enter({...entry,sit:true});
  };
  el('homeRestBtn').onclick=()=>modal('standPause');
  el('standPause').addEventListener('click',e=>{
    if(e.target.closest('[data-quick-court],#quickFight'))el('standPause').close();
  },true);
  el('breakRoom').onclick=()=>el('gamesToggle').click();
  let quickMessage='';
  new MutationObserver(()=>{
    if(!el('standPause').open&&el('quickStatus').textContent){
      quickMessage=el('quickStatus').textContent;notify(quickMessage);
    }else if(quickMessage===el('standMessage').textContent)el('standMessage').hidden=true;
  }).observe(el('quickStatus'),{childList:true,subtree:true});
  function visibility(){
    const match=Boolean(document.querySelector('#liveCourt[open]'))||document.body.classList.contains('playing');
    if(match&&quickMessage&&el('standMessage').textContent===quickMessage)el('standMessage').hidden=true;
    const away=match||el('fixtureList').open;
    player.park(away);
    reel.park(away);
  }
  const obs=new MutationObserver(visibility);
  obs.observe(document.body,{attributes:true,attributeFilter:['class']});
  obs.observe(el('fixtureList'),{attributes:true,attributeFilter:['open']});
  document.addEventListener('courtvisibility',visibility);
  window.addEventListener('pagehide',()=>player.remember());
  if(solo)all('[data-network]').forEach(item=>item.hidden=true);
  return {selection,lobby,beforeEnter,entered,beforeExit,skipOpening:opening.skip,room:changed,sample:player.receive};
}
