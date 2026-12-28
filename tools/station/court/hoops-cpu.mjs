import {RIM_Z,needsClear,outsideArc} from './hoops-half.mjs'
import {coverage} from './hoops-contact.mjs'
import {approach,passGap,toRim} from './hoops-play.mjs'
import {passPosition,reboundPosition,releaseTime} from './hoops-air.mjs'
import {perform,shotWindow,exposedBall} from './court-skills.mjs'

const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const plans=new WeakMap()
const reactions=new WeakMap()
const scouting=new WeakMap()
const shotReads=new WeakMap()

// Read the visible gather and where a player stops. A defender never gets
// the hidden shot outcome. No extra data is sent over the wire.
function scout(g,owner,flight){
  if(g.winner!=null){scouting.delete(g);return}
  if(g.reset>0)return
  if(owner?.id&&owner.gather){
    let book=scouting.get(g)
    if(!book){book=new Map();scouting.set(g,book)}
    let record=book.get(owner.slot)
    if(!record||record.id!==owner.id){
      record={id:owner.id,streak:0}
      book.set(owner.slot,record)
    }
    if(record.last==null||g.time-record.last>.115)record.start=g.time
    record.last=g.time
  }
  if(!flight||flight.kind==='rebound'||shotReads.has(flight)||!g.players[flight.from]?.id)return
  const record=scouting.get(g)?.get(flight.from)
  if(!record||record.id!==g.players[flight.from].id)return
  const long=flight.kind==='shot'&&flight.play!=='catch'&&toRim(flight)>4.9
  const measured=long&&flight.start-record.last<.12&&flight.start-record.start>.55
  const same=long&&record.previous&&record.previous.slow===measured&&
    flight.start-record.previous.time<32&&
    (gap(record.previous,flight)<2.9||outsideArc(record.previous)&&outsideArc(flight))
  record.streak=long?(same?Math.min(3,record.streak+1):1):0
  record.previous=long?{x:flight.x,z:flight.z,time:flight.start,slow:measured}:null
  if(long){
    const base=measured?.29:.132
    shotReads.set(flight,base+.185*(record.streak-1))
  }else shotReads.set(flight,.132)
}

function contestChance(g,defender,flight){
  if(g.time-(defender.biteAt??-10)<1.65)return .132
  return shotReads.get(flight)??.132
}

function run(p,x,z,burst=false){
  const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz)
  const speed=d<.096?0:1/Math.max(.46,d)
  p.dx=dx*speed;p.dz=dz*speed
  p.sprint=burst&&d>.75&&p.energy>15
}
function stop(p){p.dx=0;p.dz=0;p.sprint=false}
function nearest(list,at){
  let best=null
  for(const q of list)if(!best||gap(q,at)<gap(best,at))best=q
  return best
}
function attempt(fl,p){
  // One read per flight, regardless of how many server ticks it lasts.
  const mask=reactions.get(fl)||0,bit=1<<p.slot
  if(mask&bit)return false
  reactions.set(fl,mask|bit)
  return true
}

