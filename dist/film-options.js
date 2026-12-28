import {parseFilmTime,validRate} from './film-time.mjs';
import {clockText} from './stand-collection.js';

const el=id=>document.getElementById(id);
const rates=[...document.querySelectorAll('#filmTools button[data-rate]')];
export function playbackOptions({node,remote,seek,room,notify}){
  const dialog=el('filmTools'),target=el('seekTarget'),error=el('seekError');
  const timer=el('elapsedFilm'),menu=el('filmMenu');
  let opened,timestamp='';
  const available=v=>v&&Number.isFinite(v.duration)&&v.duration>0;
  function ready(){
    if(opened&&opened===node()&&available(opened)&&!remote())return true;
    dialog.close();
    return false;
  }
  function paint(){
    if(!ready())return;
    const v=opened;
    const current=clockText(v.currentTime),end=clockText(v.duration);
    if(el('filmAt').textContent!==current)el('filmAt').textContent=current;
    el('filmEnd').textContent=end;
    el('speedValue').textContent=Number(v.playbackRate.toFixed(2))+'×';
    for(const b of rates)b.setAttribute('aria-pressed',String(Number(b.dataset.rate)===v.playbackRate));
    el('speedNote').textContent=room()?'房间里的好友会跟随播放位置和速度。':'本次调整只影响当前视频。';
  }
  function clock(){
    const v=node();
    menu.hidden=!v||remote();
    timer.disabled=menu.disabled=remote()||!available(v);
    if(!v){timestamp='';if(dialog.open)dialog.close();return;}
    const at=clockText(v.currentTime),end=available(v)?clockText(v.duration):'--:--';
    const message=at+' / '+end;
    const id=[message,v.playbackRate,remote()].join('|');
    if(timestamp!==id){
      timestamp=id;
      const rate=v.playbackRate!==1?' · '+Number(v.playbackRate.toFixed(2))+'×':'';
      timer.dataset.length=v.duration>=3600?'long':'short';
      el('filmCurrent').textContent=at;
      el('filmTotal').textContent=' / '+end;
      const hint=message+rate+(remote()?' · 跟随房主':' · 跳转和倍速');
      timer.title=hint;timer.setAttribute('aria-label',hint);
      el('seekFilm').setAttribute('aria-valuetext',message+rate);
    }
    if(dialog.open)paint();
  }
  timer.onclick=menu.onclick=()=>{
    const v=node();
    if(remote()||!available(v))return;
    opened=v;
    target.value='';
    target.placeholder=v.duration>=3600?'1:20:30':'12:34';
    target.removeAttribute('aria-invalid');
    error.hidden=true;
    paint();
    dialog.showModal();
  };
  dialog.addEventListener('close',()=>{
    opened=null;
    if(document.activeElement===document.body&&timer.getClientRects().length&&!timer.disabled)timer.focus({preventScroll:true});
  });
  target.oninput=()=>{
    error.hidden=true;target.removeAttribute('aria-invalid');
  };
  el('preciseSeek').onsubmit=e=>{
    e.preventDefault();
    if(!ready())return;
    const time=parseFilmTime(target.value);
    if(time===null||time>opened.duration){
      error.textContent=time===null?'请填入秒数或时间，例如 3:25。':'已超出片长，请输入 '+clockText(opened.duration)+' 以内的时间。';
      error.hidden=false;target.setAttribute('aria-invalid','true');
      target.focus();target.select();return;
    }
    seek(time);dialog.close();
  };
  for(const b of rates)b.onclick=()=>{
    const speed=Number(b.dataset.rate);
    if(!ready()||!validRate(speed))return;
    try{opened.playbackRate=speed;paint();}
    catch{notify('此浏览器不支持这个速度。');}
  };
  return clock;
}

