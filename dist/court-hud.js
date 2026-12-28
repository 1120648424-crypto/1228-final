import {matchClock} from './match-clock.mjs'
import {footballAim,passLead} from './football-motion.mjs'
import {footballOutlet,passingLane} from './football-tactics.mjs'
import {shotWindow,keeperCountdown} from './court-skills.mjs'
import {outsideArc} from './hoops-half.mjs'
import {courtAdvice} from './coach.js'

export const hudMarkup=`
  <button type="button" class="courtTop" title="本局数据  V" aria-label="查看本局数据" aria-expanded="false">
    <span id="courtScore"><span class="blue"><i>蓝队</i><b>0</b></span><span class="orange"><i>橙队</i><b>0</b></span></span>
    <span id="courtTime"></span>
    <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" stroke-width="3" fill="none" aria-hidden="true"><path d="M4 17V9m6 8V3m6 14v-6"/></svg>
    <span class="courtVitals"><svg width="10" height="13" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true"><path d="M5 0h4L6 5h4L2 14l2-6H0z"/></svg><span class="energyTrack"><i></i></span><span id="courtEnergy"></span><span id="courtState"></span></span>
  </button>
  <div class="courtAlerts">
    <div id="courtClear" role="status" hidden><strong></strong><span></span></div>
    <div id="courtNote"></div>
    <div id="courtReadout"></div>
  </div>
  <div id="courtHint" role="status"></div>
  <div id="courtGauge" hidden><i></i><b></b></div>
  <div id="courtAim" class="courtMarker" hidden aria-hidden="true"><i></i></div>
  <div id="courtOutlet" class="courtMarker" hidden aria-hidden="true"><b></b></div>
  <div id="courtLanding" class="courtMarker" hidden aria-hidden="true"><i></i></div>
  <div id="courtPoint" hidden role="status"><strong></strong><span></span></div>
  <section id="courtSummary" hidden aria-label="本局数据">
    <header><span></span><strong></strong></header>
    <div class="summaryScore"><b></b><span>本局数据</span><b></b></div>
    <div class="courtRows">${Array.from({length:5},()=>'<div><b></b><span></span><b></b></div>').join('')}</div>
    <small></small>
  </section>`

const teamNames=['蓝队','橙队']
const playNames={putback:'补篮',catch:'接球跳投',cut:'空切',floater:'抛投'}
const shotKinds={layup:'上篮',dunk:'扣篮',shot:'跳投',kick:'射门'}
function say(node,value) {
  const text=String(value)
  if(node.textContent!==text)node.textContent=text
}
function visible(node,show) {
  if(node.hidden===!!show)node.hidden=!show
}
function tag(node,name,value){
  if(node.dataset[name]!==String(value))node.dataset[name]=value
}
function move(node,point,margin=12){
  if(!point||point.x<margin||point.x>point.w-margin||point.y<margin||point.y>point.h-margin){
    visible(node,false);return false
  }
  visible(node,true)
  const transform='translate3d('+Math.round(point.x)+'px,'+Math.round(point.y)+'px,0)'
  if(node.style.transform!==transform)node.style.transform=transform
  return true
}

