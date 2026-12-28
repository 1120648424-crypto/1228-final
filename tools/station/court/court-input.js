import {matchClock} from './match-clock.mjs'
import {needsClear} from './hoops-half.mjs'
import {jumpType} from './hoops-air.mjs'
import {shotWindow,kickPreview} from './court-skills.mjs'

const arrows = ['arrowup','arrowdown','arrowleft','arrowright']
const basketball = {a:'jump',s:'pass',d:'shoot',f:'skill',e:'feint',q:'step'}
const football = {q:'skill',e:'pass',c:'dash',' ':'shoot'}
const keyHelp = {
  basketball:[['↑↓←→','移动'],['Shift','加速'],['D','投篮 / 上篮'],['S','传球 / 要球'],['E','假投 / 变向'],['Q','后撤步'],['A','封盖 / 篮板'],['F','抢断']],
  football:[['WASD / ↑↓←→','移动'],['Shift','加速'],['C','冲刺'],['E','传球 / 要球'],['Q','变向 / 抢断'],['空格','射门 / 扑救']]
}

export function attachControls(dialog,sport,selfId,getGame,send) {
  const ac=new AbortController(), sig={signal:ac.signal}
  const hoops=sport==='basketball'
  const moves=hoops ? basketball : football
  const movement=[...arrows,'shift','shiftleft','shiftright',...(!hoops?'wasd':'')]
  const down=new Set(),flash=new Map(),fingers=new Map()
  const keys=dialog.querySelector('#courtKeys')
  const gauge=dialog.querySelector('#courtGauge')
  const feedback=dialog.querySelector('#courtHint')
  const stick=dialog.querySelector('#courtStick')
  const buttons=dialog.querySelectorAll('button[data-move]')
  let keeperLabels=null
  let n=0,charging=false,chargeKey='',start=0,raf=0,hintTimer,shotSequence=0
  let stickX=0,stickZ=0,fullTimer,pointer=null,cx=0,cy=0,radius=35
  let dragOrigin=null,dragAim=null,lastInput=-Infinity,lastDirection='',restSent=false
  gauge.hidden=true

  const inactive=()=>matchClock.paused||getGame()?.waiting
  const shiftHeld=()=>down.has('shift')||down.has('shiftleft')||down.has('shiftright')
  function hint(msg) {
    if(!feedback||ac.signal.aborted||inactive())return
    feedback.textContent=msg
    clearTimeout(hintTimer)
    hintTimer=setTimeout(()=>feedback.textContent='',950)
  }
  function player(game){return game?.players.find(x=>x.id===selfId)}
  function steering(p){
    const held=(arrow,letter)=>Number(down.has(arrow)||(!hoops&&down.has(letter)))
    const sign=!hoops&&p.team===1?-1:1
    const x=held('arrowright','d')-held('arrowleft','a')+stickX
    const z=held('arrowdown','s')-held('arrowup','w')+stickZ
    const norm=Math.max(1,Math.hypot(x,z))
    return {dx:sign*(dragAim??(x/norm)),dz:sign*z/norm,
      sprint:shiftHeld()||Math.hypot(stickX,stickZ)>.92}
  }
  function emit(cmd,power=0,cancel=false,quick=false,periodic=false) {
    const g=getGame(),p=player(g)
    if(!p||ac.signal.aborted||g.waiting)return
    const owner=g.players[g.ball.owner]
    if(cmd!=='input'&&g.reset>0)return
    if(cmd==='pass'&&owner?.team!==p.team)return
    let {dx,dz,sprint}=steering(p)
    if(hoops){
      if(cmd==='shoot'&&(owner!==p||needsClear(g,p)))return
      if(cmd==='jump'){
        if(!jumpType(g,p))return
        if(p.energy<6){hint('体能不足');return}
      }
      if(cmd==='skill'){
        const source=owner??(g.ball.flight?.kind==='pass'?g.players[g.ball.flight.from]:null)
        if(!source||source.team===p.team)return
      }
      if(cmd==='feint'||cmd==='step'){
        if(owner!==p)return
        if(cmd==='feint')cmd=Math.abs(dx)>.12?'wrap':'pump'
        if(p.energy<({step:8,wrap:7,pump:2})[cmd]){hint('体能不足');return}
      }
      if(cmd!=='input'&&p.cool>g.time&&owner!==p)return
      if(cmd==='pass'&&owner!==p&&owner.id){hint('队友正在控球');return}
    }
    const flags=hoops?{controls:'arrows',gather:charging?'1':'0',...(quick?{quick:'1'}:{}),...(cancel?{cancel:'1'}:{}),
      ...(cmd==='input'?{}:{owner:g.ball.owner})}:
      (cmd==='input'?(cancel?{cancel:'1'}:{}):{owner:g.ball.owner})
    if(cmd==='input'){
      if(!hoops&&charging){dx=0;dz=0;sprint=false}
      // Always push changes immediately. Send one redundant stop, then let
      // the server's input timeout handle packet loss without idle requests.
      const now=performance.now(),signature=[dx,dz,sprint,charging].join('/')
      const idle=!sprint&&!dx&&!dz&&!charging
      if(periodic&&lastDirection===signature&&((idle&&restSent)||now-lastInput<110))return
      restSent=periodic&&lastDirection===signature&&idle
      lastDirection=signature
      lastInput=now
    }
    const result=send({cmd,...flags,dx:+dx.toFixed(4),dz:+dz.toFixed(4),
      sprint:sprint?'1':'0',n:++n,power:Math.round(power)})
    if(cmd!=='input'){
      const pending=shotSequence
      result?.then?.(status=>{
        if(ac.signal.aborted||pending!==shotSequence)return
        if(status===409&&cmd!=='jump')hint('稍等动作完成')
        // A successful pass can beat its first authoritative snapshot.
        if(status===204&&cmd==='pass'&&charging)cancelCharge()
      },()=>{if(pending===shotSequence)hint('连接中断')})
    }
  }
  function press(cmd,key) {
    const g=getGame(),p=player(g)
    if(!p||g.reset>0)return
    if(hoops&&charging&&['pass','feint','step'].includes(cmd))cancelCharge()
    if(!hoops&&cmd==='shoot'&&p.role==='keeper'&&g.ball.owner===p.slot){emit('pass');return}
    if(cmd==='shoot'&&g.ball.owner===p.slot){
      if(needsClear(g,p)||charging)return
      clearTimeout(fullTimer)
      charging=true
      shotSequence++
      chargeKey=key
      start=performance.now()
      emit('input')
      raf=requestAnimationFrame(tick)
    }else emit(cmd)
  }
  function stopGauge(){
    charging=false
    chargeKey=''
    cancelAnimationFrame(raf)
    gauge.hidden=true
    dragAim=dragOrigin=null
  }
  function cancelCharge(){stopGauge();emit('input',0,true)}
  function power(){
    return Math.min(100,(performance.now()-start)/(hoops?9.5:8.5))
  }
  function release(key){
    if(!charging||key!==chargeKey)return
    const amount=power(),aim=dragAim
    stopGauge()
    const g=getGame(),p=player(g)
    if(!p||g.ball.owner!==p.slot||g.reset>0||needsClear(g,p))return
    if(amount===100){
      gauge.hidden=false
      gauge.style.setProperty('--power','100%')
      if(gauge.dataset)gauge.dataset.green=String(hoops||gauge.dataset.far!=='true'&&gauge.dataset.post!=='true')
      fullTimer=setTimeout(()=>{gauge.hidden=true},180)
    }
    dragAim=aim
    emit('shoot',hoops?Math.floor(amount):amount,false,hoops&&performance.now()-start<200)
    dragAim=null
    if(!hoops&&(stickX||stickZ||down.size>0))emit('input')
  }
  function tick(){
    const g=getGame(),p=player(g)
    if(!charging||!p||g.ball.owner!==p.slot||g.reset>0||needsClear(g,p)){stopGauge();return}
    const win=shotWindow(g,p)
    const value=power()
    gauge.hidden=hoops&&performance.now()-start<150
    if(gauge.dataset){
      const state=hoops?'':kickPreview(g,p,steering(p).dx,value,win).state
      gauge.dataset.green=String(state==='green')
      gauge.dataset.far=String(state==='far')
      gauge.dataset.post=String(state==='post')
    }
    const threshold=hoops?95:win.ideal-win.margin
    gauge.style.setProperty('--low',threshold+'%')
    gauge.style.setProperty('--range',(100-threshold)+'%')
    gauge.style.setProperty('--power',value+'%')
    if(value===100){release(chargeKey);return}
    raf=requestAnimationFrame(tick)
  }
  function keyName(e){
    if(e.code==='ShiftLeft'||e.code==='ShiftRight')return e.code.toLowerCase()
    if(e.code?.startsWith('Key'))return e.code.slice(3).toLowerCase()
    if(e.code?.startsWith('Arrow'))return e.code.toLowerCase()
    return e.code==='Space'?' ':e.key?.toLowerCase()
  }
  document.addEventListener('keydown',e=>{
    const k=keyName(e)
    if(e.ctrlKey||e.metaKey||e.altKey||(!movement.includes(k)&&!Object.hasOwn(moves,k)))return
    e.preventDefault()
    if(inactive()||e.repeat||down.has(k))return
    down.add(k)
    if(movement.includes(k))emit('input')
    else {flash.set(k,performance.now()+135);press(moves[k],k)}
    showKeys()
  },sig)
  document.addEventListener('keyup',e=>{
    const k=keyName(e)
    if(!down.delete(k))return
    e.preventDefault()
    if(movement.includes(k))emit('input')
    else release(k)
    showKeys()
  },sig)
  function aim(e){
    const x=e.clientX-cx,z=e.clientY-cy
    const distance=Math.hypot(x,z),dead=radius*.105
    const strength=distance>dead?Math.min(1,(distance-dead)/(radius-dead))/distance:0
    stickX=x*strength;stickZ=z*strength
    const dot=stick.querySelector('i')
    if(dot)dot.style.transform='translate('+stickX*radius+'px,'+stickZ*radius+'px)'
  }
  function resetStick(){
    pointer=null
    stickX=stickZ=0
    const dot=stick?.querySelector('i')
    if(dot)dot.style.transform=''
  }
  function clearPointers(){
    const id=pointer
    resetStick()
    if(id!==null&&stick.hasPointerCapture?.(id))stick.releasePointerCapture(id)
    for(const [btn,id] of fingers){
      fingers.delete(btn)
      btn.classList?.remove('held')
      if(btn.hasPointerCapture?.(id))btn.releasePointerCapture(id)
    }
  }
  // A room can return to the lobby while a shot or a pass is pending.
  // Discard those controls without resetting the server's input sequence.
  function reset(){
    shotSequence++
    down.clear()
    flash.clear()
    clearPointers()
    clearTimeout(hintTimer)
    clearTimeout(fullTimer)
    if(feedback)feedback.textContent=''
    stopGauge()
    showKeys()
  }
  function releaseAll(){reset();emit('input',0,true)}
  // Some phones keep both captured pointers through a rotation. Their
  // screen coordinates no longer refer to the same controls. Ignore minor
  // browser-bar resizes and preserve a charge started from the keyboard.
  function rotate(){
    if(pointer===null&&!fingers.size)return
    clearPointers()
    if(charging&&chargeKey!=='touch-shoot')emit('input')
    else cancelCharge()
  }
  let landscape=window.innerWidth>window.innerHeight
  window.addEventListener('resize',()=>{
    const next=window.innerWidth>window.innerHeight
    if(landscape!==next)rotate()
    landscape=next
  },sig)
  window.addEventListener('orientationchange',rotate,sig)
  window.screen?.orientation?.addEventListener?.('change',rotate,sig)
  const unsubscribe=matchClock.listen(held=>{if(held)releaseAll()})
  window.addEventListener('blur',releaseAll,sig)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseAll()},sig)
  stick?.addEventListener('pointerdown',e=>{
    if(inactive()||pointer!==null)return
    pointer=e.pointerId
    stick.setPointerCapture(pointer)
    const r=stick.getBoundingClientRect()
    cx=r.left+r.width/2;cy=r.top+r.height/2
    radius=Math.max(22,Math.min(r.width,r.height)*.34)
    aim(e);emit('input')
  },sig)
  stick?.addEventListener('pointermove',e=>{if(e.pointerId===pointer)aim(e)},sig)
  for(const type of ['pointerup','pointercancel','lostpointercapture'])stick?.addEventListener(type,e=>{
    if(e.pointerId===pointer){resetStick();emit('input')}
  },sig)
  for(const btn of buttons){
    const cmd=btn.dataset.move
    btn.hidden=hoops?cmd==='dash':cmd==='jump'
    if(btn.hidden)continue
    btn.addEventListener('pointerdown',e=>{
      if(inactive()||fingers.has(btn))return
      fingers.set(btn,e.pointerId)
      btn.classList?.add('held')
      btn.setPointerCapture(e.pointerId)
      const g=getGame(),own=hoops&&player(g)?.slot===g?.ball.owner
      const action=own&&cmd==='skill'?'feint':own&&cmd==='jump'?'step':cmd
      press(action,'touch-'+cmd)
      if(!hoops&&cmd==='shoot'&&chargeKey==='touch-shoot'&&charging)dragOrigin=e.clientX
    },sig)
    if(!hoops&&cmd==='shoot')btn.addEventListener('pointermove',e=>{
      if(e.pointerId!==fingers.get(btn)||dragOrigin==null||!charging)return
      const delta=e.clientX-dragOrigin
      if(dragAim!==null||Math.abs(delta)>6)dragAim=Math.max(-1,Math.min(1,delta/58))
    },sig)
    for(const type of ['pointerup','pointercancel','lostpointercapture'])btn.addEventListener(type,e=>{
      if(e.pointerId!==fingers.get(btn))return
      fingers.delete(btn)
      btn.classList?.remove('held')
      if(type==='pointerup')release('touch-'+cmd)
      else if(charging&&chargeKey==='touch-'+cmd)cancelCharge()
    },sig)
  }

  if(keys)keys.innerHTML=keyHelp[sport].map(([key,label])=>'<span><kbd>'+key+'</kbd>'+label+'</span>').join('')
  const labels=keys?.querySelectorAll?.('kbd')
  function showKeys(){
    labels?.forEach((el,i)=>{
      const k=el.textContent==='空格'?' ':el.textContent.toLowerCase()
      el.classList.toggle('pressed',i===0?arrows.some(a=>down.has(a))||(!hoops&&[...'wasd'].some(a=>down.has(a))):k==='shift'?shiftHeld():down.has(k)||performance.now()<flash.get(k))
    })
  }
  function updateBtns(){
    const g=getGame(),p=player(g)
    if(!p)return
    const mine=g.ball.owner===p.slot,keeper=p.role==='keeper'
    if(!hoops&&keeper&&labels&&keeperLabels!==mine){
      keeperLabels=mine
      if(labels[4])labels[4].parentElement.lastChild.textContent=mine?'快发':'飞扑'
      if(labels[5])labels[5].parentElement.lastChild.textContent=mine?'出球':'扑救'
    }
    const names=hoops?{shoot:needsClear(g,p)?'先出线':'投篮',pass:mine?'传球':'要球',
      skill:mine?(Math.abs(steering(p).dx)>.12?'变向':'假投'):'抢断',
      jump:mine?'后撤':jumpType(g,p)==='rebound'?'篮板':'封盖'}:
      {shoot:mine?(keeper?'出球':'射门'):keeper?'扑救':'抢断',pass:mine?'传球':'要球',skill:mine?(keeper?'快发':'变向'):keeper?'飞扑':'抢断',dash:'冲刺'}
    buttons.forEach(b=>{
      const label=names[b.dataset.move]||''
      if(b.textContent!==label)b.textContent=label
    })
  }
  updateBtns()
  const timer=setInterval(()=>{if(inactive())return;emit('input',0,false,false,true);showKeys();updateBtns()},40)
  function detach(){
    unsubscribe()
    clearInterval(timer)
    ac.abort()
    reset()
  }
  detach.reset=reset
  detach.intent=p=>({...steering(p),charging,power:charging?power():0,touch:chargeKey==='touch-shoot'})
  return detach
}
