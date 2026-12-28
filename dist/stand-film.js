import {playbackOptions} from './film-options.js';
import {playbackRate} from './film-time.mjs';
import {standPosition} from './venue-room.js';
import {initCollection,clockText,savedPosition,savePosition} from './stand-collection.js';

const el=id=>document.getElementById(id);
const svg=(data,fill='none')=>'<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" fill="'+fill+'"><path d="'+data+'"/></svg>';
const icons={
  pause:svg('M6.5 4h3v16h-3zM14.5 4h3v16h-3z','currentColor'),
  play:svg('M6 3.5v17l14-8.5z','currentColor'),
  retry:svg('M20 9A8.5 8.5 0 1 0 20 15M20 3v6h-6'),
  mute:svg('M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6'),
  sound:svg('M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q6 7 0 14')
};
const pick=k=>document.querySelectorAll('[data-transport="'+k+'"]');
const slider=el('seekFilm'),loud=el('filmVolume');
const maxTime=v=>Number.isFinite(v?.duration)&&v.duration>0?v.duration:0;
function label(b,title,picture){
  if(b.dataset.glyph===picture)return;
  b.dataset.glyph=picture;
  b.title=title;
  b.setAttribute('aria-label',title);
  b.innerHTML=icons[picture];
}
function track(el,v,range=1){
  el.style.setProperty('--value',Math.max(0,Math.min(100,100*v/range))+'%');
}

