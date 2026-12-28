import {moves} from './minigame-rules.mjs'
import {defence,parryWindow,knockoutBreak} from './cage-tactics.mjs'

const text=(node,value)=>{if(node.textContent!==value)node.textContent=value}
const legend={
 punch:['快拳','J','M2 8h7m-5 4h5m-7 4h7m3-10 9 6-9 6z'],
 heavy:['重击','K','M14 2 5 14h6l-1 8 9-13h-6z'],
 dodge:['闪避','L','M4 7h13l-4-4m7 14H7l4 4M4 7l4 4m12 6-4-4'],
 guard:['格挡','空格','M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8 12l3 3 5-6']
}

// The server owns the result. The marker previews its contact time only.
export function mountCageHud(el){
 const pad=el('hudFight'),hud=el('gameHud'),board=el('fightBoard')
 const cue=el('matchCue'),round=board.querySelector('strong')
 const coarse=matchMedia('(pointer:coarse)')
 for(const panel of [pad,el('gameFight')]){
  const button=document.createElement('button')
  button.type='button'
  button.dataset.gameCommand='guard'
  button.textContent='格挡 空格'
  button.hidden=true
  panel.querySelector('[data-game-command=dodge]').after(button)
 }
 el('gameFight').querySelector('p').textContent='J 快拳命中接 K 重击。L 闪避，空格或 I 格挡。重击进度到达绿区时格挡可无伤反击。多人按 Q 换目标。倒地 4 秒后可重新加入。'
 const actions=[]
 for(const [key,[label,shortcut,path]] of Object.entries(legend)){
  const button=pad.querySelector('[data-game-command='+key+']')
  button.classList.add('cage-action')
  button.title=label+' · 消耗 '+moves[key].cost+' 体力'
  button.setAttribute('aria-keyshortcuts',key==='guard'?'Space I':shortcut)
  button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg><span>'+label+'</span><kbd>'+shortcut+'</kbd>'
  actions.push({button,key})
 }
 const recap=document.createElement('div')
 recap.className='cage-recap'
 recap.hidden=true
 pad.before(recap)
 let hint='',lastTarget
 function reset(){
  if(hud.dataset.combat)el('gameFeedback').removeAttribute('aria-live')
  delete hud.dataset.combat
  delete cue.dataset.timed
  delete cue.dataset.parry
  delete board.dataset.round
  recap.hidden=true
  text(round,'VS')
  lastTarget=undefined
  hint=''
 }
 function update(game,p,now,target,energy,hit,threat,arena){
  if(target?.id!==lastTarget){
   lastTarget=target?.id
   arena?.gameInput?.({target:lastTarget})
  }
  const spar=game.sparring
  const soloKO=spar&&game.bot&&!game.bot.hp
  const state=!p.hp?'down':soloKO?'won':'live'
  if(hud.dataset.combat!==state){
   hud.dataset.combat=state
   // The changing stamina number must not interrupt the spoken hit cue.
   el('gameFeedback').setAttribute('aria-live','off')
  }
  text(round,spar?'R'+spar.round:'VS')
  if(spar){
   const level='Lv.'+spar.level
   if(board.dataset.round!==level)board.dataset.round=level
  }else delete board.dataset.round
  const stats=p.stats
  const hideRecap=state==='live'||!stats
  if(recap.hidden!==hideRecap)recap.hidden=hideRecap
  if(!recap.hidden)text(recap,'命中 '+stats.landed+'/'+stats.thrown+'　防守 '+(stats.blocks+stats.dodges)+'　反击 '+stats.counters)
  const incoming=threat?.attack
  const left=incoming?.at-now
  const timed=left>0&&p.hp>0&&state==='live'
  if(timed){
   const span=Math.max(1,incoming.at-threat.last)
   if(!cue.dataset.timed)cue.dataset.timed='true'
   cue.style.setProperty('--parry',Math.min(100,parryWindow*100/span)+'%')
   cue.style.setProperty('--progress',Math.min(100,Math.max(0,100-left*100/span))+'%')
  }else if(cue.dataset.timed)delete cue.dataset.timed
  const precise=timed&&left<=parryWindow&&p.readyAt<=now&&energy>=moves.guard.cost
  if(precise&&!cue.dataset.parry)cue.dataset.parry='true'
  else if(!precise&&cue.dataset.parry)delete cue.dataset.parry
  const follow=p.comboUntil>now&&target?.id===p.comboTarget
  const counter=p.counterUntil>now&&target?.id===p.counterTarget
  const canMove=now>=p.readyAt
  for(const {button,key} of actions){
   const spent=energy<moves[key].cost
   const current=key===p.move&&!canMove
   button.classList.toggle('swinging',current)
   if(current)button.style.setProperty('--recover',(p.readyAt-now)/Math.max(1,p.readyAt-p.last))
   button.classList.toggle('tired',spent)
   button.classList.toggle('ready',!spent&&canMove&&(
    key==='guard'&&precise||key==='punch'&&counter||key==='heavy'&&follow&&!counter&&!timed))
  }
  const phone=coarse.matches
  const guard=phone?'点格挡':'按空格'
  const dodge=phone?'点闪避':'按 L 闪避'
  const prefix=spar?'陪练 Lv.'+spar.level+'  ·  ':''
  const info=prefix+'体力 '+Math.floor(energy)
  hint=info+'  ·  '+(phone?'快拳接重击':'J 快拳接 K 重击')
  if(!p.hp){
   const seconds=Math.ceil((p.koAt+knockoutBreak-now)/1000)
   hint=seconds>0?'倒地后稍作休整':phone?'点击重新加入':'按 R 重新加入'
   return [seconds>0?'倒地 · '+seconds+' 秒':'可以重新上场','bad']
  }
  if(!target){
   if(soloKO){
    hint='最佳连击 '+(stats?.best||0)+'  ·  精准格挡 '+(stats?.parries||0)
    return ['KO · '+Math.max(1,Math.ceil((game.bot.next-now)/1000))+' 秒后进入第 '+(spar.round+1)+' 回合','good']
   }
   hint='等待对手重新上场'
   return ['KO · 等待对手','good']
  }
  if(timed){
   const response=defence(p,incoming.at)
   hint=info+'  ·  绿区格挡可反击'
   if(response==='dodge')return ['闪避中','good']
   if(response)return [response==='parry'?'拦截中':'已架起防守','good']
   const wind=incoming.type==='heavy'?'重击来袭':'快拳来袭'
   if(!canMove&&p.readyAt>incoming.at)return [wind+' · 收招中','warn']
   if(energy<moves.guard.cost)return [wind+' · 体力不足','warn']
   if(precise)return [wind+' · '+guard,'good']
   return [wind+' · '+(energy>=moves.dodge.cost&&left<=(game.bot?760:455)?dodge:'看准绿区'),'warn']
  }
  if(counter){
   hint=info+'  ·  '+(phone?'点快拳反击':'J 或 K 反击')
   return [hit?.parried?'精准格挡 · 出拳反击':'闪避成功 · 出拳反击','good']
  }
  if(hit&&now-hit.at<(follow?275:585)&&(hit.actor===p.id||hit.target===p.id)){
   const mine=hit.actor===p.id
   if(hit.dodged)return [mine?'对手闪开了':'闪避成功',mine?'warn':'good']
   if(hit.blocked){
    const result=hit.parried?mine?'被弹开':'精准格挡':mine?'对手格挡':'格挡成功'
    return [result+(hit.damage?'  −'+hit.damage:''),mine?'warn':'good']
   }
   const label=hit.ko?'KO':hit.counter?'反击':hit.combo?'连击':mine?'命中':'受击'
   return [label+'  −'+hit.damage,mine?'good':'bad']
  }
  if(p.guardUntil>now)return ['格挡中']
  if(p.dodgeUntil>now)return ['闪避中']
  if(p.attack)return [p.attack.type==='heavy'?'重击蓄力':'快拳']
  if(follow&&canMove&&energy>=moves.heavy.cost)return [phone?'接重击':'按 K 接重击','good']
  if(target.guardUntil>now)return ['对手格挡中','warn']
  if(target.dodgeUntil>now)return ['对手正在闪避','warn']
  if(energy<moves.punch.cost)return ['体力恢复中']
  if(stats?.chain>1&&now-stats.landedAt<1500)return [stats.chain+' 连击','good']
  return ['']
 }
 return {update,reset,hint:()=>hint}
}