function attack(g,p,mate,rivals){
  const held=g.time-(p.receivedAt??0)
  const d=toRim(p),marker=nearest(rivals,p)
  const side=Math.sign(p.x)||1
  if(needsClear(g,p)){
    if(outsideArc(mate)&&gap(nearest(rivals,mate),mate)>1.17&&held>.46&&p.cool<=g.time){
      perform(g,p,'pass')
      return
    }
    const corner=Math.abs(p.x)>3.1&&p.z< -4.4
    run(p,side*(corner?5.61:3.38),corner?p.z+.22:-.93,true)
    return
  }

  let plan=plans.get(p)
  if(!plan||plan.touch!==p.receivedAt){
    // Decide on the catch. Respect space and timing instead of re-rolling a
    // shot every tick or making the same pull-up from the same distance.
    plan={touch:p.receivedAt,range:Math.random(),swing:Math.random(),evade:0}
    plans.set(p,plan)
  }
  const {lane,pressure}=coverage(g,p)
  const finish=d<2.32||d<3.02&&lane>.5
  const driving=plan.range>.43||d<3.8
  const long=outsideArc(p)&&d<7.72
  const open=pressure<.30
  const returning=p.touch?.kind==='pass'&&p.touch.from===mate.slot
  const cutter=approach(mate)>1.04&&toRim(mate)<d+.58
  const openWing=gap(nearest(rivals,mate),mate)>1.38
  const show=cutter&&(openWing||coverage(g,mate).lane<.24)
  const putback=p.touch?.kind==='board'&&d<=2.12&&held<.49
  // Protect a give-and-go for a short beat, but take an uncontested layup.
  const giveAndGo=mate.id&&returning&&held<.91&&approach(mate)>.65
  const pullUp=long?(plan.range<.39||g.score[p.team]===8):
    d<(plan.range<.28?5.56:4.38)&&(!driving||held>2.37)
  const mustShoot=g.clock<1.36||held>5.1
  const attackSide=marker.x>p.x?-1:1
  const laneX=plan.evade>g.time?p.x+attackSide*1.5:side*.58
  run(p,laneX,RIM_Z+.35,driving&&d<6.15&&lane<.55)
  if(putback&&held>.036){perform(g,p,'shoot',Math.random()<.82?96:65);return}
  if(p.cool>g.time||p.pose!=='idle')return
  if(!mustShoot&&held<.19)return
  const extra=mate.id&&openWing&&toRim(mate)<d-.8
  const swing=plan.swing<.29&&!returning&&openWing&&held>.64&&toRim(mate)<d+.48
  if(!mustShoot&&(!finish||!open)&&held>.23&&(show||extra||swing)&&passGap(g,p,mate)>.42){
    perform(g,p,'pass')
    return
  }
  if(mustShoot||finish||(!giveAndGo&&pullUp&&(open||held>1.65))){
    const win=shotWindow(g,p)
    const worth=finish?.92:outsideArc(p)?.46:.66
    const chance=worth-.28*pressure-Math.max(0,d-7)*.073-(p.energy<17?.11:0)
    const error=Math.random()<chance?Math.random()*win.margin:win.margin+3+Math.random()*22
    perform(g,p,'shoot',Math.min(99,Math.ceil(win.ideal-error)))
    return
  }
  if(gap(marker,p)<2.0&&held>.4&&plan.evade<g.time-.81&&p.energy>=8){
    if(openWing&&!returning&&toRim(mate)<d+1.05&&passGap(g,p,mate)>.38){
      perform(g,p,'pass')
    }else{
      plan.evade=g.time+.45
      p.dx=Math.abs(p.x)>3.85?-side:attackSide
      p.dz=-1
      perform(g,p,'skill')
    }
  }
}

function support(g,p,owner,rivals){
  const side=Math.abs(owner.x)<1?(Math.sign(p.x)||1):-Math.sign(owner.x)
  if(needsClear(g,owner)){
    run(p,side*4.18,-2.34,true)
    return
  }
  const held=g.time-(owner.receivedAt??0)
  const returnCut=owner.touch?.kind==='pass'&&owner.touch.from===p.slot&&held<1.65
  const help=rivals.every(q=>gap(q,owner)<2.55)
  // Leave the dribbler's lane open. Cut behind a collapsing weak side or
  // keep running after a dish, then reset outside for a kick-out.
  if((returnCut||help)&&toRim(owner)>3.15&&!owner.gather){
    run(p,side*.98,RIM_Z+.95,true)
  }else{
    const deep=toRim(owner)<3.66
    run(p,side*(deep?5.34:4.18),deep?-5.84:Math.max(-6.62,owner.z-2.55))
  }
}