export function filmTransport({media,view,controls,notify}){
  let current,video,room,sample,detached,sourceRole='',volume=.8,quiet=true,connected,saveTimer,autoplayFile=false;
  let gapWarning=false,rev=0;
  const remote=()=>sourceRole==='guest';
  const eligible=()=>current&&!current.source.lobby&&current===media.film()&&(current.source.kind==='stand'||current.source.localCopy)
    &&room?.status==='joined'&&room.source?.platform==='stand'&&room.source.roomId===current.source.id;
  const conductor=()=>sourceRole==='host'&&eligible();
  const isInRoom=()=>el('home').hidden&&!!window.ARENA_ENTRY;
  const clock=playbackOptions({node:()=>video,remote,seek,room:conductor,notify});
  const collection=initCollection({current:()=>{
    const film=media.film();return film?.source.lobby?null:film;
  },locked:remote,seek,view,notify});
  function sync(){
    if(!eligible()||!remote()||!sample||!maxTime(video))return;
    const speed=playbackRate(sample.rate);
    if(video.playbackRate!==speed)video.playbackRate=speed;
    const target=standPosition(sample);
    const delta=Math.abs(video.currentTime-target);
    const tolerance=sample.paused?.008:.34;
    if((sample.loop===false||sample.paused?delta:Math.min(delta,video.duration-delta))>tolerance)video.currentTime=target;
    if(sample.paused||sample.loop===false&&target>=video.duration)video.pause();
    else if(video.paused)video.play().catch(()=>{});
    render();
  }
  function publish(instant=false){
    clearTimeout(saveTimer);
    if(!conductor()||!maxTime(video))return;
    const attempt=++rev;
    saveTimer=setTimeout(async()=>{
      if(attempt!==rev||!conductor()||!maxTime(video))return;
      const code=await controls.control('playback',{time:Math.min(video.currentTime,video.duration),duration:video.duration,paused:video.paused,rate:playbackRate(video.playbackRate)});
      if(attempt!==rev||!conductor())return;
      if(code===204){gapWarning=false;return;}
      if(!gapWarning)notify('同看进度暂时未同步，正在重试。');
      gapWarning=true;
      saveTimer=setTimeout(()=>publish(true),1800);
    },instant?0:75);
  }
  function tick(){
    if(!video)return;
    const d=maxTime(video),t=video.currentTime;
    slider.max=d||1;
    if(!slider.matches(':active'))slider.value=t;
    track(slider,t,d||1);
    clock();
  }
  function render(){
    const present=Boolean(video&&isInRoom()&&!current?.source.lobby);
    el('standTransport').hidden=!present;
    document.body.classList.toggle('film-active',present);
    if(video&&video!==quietPark&&!current.source.lobby){
      quiet=video.muted||video.volume===0;
      if(video.volume>0)volume=video.volume;
    }
    for(const b of pick('play')){
      b.disabled=remote()||!video;
      if(b.id==='heroToggle'&&video?.dataset.reelState==='failed'){
        label(b,'重试轮播','retry');continue;
      }
      const paused=b.id==='heroToggle'&&video?.dataset.reelState?
        video.dataset.reelState==='paused':video?.paused;
      label(b,paused?'播放':'暂停',paused?'play':'pause');
      if(remote())b.title='由房主控制播放';
    }
    for(const b of pick('back'))b.disabled=remote()||!maxTime(video);
    for(const b of pick('mute')){b.disabled=!video;label(b,quiet?'取消静音':'静音',quiet?'mute':'sound');}
    slider.disabled=remote()||!maxTime(video);
    loud.value=quiet?0:volume;track(loud,Number(loud.value));
    if(!video){clock();return;}
    el('heroKicker').textContent=current.source.lobby?'选择直播':(video.paused?'已暂停':'正在放映')+'  /  '+(current.source.kind==='stand'?'回放':'本地视频');
    el('heroTitle').textContent=current.source.title;
    const title=(remote()?'跟随房主 · ':conductor()?'同步放映 · ':'')+current.source.title;
    el('playingFilm').textContent=(video.playbackRate!==1?Number(video.playbackRate.toFixed(2))+'× · ':'')+title;
    el('playingFilm').title=title;
    tick();
  }
  function bind(){
    const item=media.film();
    if(item===current){render();return;}
    if(detached)detached();
    clearTimeout(resumeBanner);
    el('resumeFilm').hidden=true;
    lastSave=0;resumed=false;
    current=item;video=item?.node;
    clearTimeout(saveTimer);rev++;
    detached=null;
    if(video){
      const events=new AbortController();
      const on=(key,fn)=>video.addEventListener(key,fn,{signal:events.signal});
      detached=()=>events.abort();
      video.volume=volume;
      video.muted=item.source.lobby?true:autoplayFile&&item.source.kind==='file'?false:quiet;
      autoplayFile=false;
      on('stand-detach',remember);
      if(!item.source.lobby)on('volumechange',render);
      on('timeupdate',()=>{
        tick();
        if(item.source.kind==='file'&&!item.source.localCopy&&performance.now()-lastSave>5000)remember();
      });
      on('durationchange',render);
      on('loadedmetadata',()=>{
        if(remote())sync();
        else if(item.source.kind==='file'&&!item.source.localCopy)resume(item);
        publish();
        render();
      });
      for(const type of ['play','pause','seeked','ended','ratechange'])on(type,()=>{
        if(remote()&&eligible()&&sample)sync();
        else publish();
        if(type!=='play')remember();
        render();
      });
      if(maxTime(video)&&remote())sync();
      else if(maxTime(video))resume(item);
      if(maxTime(video)&&conductor())publish(true);
    }
    if(behindMatch)park(true);
    render();collection.refresh();
  }
  let lastSave=0,resumeBanner,resumed=false;
  function resume(item){
    if(resumed||item.source.kind!=='file'||item.source.localCopy||!maxTime(video))return;
    resumed=true;
    const offset=savedPosition(item.source,video.duration);
    if(!offset)return;
    video.currentTime=offset;
    const banner=el('resumeFilm');
    banner.querySelector('span').textContent='已续播至 '+clockText(offset);
    banner.querySelector('button').onclick=()=>{
      banner.hidden=true;
      if(current!==item||remote())return;
      seek(0);remember();
      video.play().catch(()=>notify('点播放开始。'));
    };
    banner.hidden=false;
    clearTimeout(resumeBanner);
    resumeBanner=setTimeout(()=>banner.hidden=true,7200);
  }
  function remember(){
    if(!resumed||!maxTime(video))return;
    lastSave=performance.now();
    savePosition(current?.source,video.currentTime,video.duration);
  }
  function seek(time){
    if(!video||remote()||!maxTime(video))return;
    video.currentTime=Math.max(0,Math.min(video.duration,time));
    tick();
  }
  function toggle(){
    if(!video||remote())return;
    if(video.paused)video.play().catch(()=>notify('此浏览器无法播放当前视频。'));
    else video.pause();
  }
  function localAudio(){
    if(!video)return;
    video.muted=!quiet;
    if(!video.muted&&video.volume===0)video.volume=volume;
    render();
  }
  slider.oninput=()=>seek(Number(slider.value));
  loud.oninput=()=>{
    if(!video)return;
    video.volume=Number(loud.value);
    video.muted=!video.volume;
    render();
  };
  pick('play').forEach(b=>b.onclick=toggle);
  pick('back').forEach(b=>b.onclick=()=>seek(video.currentTime-8));
  pick('mute').forEach(b=>b.onclick=localAudio);
  new MutationObserver(bind).observe(el('screen'),{childList:true});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){remember();return;}
    if(remote())sync();else publish();
  });
  el('screen').addEventListener('film-error',event=>{
    // The ticket carries its own retry button and remains a valid entrance.
    if(!el('home').hasAttribute('data-entry'))notify(event.detail);
  });
  function receive(value){
    if(!value||room?.source?.platform!=='stand'||!remote())return;
    if(sample&&value.seq<sample.seq)return;
    sample=value;sync();
  }
  function update(next){
    const previous=connected,previousSource=room?.source?.roomId;
    connected=next?.selfId;
    room=next;
    if(!next||!isInRoom()||!next.scope.startsWith('private:'))sourceRole='';
    else if(next.status==='joined')sourceRole=next.hostId===next.selfId?'host':'guest';
    else sourceRole=window.ARENA_ENTRY?.mode==='guest'?'guest':'';
    if(previous!==connected||!next||next.source?.platform!=='stand'||previousSource!==next.source.roomId)sample=null;
    bind();
    if(remote()&&next?.playback)receive(next.playback);
    if(conductor()&&(previous!==connected||previousSource!==next.source?.roomId)){
      if(next.playback&&maxTime(video)){
        video.playbackRate=playbackRate(next.playback.rate);
        video.currentTime=standPosition(next.playback);
        if(next.playback.paused)video.pause();
        else video.play().catch(()=>{});
      }
      publish(true);
    }
    render();
  }
  // Only one surface plays at a time. A separate match or scheduled preview
  // shouldn't send background audio into the room or steal decoder time.
  let parked,quietPark,mutedBefore=false,behindMatch=false;
  function park(hidden){
    behindMatch=hidden;
    if(!hidden&&quietPark){
      const node=quietPark;quietPark=null;
      if(node===video)node.muted=mutedBefore;
      render();
    }
    if(hidden&&video&&(sourceRole==='host'||remote())&&quietPark!==video){
      quietPark=video;mutedBefore=video.muted;
      video.muted=true;
      return;
    }
    if(hidden){
      if(!parked&&video&&!video.paused&&!conductor()&&!remote()){parked=video;video.pause();}
    }else if(parked){
      if(parked===video&&video.paused&&(!remote()||!sample?.paused))video.play().catch(()=>{});
      parked=null;
    }
  }
  return {room:update,receive,bind,render,park,remember,open(file){
    remember();autoplayFile=true;
    if(!media.openLocal(file)){autoplayFile=false;return false;}
    bind();return true;
  }};
}
