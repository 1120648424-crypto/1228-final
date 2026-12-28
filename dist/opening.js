// One screen, two distances. Keep the form in layout (for camera fitting)
// but remove it from pointer and keyboard navigation until the seat reveal.
const byId=id=>document.getElementById(id);
export function mountOpening({arena,reel,media,onToggle}){
  const home=byId('home'),gate=byId('standOpening');
  const ticket=byId('enterStand'),audio=byId('entryAudio'),toggle=byId('entryPlay');
  const retry=byId('entryRetry');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const wings=[...home.querySelectorAll('.landing,.foyer,#standPickView,#homeTools')];
  const open=()=>home.hasAttribute('data-entry');
  const source=()=>{
    const film=media.film();
    return film?.source.lobby?film.node:null;
  };
  const progress=gate.querySelector('.entry-meter i');
  // This reverse angle has the keeper at the right goalpost. Pan only
  // the opening camera on a phone, never the room screen or its media.
  function followKeeper(needed){
    if(needed===home.hasAttribute('data-keeper'))return;
    home.toggleAttribute('data-keeper',needed);
    arena?.setOpeningFocus(needed ? .156 : 0);
  }
  let travel,settle,restoreVolume,clock=0;
  const hideControls=hidden=>{
    for(const group of wings)group.inert=hidden;
    byId('stage').inert=hidden;
    gate.inert=!hidden;
  };
  function refresh(){
    if(!open())return;
    const movie=source();
    const available=!!movie&&!movie.error;
    const paused=!available||movie.dataset.reelState==='paused'||movie.paused;
    const on=available&&!movie.muted&&movie.volume>0;
    toggle.disabled=audio.disabled=!available;
    toggle.hidden=audio.hidden=!available;
    retry.hidden=available;
    const label=paused?'播放开场片':'暂停开场片';
    toggle.title=label;
    toggle.setAttribute('aria-label',label);
    toggle.toggleAttribute('data-paused',paused);
    audio.setAttribute('aria-pressed',String(on));
    const soundLabel=on?'关闭声音':'开启声音';
    audio.querySelector('span').textContent=audio.title=soundLabel;
    audio.setAttribute('aria-label',soundLabel);
    gate.toggleAttribute('data-moving',available&&movie.readyState>=2);
  }
  function meter(){
    if(!open()||document.hidden)return;
    const movie=source();
    const time=movie?.currentTime||0;
    followKeeper(time>=21&&time<22);
    const amount=movie?.duration?time/movie.duration:0;
    progress.style.transform='scaleX('+amount+')';
    if(movie&&!movie.error&&!movie.paused)clock=requestAnimationFrame(meter);
  }
  function sync(){
    cancelAnimationFrame(clock);
    refresh();meter();
  }
  function finish(keyboard=false,animate=false){
    if(!open())return;
    cancelAnimationFrame(travel);cancelAnimationFrame(clock);
    travel=undefined;
    restoreVolume?.();restoreVolume=undefined;
    const movie=source();
    if(movie)movie.muted=true;
    followKeeper(false);
    arena?.setArrival(1);
    delete home.dataset.entry;delete home.dataset.travel;
    hideControls(false);
    reel.setOpening(false);
    // A room link hides the lobby later in this same task.
    queueMicrotask(onToggle);
    if(animate){
      home.dataset.arrived='';
      settle=setTimeout(()=>{delete home.dataset.arrived;},410);
    }
    if(keyboard)byId('tunePlatform').focus({preventScroll:true});
  }
  function admit(keyboard){
    if(!open()||travel!==undefined||home.hidden)return;
    if(!arena||motion.matches||document.hidden||!source()||source().error)return finish(keyboard);
    home.dataset.travel='';
    gate.inert=true;
    const start=performance.now();
    const movie=source(),level=movie.volume;
    // A tab switch or incoming invitation can finish the move early.
    restoreVolume=()=>{movie.muted=true;movie.volume=level;};
    function frame(now){
      const t=Math.min(1,Math.max(0,(now-start)/840));
      const portion=t*t*t*(t*(t*6-15)+10);
      arena.setArrival(portion);
      if(!movie.muted)movie.volume=level*(1-portion);
      if(t>=1||motion.matches){
        finish(keyboard,true);
      }else travel=requestAnimationFrame(frame);
    }
    travel=requestAnimationFrame(frame);
  }
  function show(){
    if(open()||home.hidden)return;
    clearTimeout(settle);delete home.dataset.arrived;
    home.dataset.entry='';
    hideControls(true);
    arena?.setArrival(0);
    reel.setOpening(true);
    onToggle();
    ticket.focus({preventScroll:true});
    sync();
  }
  function interrupt(){
    if(home.hasAttribute('data-travel'))finish();
    sync();
  }
  ticket.onclick=e=>admit(e.detail===0);
  retry.onclick=e=>{
    if(!open())return;
    reel.retry();sync();
    if(e.detail===0)ticket.focus({preventScroll:true});
  };
  toggle.onclick=()=>{byId('heroToggle').click();sync();};
  audio.onclick=()=>{reel.sound(audio.getAttribute('aria-pressed')!=='true');sync();};
  byId('showOpening').onclick=show;
  // Enter activates the only destination, without capturing keystrokes
  // intended for the audio and pause buttons or an input method.
  window.addEventListener('keydown',e=>{
    if(!open()||home.hidden||e.defaultPrevented||e.isComposing||e.repeat||
      e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.key!=='Enter')return;
    if(e.target===document.body||e.target===document.documentElement||e.target===ticket){
      e.preventDefault();admit(true);
    }
  });
  const screen=byId('screen');
  for(const type of ['playing','pause','loadeddata','volumechange','error','seeked']){
    screen.addEventListener(type,e=>{
      if(!open()||travel!==undefined||e.target!==source())return;
      if(type==='volumechange')refresh();else sync();
    },true);
  }
  screen.addEventListener('film-error',()=>queueMicrotask(sync));
  document.addEventListener('visibilitychange',interrupt);
  window.addEventListener('pagehide',interrupt);
  window.addEventListener('pageshow',sync);
  motion.addEventListener('change',interrupt);
  hideControls(open());
  ticket.disabled=false;
  return {sync,skip:()=>finish()};
}
