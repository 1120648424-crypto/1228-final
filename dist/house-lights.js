// The light falls only on the 3D auditorium. Keep the DOM movie, guest
// controls, sound levels, camera, and captions unchanged.
const el=id=>document.getElementById(id);
export function houseLights({arena,notify}){
  const body=document.body,toolbar=el('dimStand'),menu=el('modeMenu'),shield=el('wakeStand');
  let dim=false,timer=0;
  const busy=()=>document.querySelector('dialog[open],:popover-open,aside:not([hidden])');
  const valid=()=>dim&&arena&&el('home').hidden&&!document.hidden&&
    !body.matches('.playing,.watch-focus,.seat-cinema')&&!document.querySelector('#liveCourt[open]');
  const sitting=()=>valid()&&!!arena.state().seatedSeat&&!arena.state().transitioning;
  function lull(){
    if(!sitting()||busy()||document.querySelector('#walking :active,#standTransport :active'))return;
    if(document.querySelector('button:focus-visible,input:focus-visible,select:focus-visible'))return;
    body.classList.add('dim-quiet');
    shield.hidden=false;
  }
  function wake(){
    clearTimeout(timer);
    body.classList.remove('dim-quiet');
    shield.hidden=true;
    if(sitting())timer=setTimeout(lull,3300);
  }
  function set(value){
    dim=!!value;
    body.classList.toggle('dim-hall',dim);
    for(const b of [menu,toolbar]){
      b.setAttribute('aria-pressed',String(dim));
      b.title=(dim?'打开厅灯':'暗场观赛')+' · L';
    }
    menu.querySelector('span').textContent=dim?'打开厅灯':'暗场观赛';
    wake();
    if(dim)notify('已调暗厅灯 · 移动鼠标或轻触屏幕显示工具栏');
  }
  function onWake(e){
    if(!dim)return;
    if(e.type==='pointermove'&&e.pointerType==='touch')return;
    if(e.target===shield&&e.type==='pointerdown')return;
    wake();
  }
  function toggle(){if(arena&&el('home').hidden)set(!dim);}
  menu.onclick=toolbar.onclick=toggle;
  shield.onclick=wake;
  for(const event of ['pointermove','pointerdown','pointerup','focusin','visibilitychange','close','toggle']){
    document.addEventListener(event,onWake,{capture:true,passive:true});
  }
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||!arena||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||
       !el('home').hidden||body.matches('.playing,.watch-focus')||busy()||
       e.target?.closest?.('input,textarea,select,[contenteditable]'))return;
    if(dim)wake();
    if(!e.repeat&&(e.code==='KeyL'||(dim&&e.key==='Escape'))){
      e.preventDefault();toggle();
    }
  });
  new MutationObserver(()=>{if(dim)wake();}).observe(el('walkToggle'),{attributes:true,attributeFilter:['data-seat','disabled']});
  let previous='';
  new MutationObserver(()=>{
    const state=body.classList.contains('playing')+':'+body.classList.contains('watch-focus');
    if(previous!==state){previous=state;if(dim)wake();}
  }).observe(body,{attributes:true,attributeFilter:['class']});
  document.addEventListener('courtvisibility',()=>{if(dim)wake();});
  return {leave:()=>{if(dim)set(false);}};
}