function liveFlight(g,p,fl,guard){
  const passer=g.players[fl.from],age=g.time-fl.start
  const same=p.team===passer.team
  if(fl.kind==='pass'){
    const receiver=g.players[fl.to]
    if(p===receiver){
      if(fl.cut)run(p,Math.sign(p.x)*.91,RIM_Z+.88,true)
      else stop(p)
    }else if(same){
      if(!needsClear(g,p)&&toRim(receiver)>3.2)run(p,Math.sign(p.x)*1.16,RIM_Z+1.3,true)
      else stop(p)
    }else{
      const target=gap(p,receiver)<gap(p,passer)?receiver:passer
      guard(p,target,target===receiver)
      const ball=passPosition(fl,g.time)
      if(age>releaseTime(fl)+.063&&age<fl.duration-.055&&gap(p,ball)<.73&&attempt(fl,p)&&Math.random()<.28){
        perform(g,p,'skill')
      }
    }
    return
  }

  const board=fl.kind==='rebound'
  const at=board?reboundPosition(fl,fl.start+.38):{x:0,z:RIM_Z+.85}
  const team=g.players.filter(q=>q.team===p.team)
  const partner=team.find(q=>q!==p)
  const read=releaseTime(fl)
  if(!same&&!board&&age<read+.055&&gap(p,passer)<1.88){
    guard(p,passer,true)
    if(age>=Math.max(.065,read-.207)&&attempt(fl,p)&&Math.random()<contestChance(g,p,fl))perform(g,p,'jump')
    return
  }
  if(!board&&p===passer&&p.pose!=='idle'){stop(p);return}
  const closest=nearest(team,at)
  if(board){
    const d=gap(p,at)
    if(p===closest||d<1.53){
      run(p,at.x,at.z,d>1.34)
      if(age>=.036&&age<.244&&d<1.16&&attempt(fl,p)&&Math.random()<.59)perform(g,p,'jump')
    }else if(gap(partner,at)<1.8){
      run(p,(Math.sign(p.x)||1)*3.52,-2.37)
    }else run(p,at.x,at.z,true)
  }else{
    // Read the shooter, not the hidden result of the shot. Split coverage
    // between the weak-side glass and the outlet instead of stacking bodies.
    const side=Math.abs(fl.x)>.42?-Math.sign(fl.x):Math.sign(p.x)||1
    const crash=p===closest||p!==passer&&same
    if(crash){
      run(p,side*(same?1.14:.73),RIM_Z+(same?1.5:.96),true)
      p.brace=gap(p,at)<1.43&&p.pose==='idle'
    }else run(p,-side*2.24,RIM_Z+2.32)
  }
}

export function coachHoops(g,primaryGuard,guard){
  const owner=g.players[g.ball.owner]
  scout(g,owner,g.ball.flight)
  const wait=g.reset>0||(g.time<2.2&&owner&&!owner.touch&&!owner.gather&&g.players.some(q=>q.id))
  const primary=owner&&!wait?primaryGuard(g,owner):null
  const mate=owner&&g.players.find(q=>q.team===owner.team&&q!==owner)
  const rivals=owner&&g.players.filter(q=>q.team!==owner.team)
  // A steal or pass can change possession in the middle of a decision tick.
  // Defer the new team's next decision until the next read.
  const flight=g.ball.flight
  for(const p of g.players){
    if(p.id)continue
    p.brace=false
    if(wait||flight!==g.ball.flight||owner!==g.players[g.ball.owner]){stop(p);continue}
    if(flight){liveFlight(g,p,flight,guard);continue}
    if(!owner){stop(p);continue}
    if(p===owner){attack(g,p,mate,rivals);continue}
    if(p===mate){support(g,p,owner,rivals);continue}
    if(p!==primary){guard(p,mate);continue}
    guard(p,owner,true)
    if(owner.id&&p.energy>18){
      const previous=scouting.get(g)?.get(owner.slot)?.previous
      if(owner.gather&&gap(p,owner)>1.88)p.sprint=true
      if(previous&&!previous.slow&&g.time-previous.time<32&&needsClear(g,owner)){
        // Follow a fast shooter out to the arc. A pass or change of
        // direction can still leave this defender covering empty space.
        const d=toRim(owner)
        if(d>2.6&&approach(owner)<-1.1){
          p.brace=false
          const lead=Math.min(.37,(6.8-d)/4.5)
          run(p,owner.x*(1-.98/d)+owner.vx*lead,
              owner.z+(RIM_Z-owner.z)*.98/d+owner.vz*lead,true)
        }
      }
    }
    const bite=owner.pose==='pump'&&gap(p,owner)<1.65&&p.cool<=g.time&&g.time-owner.started>.14
    if(bite&&(p.biteAt??-20)<g.time-3.5){
      p.biteAt=g.time
      perform(g,p,'jump')
    }
    if(!needsClear(g,owner)&&!owner.gather&&g.time-(p.think??-10)>.72&&g.time-(owner.receivedAt??0)>1.3&&exposedBall(g,p,owner)){
      p.think=g.time
      if(Math.random()<.046)perform(g,p,'skill')
    }
  }
}
