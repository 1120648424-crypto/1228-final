// The opening has opt-in sound. The lobby itself stays muted. The room player is the only
// authority over the actual channel, cast, shared file and seat playback.
import {reelBoard} from './reel-board.js';
import {credit,reelLibrary} from './reel-library.js';
import {sports,chapter,previewStart,previewSpan,sportName,modes,online,playlist,embedURL,localKickoff,
  timeLeft,pickPreview,fixtureKey,allowedGame} from './reel-programme.mjs';

const el=id=>document.getElementById(id);
const offline=()=>navigator.onLine===false;
const clock=()=>performance.now();
const headline={esports:'电竞现场',basketball:'篮球攻防',football:'绿茵进球'};
const interval=250;

function makeTrailer(){
  const slate=document.createElement('div');
  slate.className='reel-trailer';
  slate.setAttribute('aria-hidden','true');
  // Only fixed markup goes through innerHTML. All provider data are text.
  slate.innerHTML='<div class="rt-cut"></div><div class="rt-game">'+
    '<div class="rt-label"><strong></strong><span>看台赛前预告</span></div>'+
    '<div class="rt-versus"><b></b><i>VS</i><b></b></div>'+
    '<div class="rt-time"><time></time><small>距开赛</small><em></em></div></div>';
  return slate;
}

