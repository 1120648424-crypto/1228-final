import {parseSource,detectSource,sourceHint,tabOnly,liveAddress} from './media.js';
import {highlights} from './venue-highlights.js';
import {bindStations} from './station-list.js';
import {normalizeLiveRoom} from './room-entry.mjs';
import {sharedSource} from './shared-source.mjs';

const el=id=>document.getElementById(id);
const directory=[
 ['虎牙','www.huya.com/'],['哔哩哔哩','live.bilibili.com/'],['抖音','live.douyin.com/'],
 ['斗鱼','www.douyu.com/'],['央视','tv.cctv.com/live/cctv5/'],['Twitch','www.twitch.tv/'],
 ['YouTube','www.youtube.com/live']
];
const lobby={platform:'stand',roomId:'lobby'};
export function mountDesk({media,watch,enter,createCode,entryError,controls}){
  const modal=el('startLive'),tune=el('tuneId'),platform=el('tunePlatform');
  const directChoices=new Set();
  const inputs={public:el('publicRoomId'),host:el('hostRoomId'),tune};
  const selections={public:el('publicPlatform'),host:el('hostPlatform'),tune:platform};
  const links=el('liveDirectory'),prefilled=new Map();
  for(const [name,path] of directory){
    const a=document.createElement('a');
    a.href='https://'+path;a.target='_blank';a.rel='noopener noreferrer';
    a.textContent=name+' ↗';a.title='打开'+name+'官网';
    links.append(a);
  }
  let switching=false;
  let pendingHost;
  const activeRole=()=>modal.querySelector('.home-tab.active')?.dataset.tab;
  function station(kind,id){
    const mode=activeRole();
    if(!inputs[mode])return;
    assign(mode,kind,id);
    if(mode==='public')join(mode);else inputs.host.focus();
  }
  // Reuse the original programme list. Load an official player only on selection.
  const classics=el('classicPicker'),types=el('classicTypes'),list=el('classicList');
  const entries=highlights.filter(item=>normalizeLiveRoom('bvideo',item.bvid));
  function showCategory(category){
    for(const button of types.children)button.setAttribute('aria-pressed',String(button.textContent===category));
    list.replaceChildren(...entries.filter(item=>item.category===category).map(item=>{
      const button=document.createElement('button');
      const name=document.createElement('strong'),info=document.createElement('small');
      button.type='button';button.dataset.classic=item.bvid;
      name.textContent=item.title;info.textContent=item.detail;
      button.append(name,info);
      button.title='哔哩哔哩 · '+item.author+' · '+item.bvid;
      button.onclick=()=>{classics.open=false;station('bvideo',item.bvid);};
      return button;
    }));
  }
  for(const category of new Set(entries.map(item=>item.category))){
    const button=document.createElement('button');
    button.type='button';button.textContent=category;
    button.onclick=()=>{showCategory(category);revealClassics();};types.append(button);
  }
  if(entries.length)showCategory(entries[0].category);
  else classics.hidden=true;
  function revealClassics(){
    if(!classics.open||!modal.open)return;
    // A tall details element can already intersect both clip edges. Align
    // its header so the categories and the first titles appear together.
    classics.scrollIntoView({block:'start',inline:'nearest'});
  }
  classics.addEventListener('toggle',revealClassics);
  const updatePins=bindStations({current(){
    const mode=activeRole();
    if(inputs[mode])return parseSource(selections[mode].value,inputs[mode].value);
  },tune:station});
  function update(mode){
    const field=inputs[mode],select=selections[mode],kind=select.value;
    field.placeholder=kind==='website'?'粘贴 HTTPS 网页链接':mode==='tune'&&kind==='huya'?'房间号或直播链接':
      kind==='cctv'?'cctv5 或 cctv5plus':kind==='bvideo'?'BV 号或哔哩哔哩视频链接':
      kind==='youtube'?'YouTube 视频链接或 ID':kind==='twitch'?'频道名或 Twitch 链接':
      kind==='video'?'https://…/live.m3u8':mode==='tune'?'房间号或直播链接':sourceHint(kind);
    entryError(field,'');
    if(mode==='tune'){
      prefilled.clear();
      for(const btn of document.querySelectorAll('[data-tune]'))btn.setAttribute('aria-pressed',String(btn.dataset.tune===kind));
    }else{
      updatePins();
      const hint=el(mode+'TuneHint');
      hint.hidden=false;
      hint.textContent=kind==='website'?'在网页播放后投屏。看台不会将网页地址发给好友。':tabOnly(kind)?'请先在官方直播间播放，再把该标签页投到大屏。':
        mode==='host'?'开房将把播放地址共享给房内好友。请使用可以分享的链接。':
        kind==='video'?'支持 HTTPS 视频和 HLS。直播源需允许当前浏览器播放。':
        '使用官方播放器。需要登录或无法播放时，可打开原站后投屏。';
    }
  }
  function assign(mode,kind,id=''){
    directChoices.delete(mode);
    selections[mode].value=kind;inputs[mode].value=id;update(mode);
  }
  for(const [mode,field] of Object.entries(inputs)){
    if(mode!=='tune'){
      const hint=document.createElement('small');
      hint.id=mode+'TuneHint';hint.className='panel-hint';
      field.closest('label').after(hint);
    }
    const select=selections[mode];
    field.addEventListener('input',event=>{
      if(event.isComposing)return;
      const url=liveAddress(field.value);
      if(url!==field.value.trim())field.value=url;
      const match=detectSource(field.value);
      if(match&&match!==select.value&&!(match==='website'&&directChoices.has(mode))){
        directChoices.delete(mode);select.value=match;
      }
      update(mode);
    });
    select.addEventListener('change',()=>{
      if(select.value==='video')directChoices.add(mode);else directChoices.delete(mode);
      const previous=detectSource(field.value);
      if(previous&&previous!==select.value&&!([previous,select.value].every(k=>['website','video'].includes(k))))field.value='';
      if(select.value==='cctv'&&!field.value.trim())field.value='cctv5';
      update(mode);
    });
    update(mode);
  }
  for(const button of document.querySelectorAll('[data-tune]')){
    button.onclick=()=>{
      const kind=button.dataset.tune;
      assign('tune',kind,kind==='cctv'?'cctv5':'');
      tune.focus();tune.select();
    };
  }
  function sourceFor(mode){
    const field=inputs[mode],kind=selections[mode].value;
    if(field.value.length>8192){
      entryError(field,'地址过长，建议在原站播放后使用投屏。');return null;
    }
    if(mode==='host'&&kind==='video'&&field.value.length>2048){
      entryError(field,'好友共享地址限 2048 个字符，可改用投屏。');return null;
    }
    const source=parseSource(kind,field.value);
    if(!source){
      entryError(field,field.value.trim()?'请检查平台和房间号，或粘贴完整的 HTTPS 播放链接。':'请输入房间号或直播链接，也可以点「选台」找频道。');
      return null;
    }
    if(mode==='host'&&kind!=='website'&&!normalizeLiveRoom(kind,source.id)&&sharedSource(source.url||source.id)?.kind!=='video'){
      entryError(field,'好友房需要可直接打开的播放链接。也可以用投屏给好友看。');
      return null;
    }
    return source;
  }
  async function changeSource(source,known){
    const entry=window.ARENA_ENTRY;
    if(!entry||entry.mode==='guest')return;
    modal.close();
    el('panel').hidden=true;
    if(entry.mode==='host'&&known){
      media.endCast();
      if(!el('stopLink').hidden)el('stopLink').click();
      const next={platform:source.kind,roomId:source.id};
      const result=await controls.control('source',next);
      if(entry!==window.ARENA_ENTRY)return;
      if(result!==204)return media.feedback('换台失败，请检查房间连接。');
      Object.assign(entry,next);
      return;
    }
    media.tune(source);
  }
  function join(mode,focused=false,pickSeat){
    const source=sourceFor(mode);
    if(!source)return;
    const known=!!normalizeLiveRoom(source.kind,source.id);
    if(mode==='tune'||mode==='public')assign('tune',source.kind,inputs[mode].value);
    if(switching&&el('home').hidden){void changeSource(source,known);return;}
    const role=mode==='host'?'host':'public';
    const entry={mode:role,sit:!focused,pickSeat,...(known?{platform:source.kind,roomId:source.id}:lobby)};
    if(role==='host'){
      entry.room=createCode();
      if(source.kind==='website')entry.playerSource=source;
      else if(!known)pendingHost={room:entry.room,source};
    }else if(!known){
      // Custom URLs never enter a shared room scope, the page hash or history.
      entry.playerSource=source;
    }
    enter(entry);
    if(focused)watch.open();
  }
  el('tuneForm').onsubmit=e=>{e.preventDefault();join('tune');};
  el('publicEnter').onclick=()=>join('public');
  el('hostCreate').onclick=()=>join('host');
  el('directWatch').onclick=()=>join('public',true);
  el('tuneCast').onclick=async()=>{
    if(el('home').hidden)return;
    if(await media.cast()&&!el('home').hidden){
      enter({mode:'public',...lobby,sit:true,keepCast:true});
    }
  };
  el('roomLive').onclick=()=>{
    const entry=window.ARENA_ENTRY;
    if(!entry||entry.mode==='guest')return;
    const mode=entry.mode==='host'?'host':'public';
    el('panel').hidden=true;
    switching=true;
    document.querySelector('#startLive [data-tab='+mode+']').click();
    assign(mode,el('streamPlatform').value||'huya',el('streamId').value);
    inputs[mode].focus();inputs[mode].select();
  };
  function setContext(){
    switching=el('home').hidden;
    const role=document.querySelector('#startLive .home-tab.active')?.dataset.tab;
    el('liveChannels').hidden=role==='guest';
    el('switchScope').hidden=!switching||role!=='public';
    classics.open=false;
    updatePins();
    modal.classList.toggle('retune',switching);
    el('liveTitle').textContent=switching?'换直播':'选择直播源';
    el('publicEnter').textContent=switching?'切换大屏':'进入看台';
    el('hostCreate').textContent=switching?'为好友换台':'创建房间';
    if(!switching&&role!=='guest'&&modal.open&&tune.value.trim()&&prefilled.get(role)!==platform.value+'|'+tune.value)
    {
      assign(role,platform.value,tune.value);
      prefilled.set(role,platform.value+'|'+tune.value);
    }
  }
  modal.addEventListener('close',()=>{if(!modal.open){switching=false;classics.open=false;modal.scrollTop=0;prefilled.clear();}});
  for(const tab of modal.querySelectorAll('[data-tab]'))tab.addEventListener('click',setContext);
  for(const btn of modal.querySelectorAll('button[data-station]')){
    btn.onclick=()=>station(btn.dataset.station,btn.dataset.id);
  }
  return {
    visit(pickSeat){
      if(tune.value.trim())join('tune',false,pickSeat);
      else enter({mode:'public',...lobby,pickSeat,lobby:true});
    },
    room(snapshot){
      if(!pendingHost)return;
      const entry=window.ARENA_ENTRY;
      if(!entry||entry.room!==pendingHost.room||entry.mode!=='host'){pendingHost=null;return;}
      if(snapshot.status==='joined'&&snapshot.selfId===snapshot.hostId){
        const {source}=pendingHost;
        pendingHost=null;
        void media.publish(source);
      }
    }
  };
}
