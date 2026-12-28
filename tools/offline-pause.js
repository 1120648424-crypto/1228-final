import {matchClock} from './match-clock.mjs'

// This module is only mounted by the self-contained file. One modal owns
// keyboard focus and hides the controls under it, including captured touches.
const el=id=>document.getElementById(id)
const guides={
 basketball:['半场篮球','先得 11 分 · 每回合 24 秒',[
  ['持球','方向键移动，Shift 加速，S 传球或要球。','推满摇杆加速，点传球或要球。'],
  ['突破','E 假投，左右加 E 变向，Q 后撤。','点假投骗起防守，横推摇杆配合变向，也可以点后撤。'],
  ['投篮','点 D 快投，长按蓄满出手。冲到篮下可扣篮。','点投篮快投，长按蓄满出手。冲到篮下可扣篮。'],
  ['防守','F 抢断，A 封盖或抢篮板。换球权先出黄线。','点抢断，盯住落点点篮板。换球权先出黄线。']]],
 football:['三人足球','先进 3 球 · 可选门将',[
  ['跑位','方向键或 WASD 移动，Shift 加速，C 冲刺。','摇杆推满加速，再点冲刺甩开防守。'],
  ['配合','E 传球或要球，传球后斜插接应。Q 变向或抢断。','点传球后斜插接应。变向和抢断随球权切换。'],
  ['射门','按住空格，用左右方向瞄准，绿区松开。','按住射门，左右滑动瞄准，绿区松手。'],
  ['守门','方向加空格侧扑。E 定向出球，Q 快发，限时 8 秒。','横推摇杆点扑救。拿稳后 8 秒内点出球或快发。']]],
 esports:['八角笼','单人陪练 · 三档难度',[
  ['进攻','J 快拳命中后，接 K 重击。','快拳命中后，等重击亮起再接一拳。'],
  ['防守','按 L 闪避，按空格或 I 格挡。','留够体力，点闪避或格挡。'],
  ['反击','重击进入绿区时按空格，挡住后接 J。','重击进入绿区时点格挡，挡住后点快拳。'],
  ['回合','击倒陪练后自动再战。自己倒地 4 秒后按 R。','击倒陪练自动再战。倒地 4 秒后点重新加入。']]],
 shoot:['投篮练习','盯住侧风 · 瞄准篮圈',[
  ['瞄准','左右键修正侧风，把准星对准篮圈。','左右拖动篮球，抵消侧风。'],
  ['蓄力','长按 G，在绿区松手。','按住篮球，进入绿区后松手。']]],
 kick:['点球练习','观察门将 · 瞄准靶区',[
  ['瞄准','左右键对准靶区，避开门将。','左右拖动足球，瞄准靶区并避开门将。'],
  ['蓄力','长按 F，在绿区松手。','按住足球，进入绿区后松手。']]]
}

export function mountMatchPause(){
 const dialog=document.createElement('dialog')
 dialog.id='soloBreak'
 dialog.setAttribute('aria-labelledby','soloBreakTitle')
 dialog.innerHTML='<div class="soloBreakHead"><span><i></i> 已暂停</span><small></small></div>'+
   '<h2 id="soloBreakTitle"></h2><div class="soloBreakTips"></div>'+
   '<div class="soloBreakFoot"><button id="soloLeave" type="button">退出本场</button>'+
   '<button id="soloResume" type="button" autofocus>继续比赛 <kbd>P</kbd></button></div>'
 document.body.append(dialog)

 function current(){
  const court=el('liveCourt')
  if(court?.open&&!el('courtPlay').hidden)return court.dataset.sport
  const bar=el('matchOverlay')
  if(!bar.hidden&&document.body.classList.contains('playing')){
   return {esports:'esports',football:'kick',basketball:'shoot'}[bar.dataset.theme]
  }
 }
 function pause(){
  const sport=current()
  if(!sport||dialog.open||document.querySelector('dialog[open]:not(#liveCourt)'))return false
  const [title,subtitle,tips]=guides[sport]
  const mobile=matchMedia('(pointer:coarse)').matches
  dialog.dataset.sport=sport
  el('soloBreakTitle').textContent=title
  dialog.querySelector('small').textContent=subtitle
  dialog.querySelector('.soloBreakTips').innerHTML=tips.map(([label,desktop,touch])=>
     '<p><b>'+label+'</b>'+ (mobile?touch:desktop)+'</p>').join('')
  dialog.showModal()
  matchClock.setPaused(true)
  return true
 }
 function resume(){
  if(!dialog.open)return
  dialog.close()
  matchClock.setPaused(false)
  if(el('liveCourt')?.open)el('courtCanvas').focus({preventScroll:true})
  else document.activeElement?.blur?.()
 }
 function install(root,id){
  if(!root||el(id))return
  const btn=document.createElement('button')
  btn.className='soloPause'
  btn.id=id
  btn.type='button'
  btn.title='暂停比赛 (P)'
  btn.setAttribute('aria-label','暂停比赛')
  btn.setAttribute('aria-keyshortcuts','P')
  btn.innerHTML='<svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="4" y="3" width="4" height="14" rx="1"/><rect x="12" y="3" width="4" height="14" rx="1"/></svg>'
  btn.onclick=pause
  root.append(btn)
 }
 install(el('matchOverlay'),'soloMatchPause')
 document.addEventListener('courtvisibility',()=>install(el('courtPlay'),'soloCourtPause'))
 el('soloResume').onclick=resume
 el('soloLeave').onclick=()=>{
  const exit=el('liveCourt')?.open?'courtExit':'gameReturn'
  resume()
  el(exit).click()
 }
 dialog.addEventListener('cancel',e=>{e.preventDefault();resume()})
 dialog.addEventListener('close',()=>{if(!dialog.open)matchClock.setPaused(false)})
 document.addEventListener('keydown',e=>{
  if(e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return
  const key=e.code==='KeyP'
  if(dialog.open){
   e.stopImmediatePropagation()
   if(['Tab','Enter','Space'].includes(e.code))return
   e.preventDefault()
   if((key||e.key==='Escape')&&!e.repeat)resume()
  }else if(key&&!e.repeat&&!e.target.closest?.('input,textarea,select,[contenteditable]')&&pause()){
   e.stopImmediatePropagation()
   e.preventDefault()
  }
 },true)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
}