export function mountReel({media,player,notify,join,modal,read,save}){
  const hub=el('home'),screen=el('screen'),trailer=makeTrailer();
  const nowLabel=el('reelNow'),open=el('reelOpen'),next=el('reelNext'),creditLink=el('reelCredit');
  const playButton=el('heroToggle');
  // A blocked preference store cannot preserve an opt-out, so keep media
  // local until the viewer chooses a network category in this session.
  let opening=hub.dataset.entry!==undefined,openingSound=false;
  let fallback=navigator.connection?.saveData?'local':'auto';
  try{localStorage.getItem('stand.reel.mode.v1');}catch{fallback='local';}
  let mode=read('reel.mode.v1',fallback);
  if(!modes.includes(mode))mode=fallback;
  let trailers=read('reel.trailers.v1','on')!=='off';
  let first='esports',list=playlist(mode),cursor=0,lastGame='',turn=0,due=0;
  let attached=false,parked=false,held=false,active=false,video,job,phase,frame;
  let timer,switchedAt=0,offlineUntil=0,sourceEpoch=0;
  let lastSecond=-1,playbackChoice,failures=0,lastPreviewAt=-Infinity;
  const board=reelBoard(changed);
  const library=reelLibrary({modal,join,pick,skip,setMode,previews,chooseGame,board,
    readState:()=>({mode,trailers,list,current:phase?.item,preview:phase?.kind==='preview'})});
  const ready=()=>attached&&video?.isConnected&&media.film()?.node===video&&!hub.hidden;
  const loadable=()=>!opening&&active&&ready()&&online(mode)&&!offline();
  const preferences=()=>!opening&&online(mode)&&trailers;
  const inMenu=()=>el('reelLibrary').open;
  const stillValid=game=>board.list().some(g=>fixtureKey(g)===fixtureKey(game)&&
    (!game.clip||g.clip?.bvid===game.clip.bvid));
  const seenFor=()=>Math.max(0,clock()-switchedAt);
  function status(title,category,detail=title){
    nowLabel.textContent=title;
    open.dataset.sport=category||'';
    open.title='大厅轮播片单 · '+detail;
    open.setAttribute('aria-label','大厅轮播片单，'+detail);
    next.hidden=mode==='river';
    hub.dataset.reelMode=mode;
  }
  function removeTrailer(){
    trailer.remove();credit(creditLink,null);
  }
  function describeTrailer(g,willPlay=false){
    trailer.querySelector('.rt-label span').textContent=(willPlay?'官方预告即将播放':'看台赛前预告')+
      (g.source==='腾讯电竞'?' · 腾讯电竞':'');
  }
  function paintTrailer(g){
    const q=s=>trailer.querySelector(s);
    trailer.dataset.sport=g.sport;
    q('.rt-label strong').textContent=g.league;
    describeTrailer(g);
    q('.rt-versus b').textContent=g.left;
    q('.rt-versus b:last-child').textContent=g.right;
    const length=s=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:0.56),0);
    const wide=Math.max(length(g.left),length(g.right));
    trailer.style.setProperty('--rt-size',Math.max(2.7,Math.min(8.1,37/Math.max(1,wide)))+'cqw');
    q('time').textContent=localKickoff(g.ts);
    q('time').dateTime=new Date(g.ts).toISOString();
    q('em').textContent=timeLeft(g.ts);
    credit(creditLink,g.source);
    screen.append(trailer);
    const title=g.league+' · '+g.left+' 对 '+g.right;
    status(title,g.sport,title+' · '+localKickoff(g.ts));
  }
  function invalidate(){
    if(job){clearTimeout(job.timeout);job.controller.abort();job.frame?.remove();job=null;}
    frame?.remove();frame=null;
  }
  function reset(){
    invalidate();removeTrailer();
  }
  function signature(){
    if(!video)return;
    const failed=video.error&&!['film','preview','loading'].includes(phase?.kind);
    video.dataset.reelState=failed?'failed':held?'paused':'playing';
    video.dataset.reelPhase=phase?.kind||'';
    player.render();
  }
  function playBase(){
    if(!active||!ready()||video.error||phase?.kind==='film')return;
    video.muted=!(opening&&openingSound);
    const v=video,revision=sourceEpoch;
    const promise=v.play();
    promise?.catch(error=>{
      if(video!==v||revision!==sourceEpoch||!active||phase?.kind==='film'||error.name==='AbortError')return;
      if(error.name==='NotAllowedError'){
        held=true;sync();
        if(!opening)notify('点播放继续大厅轮播。');
      }
    });
  }
  function cue(sport,scenic=false,preview=false){
    if(!video)return;
    const epoch=++sourceEpoch;
    const v=video,kind=scenic?'river':'welcome';
    const url=scenic?(globalThis.STAND_ASSETS?.river?.()||'./assets/river.mp4'):
      (globalThis.STAND_ASSETS?.welcome||'./assets/welcome.mp4');
    v.defaultMuted=v.muted=true;
    if((v.dataset.reelAsset||'welcome')!==kind){
      v.dataset.reelAsset=kind;
      v.poster=globalThis.arenaFiles?.[kind+'Poster']||'./assets/'+kind+'.jpg';
      v.src=url;
    }
    const start=scenic?0:(preview?previewStart:chapter)[sport]||0;
    const locate=()=>{
      if(epoch!==sourceEpoch||v!==video||!ready())return;
      if(Math.abs(v.currentTime-start)>.12)try{v.currentTime=start;}catch{}
    };
    if(v.readyState)locate();
    else v.addEventListener('loadedmetadata',locate,{once:true});
    playBase();
  }
  function localLabel(sport,at){
    const title=at<previewStart.esports?'看台开场':headline[sport];
    status(title,sport,'本地混剪 · '+title);
  }
  function local(sport,duration,kind='local'){
    reset();phase={kind,sport};
    switchedAt=clock();due=switchedAt+duration;
    cue(sport,kind==='river');
    if(kind==='river')status('江畔夜景',sport);
    else localLabel(sport,chapter[sport]);
    signature();
  }
  function keepPending(){
    // A network loss must not silently consume the next selection. An
    // already-watched title or a one-off trailer needn't be queued again.
    if(phase?.kind==='film'&&seenFor()>3000)return;
    const position=list.indexOf(phase?.item);
    if(position>=0)cursor=position;
  }
  function fail(waiting){
    if(waiting!==job)return;
    const selected=phase?.manual;
    // Retry a newly interrupted title once. If the same source fails again,
    // move on so that one unavailable item cannot block the entire library.
    if(!failures)keepPending();
    invalidate();
    offlineUntil=clock()+[6500,18000,60000][Math.min(2,failures++)];
    if(selected)notify('官方播放器暂时未能连接，正在播放本地混剪。');
    if(phase?.game&&stillValid(phase.game)&&due>clock()){
      describeTrailer(phase.game);return;
    }
    const sport=phase?.sport||first;
    local(sport,7900,'fallback');
  }
  // A HEAD check prevents network failures from replacing the usable reel
  // with a browser error document. A frame load is a document signal only.
  async function warm(item,offset=0){
    if(!loadable()||job||!item||clock()<offlineUntil)return;
    const controller=new AbortController(),signal=controller.signal;
    const j=job={controller,item,offset,timeout:null,visibleAt:Infinity};
    j.timeout=setTimeout(()=>fail(j),16500);
    const url=embedURL(item,offset);
    try{
      const response=await fetch(url,{method:'HEAD',signal,mode:'cors',credentials:'omit',
        referrerPolicy:'no-referrer',redirect:'error'});
      if(j!==job||!loadable())return;
      if(!response.ok||!/^text\/html\b/i.test(response.headers.get('content-type')||''))return fail(j);
      const pane=document.createElement('iframe');
      j.frame=pane;
      pane.className='media-live reel-film';
      pane.title=item.author+' · '+item.title;pane.tabIndex=-1;
      pane.allow='autoplay; fullscreen';pane.referrerPolicy='no-referrer';
      pane.setAttribute('aria-hidden','true');
      pane.addEventListener('error',()=>fail(j),{once:true,signal});
      pane.addEventListener('load',()=>{
        if(j!==job)return;
        // Only the transfer has a deadline. Never discard a loaded document
        // while we deliberately hold the local footage in front.
        clearTimeout(j.timeout);
        j.loadedAt=clock();
        const rest=item.seconds-(item.start||0)-offset;
        // Some short teasers and resumed clips have little time to spare.
        // Longer NBA programmes took the most time to start in guest sessions.
        const lead=phase?.manual?3200:item.sport==='basketball'?8000:5600;
        j.visibleAt=j.loadedAt+Math.min(lead,Math.max(1000,rest*240));
        if(phase?.kind==='preview'&&phase.game?.clip?.bvid===item.bvid)describeTrailer(phase.game,true);
      },{once:true,signal});
      pane.src=url;
      screen.append(pane);
    }catch{fail(j);}
  }
  function take(){
    // A click on Next can arrive after kickoff but before the countdown tick.
    // Consume that transition without exposing the preloaded trailer.
    if(expired()){changed();return true;}
    if(!job||!job.frame||!loadable()||job.visibleAt>clock())return false;
    const j=job;job=null;clearTimeout(j.timeout);j.controller.abort();
    failures=0;
    const game=phase?.game;
    const trailerGame=game?.clip?.bvid===j.item.bvid?game:null;
    const item=j.item;
    removeTrailer();
    frame=j.frame;
    frame.classList.add('on-air');frame.removeAttribute('aria-hidden');
    phase={kind:'film',item,sport:item.sport,offset:j.offset,game:trailerGame};
    switchedAt=clock();
    const hiddenSeconds=(switchedAt-j.loadedAt)/1000;
    const left=item.seconds-(item.start||0)-j.offset-hiddenSeconds-.5;
    due=switchedAt+1000*Math.max(2,Math.min(trailerGame?32:24,left));
    video.pause();
    const title=(trailerGame?'官方预告':sportName[item.sport])+' · '+item.title;
    status(title,item.sport,title+' · '+item.author);
    signature();library.refresh();
    return true;
  }
  function queue(){
    const item=list[cursor%list.length];cursor=(cursor+1)%list.length;
    return item;
  }
  function interlude({item,game,manual=false,offset=0}={}){
    if(!ready())return;
    reset();
    if(game&&!stillValid(game))game=null;
    // A slate may still play during a platform outage. Never advance the
    // highlights queue for a slate that has no chance of loading its player.
    const previewOnly=game&&(offline()||clock()<offlineUntil);
    item=previewOnly?null:(game?.clip||item||queue());
    const sport=game?.sport||item.sport;
    phase={kind:game?'preview':'loading',sport,item,game,manual,offset};
    const budget=previewSpan(sport);
    const slateMs=game?.clip?Math.min(budget,game.clip.seconds*350):budget;
    switchedAt=clock();due=switchedAt+(game?slateMs:manual?0:3100);
    cue(sport,false,true);
    if(game){
      lastGame=fixtureKey(game);lastPreviewAt=switchedAt;
      paintTrailer(game);
    }else{
      status(offline()||clock()<offlineUntil?headline[sport]:'即将播放 · '+item.title,sport);
    }
    if(loadable())void warm(item,offset);
    signature();library.refresh();
  }
  function advance(){
    const connected=loadable();
    // A blocked player needn't hide the independent schedule. Keep previewing
    // fixtures over local footage while the platform connection cools down.
    const candidate=connected&&trailers&&turn%2===0?pickPreview(board.list(),mode,lastGame):null;
    const game=candidate&&(fixtureKey(candidate)!==lastGame||clock()-lastPreviewAt>=55000)?candidate:null;
    turn++;
    if(!connected||(!game&&clock()<offlineUntil)){
      const sport=sports.includes(mode)?mode:sports[(sports.indexOf(phase?.sport)+1)%3];
      local(sport,7980,'fallback');
      return;
    }
    interlude({game});
  }
  function expired(){
    return phase?.game&&!stillValid(phase.game);
  }
  function changed(){
    if(!attached)return;
    if(active&&expired()){
      const game=phase.game;
      if(phase.kind==='preview'&&phase.item&&game.clip?.bvid!==phase.item.bvid){
        phase.game=null;phase.kind='loading';due=clock();removeTrailer();
        status('即将播放 · '+phase.item.title,phase.item.sport);signature();
      }else{
        local(first,1250,'fallback');
      }
    }
    library.refresh();
  }
  function tick(){
    if(!ready()||!active)return;
    const second=Math.floor(Date.now()/1000);
    if(lastSecond!==second){
      lastSecond=second;
      changed();
      if(phase?.kind==='preview'&&phase.game){
        trailer.querySelector('em').textContent=timeLeft(phase.game.ts);
        const when=localKickoff(phase.game.ts);
        if(trailer.querySelector('time').textContent!==when)trailer.querySelector('time').textContent=when;
      }
    }
    if(mode==='local'||mode==='river'||!phase)return;
    if(clock()<due)return;
    if(phase.kind==='loading'||phase.kind==='preview'){
      if(take())return;
      if(phase.kind==='preview'){
        removeTrailer();phase.kind='loading';
        if(phase.game?.clip?.bvid!==phase.item?.bvid)phase.game=null;
        status(headline[phase.sport],phase.sport);signature();
      }
      if(job)return;
    }
    advance();
  }
  function scheduleTick(){
    clearInterval(timer);
    if(active&&!opening)timer=setInterval(tick,interval);
    else if(inMenu())timer=setInterval(()=>library.refresh(),1000);
  }
  function sync(){
    const present=ready()&&!document.hidden&&!parked;
    const shouldPlay=Boolean(present&&!held);
    board.enable(Boolean(present&&preferences()&&(!held||inMenu())));
    if(active===shouldPlay){
      if(!active&&ready()&&!video.paused)video.pause();
      scheduleTick();return;
    }
    active=shouldPlay;
    if(!active){
      if(phase){
        if(phase.kind==='film'){
          phase.offset+=Math.floor(seenFor()/1000);
          phase.kind='loading';phase.manual=true;phase.left=0;
        }else phase.left=Math.max(0,due-clock());
      }
      invalidate();
      if(ready())video.pause();
      removeTrailer();
      // Do not leave a paused, possibly expired matchup outside its credited slate.
      if(phase?.game)status('赛前预告',phase.sport);
    }else if(phase){
      due=clock()+(phase.left??Math.max(0,due-clock()));
      switchedAt=clock();
      if(expired()||phase.kind==='loading'&&phase.offset+(phase.item.start||0)>=phase.item.seconds-6){
        advance();
      }else{
        playBase();
        if(phase.kind==='preview'&&phase.game)paintTrailer(phase.game);
        if(phase.kind==='loading'||phase.kind==='preview')void warm(phase.item,phase.offset);
      }
    }
    signature();scheduleTick();
  }
  function resetOrder(){
    list=playlist(mode,first);cursor=0;lastGame='';turn=0;failures=0;lastPreviewAt=-Infinity;
  }
  function restart(immediate=false){
    resetOrder();
    offlineUntil=0;
    if(!ready())return;
    // Reload a failed source only on an explicit restart. Switching to the
    // other film replaces src inside cue(), even if this one never decoded.
    const target=!opening&&mode==='river'?'river':'welcome';
    if(video.error&&(video.dataset.reelAsset||'welcome')===target)video.load();
    if(opening){
      local('esports',Infinity,'opening');
      sync();return;
    }
    const sport=list[0]?.sport||first;
    if(mode==='river'||mode==='local')local(sport,Infinity,mode);
    else if(immediate&&active)interlude({manual:true});
    else local(sport,5500,'intro');
    sync();library.refresh();
  }
  // The ticket is a camera move, not a new player. Preserve both the
  // decoder and the current frame on the way back to the seats. Explicit
  // single-channel choices resume as soon as the camera has settled.
  function setOpening(show){
    if(show===opening)return;
    opening=show;openingSound=false;
    if(!ready())return;
    video.muted=true;
    if(show||mode==='river'||sports.includes(mode))return restart();
    const sport=sports[Math.floor(video.currentTime/8)%3]||first;
    phase={kind:mode==='local'?'local':'intro',sport};
    switchedAt=clock();
    due=switchedAt+(mode==='local'?Infinity:5500);
    localLabel(sport,video.currentTime);
    signature();sync();library.refresh();
  }
  function sound(on){
    if(!opening||!ready())return;
    openingSound=on;
    video.muted=!on;
    if(on&&held){held=playbackChoice=false;sync();}
    else if(on&&video.paused)playBase();
  }
  function theme(name){
    if(first===name||!sports.includes(name))return;
    first=name;
    if(ready()&&(mode==='auto'||mode==='local'))restart(false);
  }
  function setMode(name){
    if(!modes.includes(name)||!ready())return;
    mode=name;save('reel.mode.v1',mode);
    playbackChoice=held=false;
    restart(false);
  }
  function previews(on){
    trailers=on;save('reel.trailers.v1',on?'on':'off');
    if(!on&&phase?.game)local(first,1250,'fallback');
    if(on)turn=0;
    sync();library.refresh();
  }
  function chooseGame(game){
    if(!stillValid(game)||!allowedGame(game,mode))return;
    playbackChoice=held=false;offlineUntil=0;sync();interlude({game,manual:true});
  }
  function pick(item){
    playbackChoice=held=false;offlineUntil=0;sync();
    cursor=(list.indexOf(item)+1)%list.length;
    interlude({item,manual:true});
  }
  function skip(){
    if(!ready()||mode==='river')return;
    playbackChoice=held=false;sync();offlineUntil=0;
    if(mode==='local'||offline()){
      const index=Math.floor(video.currentTime/8);
      local(sports[(index+1)%3],mode==='local'?Infinity:7950,mode==='local'?'local':'fallback');
    }else if(phase?.kind==='preview'&&job){
      removeTrailer();phase.kind='loading';due=clock();
      if(phase.game?.clip?.bvid!==phase.item?.bvid)phase.game=null;
      if(!take())status('即将播放 · '+phase.item.title,phase.item.sport);
    }else interlude({manual:true});
  }
  function retry(){
    if(!ready()||!video.error)return;
    playbackChoice=held=false;
    restart();
  }
  screen.addEventListener('film-error',()=>{if(ready()&&video.error)signature();});
  playButton.addEventListener('click',event=>{
    if(!ready())return;
    event.stopImmediatePropagation();
    if(video.dataset.reelState==='failed')return retry();
    // The system can pause a mobile player without using our controls.
    if(opening&&!held&&video.paused)return playBase();
    playbackChoice=held=!held;sync();
  },true);
  function start(){
    if(attached)leave();
    const item=media.film();
    if(!item?.source.lobby)return;
    video=item.node;attached=true;
    // Treat the OS setting as an initial preference, keeping a viewer's
    // explicit play/pause choice when they come back from their seat.
    held=playbackChoice??matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(held||document.hidden||parked)video.pause();
    restart();
  }
  function leave(){
    if(!attached)return;
    const resume=video&&video.isConnected&&phase?.kind==='film'&&!held;
    attached=false;active=false;board.enable(false);
    clearInterval(timer);reset();sourceEpoch++;
    if(video){
      delete video.dataset.reelState;delete video.dataset.reelPhase;
      if(resume)video.play().catch(()=>{});
    }
    video=null;phase=null;
  }
  function park(away){
    if(parked===away)return;
    parked=away;sync();
  }
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',()=>{if(attached)park(true);});
  window.addEventListener('pageshow',e=>{if(e.persisted)park(false);});
  window.addEventListener('offline',()=>{
    if(!opening&&active&&online(mode)){
      keepPending();local(phase?.sport||first,7900,'fallback');
    }
  });
  window.addEventListener('online',()=>{
    if(opening||!ready()||!online(mode))return;
    offlineUntil=0;turn=0;failures=0;
    if(phase?.kind==='fallback')due=clock()+1000;
  });
  el('reelLibrary').addEventListener('close',sync);
  el('reelOpen').addEventListener('click',()=>{sync();library.refresh();});
  screen.addEventListener('timeupdate',event=>{
    if(opening||!ready()||event.target!==video||!['local','intro','fallback'].includes(phase?.kind))return;
    const at=video.currentTime,sport=sports[Math.floor(at/8)%3];
    const title=at<previewStart.esports?'看台开场':headline[sport];
    if(sport&&nowLabel.textContent!==title){phase.sport=sport;localLabel(sport,at);}
  },true);
  new MutationObserver(()=>{
    if(!attached||ready())return;
    leave();
    if(!hub.hidden&&media.film()?.source.lobby)start();
  }).observe(screen,{childList:true});
  return {start,leave,theme,park,setOpening,sound,retry};
}