export function mountCourtHUD(dialog,coach) {
  const el=id=>dialog.querySelector('#court'+id)
  const top=dialog.querySelector('.courtTop'),score=el('Score'),time=el('Time')
  const energy=el('Energy'),state=el('State'),clear=el('Clear'),note=el('Note')
  const aim=el('Aim'),landing=el('Landing'),outlet=el('Outlet'),point=el('Point')
  const read=el('Readout'),summary=el('Summary')
  const rows=Array.from(summary.querySelectorAll('.courtRows>div'))
  const summaryScore=summary.querySelector('.summaryScore')
  const header=summary.querySelector('header'),foot=summary.querySelector('small')
  const points=score.querySelectorAll('b')
  let preview=false,end=false,lastUpdate=-1,lastTouch=false,expires=0,current=null
  const toggle=()=>{
    if(end)return
    preview=!preview
    expires=matchClock.now()+5500
    lastUpdate=-1
  }
  top.addEventListener('click',toggle)
  document.addEventListener('keydown',e=>{
    if(e.code!=='KeyV'||!dialog.open||el('Play').hidden||e.altKey||e.ctrlKey||e.metaKey||e.repeat)return
    e.preventDefault()
    toggle()
  })
  function reset(){
    preview=false
    end=false
    lastUpdate=-1
    current=null
    for(const node of [summary,point,clear,landing,aim,outlet,top])visible(node,false)
    for(const node of [note,read,state])say(node,'')
    top.setAttribute('aria-expanded','false')
  }
  function stats(g,me,hoops){
    const show=!!g.stats&&(end||preview)
    visible(summary,show)
    if(top.getAttribute('aria-expanded')!==String(show))top.setAttribute('aria-expanded',show)
    if(!show)return
    const scores=g.score
    tag(summary,'team',end?g.winner:me.team)
    say(header.children[0],hoops?'半场篮球   /   11 分制':'三人足球   /   3 球制')
    say(header.children[1],end?(g.winner===me.team?'你赢了！':teamNames[g.winner]+'获胜'):'本局战况')
    say(summaryScore.children[0],'蓝队   '+scores[0])
    say(summaryScore.children[2],scores[1]+'   橙队')
    say(summaryScore.children[1],end?'终场':'进行中')
    const fields=[[hoops?'命中 / 出手':'进球 / 射门',r=>r.made+' / '+r.shots],
      ['成功 / 传球',r=>r.complete+' / '+r.passes],
      ['助攻',r=>r.assists],[hoops?'篮板':'扑救',r=>hoops?r.boards:r.saves],
      [hoops?'抢断与封盖':'抢断与封堵',r=>r.stops]]
    fields.forEach(([label,format],i)=>{
      const c=rows[i].children
      say(c[0],format(g.stats[0]));say(c[1],label);say(c[2],format(g.stats[1]))
    })
    say(foot,end?Math.max(1,Math.ceil(g.reset))+' 秒后自动开局':'比赛继续进行中  ·  再点比分收起')
  }
  function scoreline(g,me,hoops,intent){
    visible(top,true)
    const fl=g.ball.flight,owner=g.players[g.ball.owner]
    const pending=hoops&&g.clearTeam!=null&&!(g.reset>0)
    const done=hoops&&g.clearedTeam!=null&&g.time-g.clearedAt<1.15&&g.reset<=0&&!fl
    for(let i=0;i<2;i++){
      say(points[i],g.score[i])
      tag(points[i].parentElement,'you',me.team===i)
    }
    const sec=Math.max(0,Math.floor(g.time-(g.startedAt||0)))
    say(time,hoops?Math.max(0,Math.ceil(g.clock))+'s':Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'))
    tag(time,'urgent',hoops&&g.clock<=5&&g.reset<=0)
    const e=Math.round(me.energy)
    if(energy.textContent!==e+'%'){
      say(energy,e+'%')
      top.style.setProperty('--energy',e+'%')
      tag(top,'low',e<22)
    }
    let phase=g.reset>0?'准备开球':owner===me?(me.role==='keeper'?'门将持球':'你在控球'):
      owner?(owner.team===me.team?'队友控球':'对方控球'):fl?.kind==='rebound'?'争抢篮板':fl?.loose?'自由球':
      fl?.kind==='pass'?(fl.to===me.slot?'准备接球':'传球中'):(hoops?'投篮中':'射门中')
    if(me.winded&&g.reset<=0)phase='体能恢复中'
    if(end)phase='全场结束'
    say(state,teamNames[me.team]+' · '+phase)
    visible(clear,pending||done)
    if(pending||done){
      const ours=me.team===(pending?g.clearTeam:g.clearedTeam)
      say(clear.children[0],pending?(ours?'请先出三分线':'对方需出三分线'):(ours?'已出三分线':'对方已出三分线'))
      say(clear.children[1],pending?(ours?'带球到黄线外，或传给线外队友':'守住线外接球点'):(ours?'现在可以投篮':'准备防守'))
      tag(clear,'state',pending?'waiting':'done')
    }
    const scored=g.reset>0&&!end&&(g.finish?.points>0||(current&&current.until>g.time))
    if(g.finish?.points>0&&!end){
      const shot=g.finish,team=g.players[shot.from].team
      current={team,points:shot.points,until:g.time+g.reset,
        label:hoops?(playNames[shot.play]||shotKinds[shot.kind])+(Number.isInteger(shot.assist)?' · 助攻':''):'进球'}
    }
    visible(point,!!(scored&&current&&!preview))
    if(!point.hidden){
      tag(point,'team',current.team)
      say(point.children[0],hoops?'+'+current.points:'GOAL')
      say(point.children[1],teamNames[current.team]+'  ·  '+current.label)
    }
    let cue=''
    if(!end&&g.reset<=0){
      if(hoops){
        if(fl?.kind==='rebound')cue=lastTouch?'跟住落点 · 点篮板':'跟住落点 · A 起跳'
        else if(fl&&fl.from===me.slot&&shotKinds[fl.kind]&&me.release){
          const r=me.release
          const timing=r.quick?(fl.kind==='shot'?'快投':'近筐出手'):r.perfect?'满蓄力':r.power>=r.ideal-r.margin?'时机合适':'提前出手'
          cue=timing+' · '+(r.pressure>.62?'贴身干扰':r.pressure>.26?'有人防守':'空位')
        }else if(owner===me&&me.touch?.kind==='board'&&g.time-me.receivedAt<.9&&!pending)cue=lastTouch?'点投篮补篮':'点 D 补篮'
      }else if(!hoops&&keeperCountdown(g)!=null){
        const left=keeperCountdown(g)
        if(owner===me||left<=3)cue=(owner===me?'':teamNames[owner.team]+'门将 · ')+left+' 秒后自动出球'
      }else if(fl?.kind==='kick'&&fl.from===me.slot){
        cue='力度 '+fl.power+'%  ·  '+(fl.ty>1.16?'高球':'低球')
      }else if(fl?.loose)cue='抢第二落点'
      else if(intent.charging){
        const target=shotWindow(g,me)
        cue=target.distance>13?'距离太远，向前推进':lastTouch?'左右滑动瞄准 · 绿区松开':'左右瞄准 · 绿区松开'
      }
    }
    const showNotice=!scored&&!pending&&!done&&!end&&g.notice&&g.time-g.noticeAt<1.45
    say(note,showNotice?g.notice:'')
    say(read,!pending&&!done?cue:'')
  }
  function markers(g,me,hoops,intent,view){
    const mine=g.ball.owner===me.slot,fl=g.ball.flight
    const canPlay=!end&&!preview&&g.reset<=0
    if(canPlay&&!hoops&&mine&&intent.charging&&me.role!=='keeper'){
      const target=footballAim(g,me,intent.dx,intent.power)
      const {ideal,margin,distance}=shotWindow(g,me)
      tag(aim,'state',distance>13?'far':intent.power>=ideal-margin?'green':'aim')
      move(aim,view.project(target.x,target.y,target.z))
    }else visible(aim,false)
    if(canPlay&&fl&&(fl.kind==='rebound'||fl.loose)){
      const at=view.project(fl.tx,.04,fl.tz)
      if(move(landing,at)){
        const left=Math.max(0,Math.min(1,(fl.start+fl.duration-g.time)/fl.duration))
        landing.style.setProperty('--left',String(left))
      }
    }else visible(landing,false)
    if(canPlay&&mine&&!intent.charging){
      const mate=hoops?g.players.find(p=>p.team===me.team&&p!==me):
        footballOutlet(g,{...me,dx:intent.dx,dz:intent.dz})
      const feet=mate&&view.feet(mate.slot)
      if(feet){
        const blocked=hoops?g.clearTeam===me.team&&!outsideArc(mate):passingLane(g,me,passLead(me,mate)).lane<.54
        tag(outlet,'blocked',blocked)
        say(outlet.firstElementChild,lastTouch?'传':hoops?'S':'E')
        // Ground badge follows the smoothed receiver. Pin it to the edge if
        // the selected outlet is outside the current camera frustum.
        const x=Math.min(feet.w-21,Math.max(21,feet.x))
        const y=Math.min(feet.h-68,Math.max(54,feet.y+22))
        tag(outlet,'edge',Math.abs(x-feet.x)>1||Math.abs(y-feet.y-22)>1)
        move(outlet,{...feet,x,y})
      }else visible(outlet,false)
    }else visible(outlet,false)
  }
  function update(g,selfId,intentFor,view){
    const me=g.players.find(p=>p.id===selfId)
    if(!me)return
    const intent=intentFor(me),hoops=g.sport==='basketball'
    if(preview&&matchClock.now()>=expires){preview=false;lastUpdate=-1}
    if(g.time!==lastUpdate){
      lastUpdate=g.time
      lastTouch=window.matchMedia('(pointer:coarse), (max-width:750px)').matches||intent.charging&&intent.touch
      end=Number.isInteger(g.winner)
      if(end)preview=false
      scoreline(g,me,hoops,intent)
      stats(g,me,hoops)
      coach.court(g,me)
      coach.update(()=>courtAdvice(g,me,lastTouch,intent.charging))
    }
    markers(g,me,hoops,intent,view)
  }
  return {reset,update}
}

