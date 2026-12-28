import {RIM_Z,HALF_LIMIT} from './hoops-half.mjs'
import {coachHoops} from './hoops-cpu.mjs'
import {perform,shotWindow} from './court-skills.mjs'
import {footballBall,passLead} from './football-motion.mjs'
import {rememberRun,returningRun,supportRun,passingLane} from './football-tactics.mjs'

// Stay a step towards the basket. Chasing the midpoint between the two
// bodies would keep the defender pushing into a stationary receiver.
function guard(p,wing,onBall=false){
  const gap=onBall?1.08:1.13
  const rx=-wing.x,rz=RIM_Z-wing.z
  const basket=Math.hypot(rx,rz)
  const rimX=basket>.45?rx/basket:0,rimZ=basket>.45?rz/basket:1
  const x=p.x-wing.x,z=p.z-wing.z
  const separation=Math.hypot(x,z)
  const front=x*rimX+z*rimZ
  // Square up on the driving line. Hold ground once in contact, rather
  // than sprinting backwards to recreate the original gap every tick.
  const planted=onBall && front>.53 && separation<1.98 && p.energy>12
  p.brace=planted
  const depth=planted?Math.min(gap,Math.max(.83,front)):gap
  const across=onBall?wing.vz*rimX-wing.vx*rimZ:0
  const lead=Math.max(-.28,Math.min(.28,across*.075))
  const tx=Math.max(-5.72,Math.min(5.72,wing.x+rimX*depth-rimZ*lead))
  const tz=Math.max(-9.58,Math.min(HALF_LIMIT-.12,wing.z+rimZ*depth+rimX*lead))
  let dx=tx-p.x,dz=tz-p.z
  const distance=Math.hypot(dx,dz)
  p.sprint=distance>6
  if(distance<.065){p.dx=p.dz=0;return}
  dx/=distance;dz/=distance

  // Approach around the receiver instead of running straight through them.
  if(!planted && separation>0 && separation<1.35){
    const nx=x/separation,nz=z/separation
    const inward=-(nx*dx+nz*dz)
    if(inward>0){
      const turn=nx*dz-nz*dx>=0?1:-1
      const amount=inward*Math.min(1,(1.35-separation)/.4)
      dx+=amount*(nx-turn*nz)
      dz+=amount*(nz+turn*nx)
    }
  }
  const gain=Math.min(1,distance/.56)/Math.max(1,Math.hypot(dx,dz))
  p.dx=dx*gain;p.dz=dz*gain
}

// A narrow lead by a different defender does not warrant swapping both
// assignments. Keep this cache out of the serialized room snapshots.
const matchups=new WeakMap()
function primaryGuard(g,target){
  const last=matchups.get(g)
  let guard,best=Infinity
  for(const q of g.players){
    if(q.team===target.team || q.role!=='field')continue
    const current=last?.target===target && last.guard===q
    const d=Math.hypot(q.x-target.x,q.z-target.z)-(current?.34:0)
    if(d<best){guard=q;best=d}
  }
  if(!last||last.guard!==guard||last.target!==target)matchups.set(g,{guard,target})
  return guard
}


// Football assignments are based on the likely recipient of a pass. One
// defender delays the ball, the other screens the outlet instead of chasing
// the same point. Don't swap duties on a marginal change of distance.
const reacting=new WeakSet()
const attacks=new WeakMap()
const started=new WeakSet()
const clampPitch=(value,limit)=>Math.max(-limit,Math.min(limit,value))
function runTo(p,x,z,burst=false){
  const dx=clampPitch(x,5.66)-p.x,dz=clampPitch(z,9.27)-p.z
  const d=Math.hypot(dx,dz)
  const gain=d<.065?0:1/Math.max(.70,d)
  p.dx=dx*gain;p.dz=dz*gain
  p.sprint=!!burst&&d>1.2
}

function goalkeeping(g,p,attacker){
  const dir=p.team?1:-1,fl=g.ball.flight
  if(g.ball.owner===p.slot){
    p.dx=p.dz=0;p.sprint=false
    if(g.time-p.receivedAt<.68)return
    perform(g,p,'pass')
    return
  }
  if(fl?.kind==='pass'&&fl.to===p.slot){
    runTo(p,fl.tx,fl.tz)
    return
  }
  if(fl?.kind==='kick'&&attacker.team!==p.team){
    p.dx=p.dz=0;p.sprint=false
    const age=g.time-fl.start,contact=fl.contact||0
    const at=Math.max(0,Math.min(1,(p.z-fl.z)/(fl.tz-fl.z||.001)))
    const remaining=contact+(fl.duration-contact)*at-age
    if(age-contact<.16||remaining<.055||reacting.has(fl))return
    const dx=fl.x+(fl.tx-fl.x)*at-p.x
    // Shuffle across for a shot just outside the body. A full dive would
    // carry the keeper past it. Wider shots require a committed push-off.
    if(Math.abs(dx)<.97){
      if(Math.abs(dx)>.32)runTo(p,p.x+dx,p.z)
      return
    }
    if(remaining>.28){
      if(Math.abs(dx)>2.15)runTo(p,p.x+dx*.24,p.z)
      return
    }
    reacting.add(fl)
    // A rushed, close-range shot is harder to read than a long drive.
    const timeToSee=(fl.duration-contact)*at
    const read=Math.max(.29,Math.min(.66,.16+.74*timeToSee))
    if(Math.random()<read){
      p.dx=Math.sign(dx)
      perform(g,p,'skill')
    }
    return
  }
  const danger=attacker.team!==p.team
  const depth=danger?Math.max(0,Math.min(1,(-dir*attacker.z-1)/6.8)):0
  const x=danger?clampPitch(attacker.x*(.20+.25*depth),1.63):0
  runTo(p,x,-dir*(9.08-.66*depth))
}

function onAttack(g,p,opponents,mate){
  const dir=p.team?1:-1
  const goal=Math.hypot(p.x,dir*9.5-p.z)
  const hasTime=g.time-(p.receivedAt??0)
  // Make one decision per touch, not a fresh random pass every server
  // tick. A player who has beaten the marker carries through the gap.
  let plan=attacks.get(p)
  if(!plan||plan.received!==p.receivedAt){
    plan={received:p.receivedAt,next:.54+.61*Math.random(),
      shootFrom:4.1+2.03*Math.random(),lane:1.05+1.21*Math.random(),cut:0}
    attacks.set(p,plan)
  }
  const gap=q=>Math.hypot(q.x-p.x,q.z-p.z)
  const threat=opponents.reduce((a,b)=>gap(a)<gap(b)?a:b)
  const challenged=gap(threat)<1.81&&dir*(threat.z-p.z)>-.43
  const wing=Math.sign(p.x)||1
  const lane=challenged?clampPitch(p.x+1.42*(plan.cut||Math.sign(p.x-threat.x)||wing),4.38):wing*plan.lane
  runTo(p,lane,dir*8.72,goal>8&&!challenged)
  if(p.cool>g.time||p.pose!=='idle'||hasTime<.30)return
  const giveBack=mate.id&&returningRun(g,mate,p)&&mate.vz*dir>1.28
  if(giveBack){
    const end=passLead(p,mate)
    const {space,lane}=passingLane(g,p,end)
    if((end.z-p.z)*dir>.5&&lane>.62&&space>1.03){
      runTo(p,mate.x,mate.z)
      if(perform(g,p,'pass'))g.notice='二过一 · 直塞回传'
      return
    }
  }
  if(hasTime<.38)return
  if(goal<3.68||goal<plan.shootFrom&&hasTime>.58||goal<6.95&&challenged&&hasTime>1.4){
    const keeper=g.players.find(q=>q.team!==p.team&&q.role==='keeper')
    const far=Math.abs(keeper.x)>.35?-Math.sign(keeper.x):-wing
    const angle=Math.random()
    p.dx=angle<.17&&Math.abs(keeper.x)>.75?0:angle<.71?far:-far
    const win=shotWindow(g,p)
    const error=(Math.random()-.5)*2*(win.margin+2.2)
    const power=goal>5&&!challenged&&error>0?100:win.ideal+error
    perform(g,p,'shoot',power)
    return
  }
  if(hasTime<plan.next)return
  plan.next=hasTime+.46+.31*Math.random()
  const forward=dir*(mate.z-p.z)
  if(challenged||forward>1.35){
    const target=passLead(p,mate)
    const {lane,space}=passingLane(g,p,target)
    if(space>1.07&&lane>.60&&forward>-.75&&(mate.id||Math.random()<(challenged?.65:.34))){
      runTo(p,mate.x,mate.z)
      perform(g,p,'pass')
    }else if(challenged&&p.energy>=8&&g.time-(p.evadeAt??-10)>1.55){
      p.evadeAt=g.time
      plan.cut=Math.abs(p.x)>3.4?-wing:threat.x>p.x?-1:1
      plan.next=hasTime+.93+.38*Math.random()
      p.dx=plan.cut
      p.dz=dir
      perform(g,p,'skill')
    }
  }
}

function coachFootball(g){
  let fl=g.ball.flight
  if(g.time<2.2&&(fl||g.players.some(p=>p.id&&(p.dx||p.dz||p.pose!=='idle'))))started.add(g)
  const hold=g.reset>0||(g.time<2.2&&!started.has(g)&&g.players.some(p=>p.id))
  const holder=g.players[g.ball.owner]
  let carrier=holder||g.players[fl?.kind==='pass'?fl.to:fl?.from]
  if(hold||!carrier){
    matchups.delete(g)
    for(const p of g.players)if(!p.id){p.dx=p.dz=0;p.sprint=false}
    return
  }
  if(fl?.loose){
    // One runner per team races for the loose ball. Don't wait for the
    // intended receiver if they have turned away or stopped moving.
    for(const team of [0,1]){
      let closest,best=Infinity
      for(const p of g.players){
        if(p.id||p.team!==team)continue
        p.dx=p.dz=0;p.sprint=false
        const d=Math.hypot(fl.tx-p.x,fl.tz-p.z)
        if(p.role==='keeper'&&(d>1.5||Math.abs(fl.tx)>2.65||fl.tz*(team?-1:1)<6.5))continue
        if(d<best){best=d;closest=p}
      }
      if(closest)runTo(closest,fl.tx,fl.tz,true)
    }
    return
  }
  const team=g.players.filter(p=>p.team===carrier.team&&p.role==='field')
  const defenders=g.players.filter(p=>p.team!==carrier.team&&p.role==='field')
  // Resolve the holder once before the other five make decisions. A player
  // occupying a lower slot must not get an earlier shot or tackle. Both
  // keepers and both markers now see the same release and receiver.
  if(holder&&!holder.id){
    if(holder.role==='keeper')goalkeeping(g,holder,holder)
    else onAttack(g,holder,defenders,team.find(q=>q!==holder))
    fl=g.ball.flight
    if(fl?.kind==='pass')carrier=g.players[fl.to]
  }
  if(fl?.kind==='pass')rememberRun(g,fl)
  const press=primaryGuard(g,carrier)
  const dir=carrier.team?1:-1
  const other=team.find(p=>p!==carrier)
  const ball=footballBall(g)
  for(const p of g.players){
    if(p.id||p===holder)continue
    if(p.role==='keeper'){
      goalkeeping(g,p,carrier)
      continue
    }
    if(p===carrier){
      if(fl.kind==='pass')runTo(p,fl.tx,fl.tz,fl.through)
      else {p.dx=p.dz=0;p.sprint=false}
      continue
    }
    if(p.team===carrier.team){
      if(carrier.role==='keeper'){
        const partner=team.find(q=>q!==p)
        runTo(p,p.x<partner.x?-3.76:3.76,-dir*3.5,-3.5-dir*p.z>3.2)
      }else{
        const run=supportRun(g,p,carrier)
        runTo(p,run.x,run.z,run.overlap||dir*(run.z-p.z)>3.2)
      }
      continue
    }
    if(carrier.role==='keeper'){
      const mark=team[defenders.indexOf(p)]
      runTo(p,mark.x*.72,mark.z+dir*1.93)
      continue
    }
    if(p===press){
      const distance=Math.hypot(p.x-carrier.x,p.z-carrier.z)
      const lead=Math.min(.25,distance*.047)
      // Let a well-timed cut beat a planted marker. A bot shouldn't mirror
      // the dribbler's new lateral velocity before seeing the second touch.
      if(carrier.pose==='cross'&&g.time-carrier.started<.28&&distance<1.87){
        p.dx=0;p.dz=dir*.16;p.sprint=false
        continue
      }
      // If a stationary player shields the ball with their back, work
      // around the exposed shoulder. A straight charge cannot reach it.
      const speed=Math.hypot(carrier.vx,carrier.vz)
      const around=!fl&&g.time-carrier.receivedAt>1.6&&speed<.54&&dir*(ball.z-carrier.z)<.18
      const side=Math.sign(ball.x-carrier.x)||Math.sign(p.x-carrier.x)||1
      // A stationary touch can leave the ball just outside tackling range.
      // Try the other shoulder if the touchline or another body blocks it.
      const mark=matchups.get(g)
      if(fl||!carrier.id||speed>.15||distance>1.8||g.time-Math.max(0,carrier.receivedAt)<1.6){
        mark.blocked=mark.side=null
      }else if(Math.hypot(p.x-ball.x,p.z-ball.z)<1.03)mark.blocked=null
      else if(mark.blocked==null)mark.blocked=g.time
      else if(g.time-mark.blocked>1){
        mark.side=mark.side?-mark.side:side
        mark.blocked=g.time
      }
      if(mark.side||around){
        runTo(p,carrier.x+(mark.side||side)*.8,mark.side?ball.z:carrier.z+dir*.02)
      }else{
        runTo(p,carrier.x*.93+carrier.vx*lead,carrier.z+dir*1.10+carrier.vz*lead,distance>3.35)
      }
    }else{
      runTo(p,other.x*.80+carrier.x*.12,other.z+dir*1.38,dir*(other.z-p.z)>1.6)
    }
    if(p.cool>g.time||g.time-(p.think??-10)<.36)continue
    if(fl?.kind==='kick'){
      // Read the boot contact, then give the nearest marker one chance
      // to reach. The real swept ball path and height decide the block.
      const age=g.time-fl.start-(fl.contact||0)
      if(p!==press||age<0||age>.08||fl.start-carrier.receivedAt<=1.06||
          g.time-p.receivedAt<=2.65)continue
      p.think=g.time
      // A first-time finish or an angled strike past the marker beats
      // the reaction. Only a defender still in the lane can step in.
      const x=p.x-ball.x,z=p.z-ball.z
      if(x*fl.fx+z*fl.fz>0&&Math.abs(x*fl.fz-z*fl.fx)<.56&&
          Math.hypot(x,z)<1.03&&Math.random()<.21)perform(g,p,'skill')
      continue
    }
    p.think=g.time
    const exposed=Math.hypot(p.x-ball.x,p.z-ball.z)
    if(fl?.kind==='pass'){
      if(exposed<.89&&Math.random()<.42)perform(g,p,'skill')
    }else if(!fl&&carrier.role==='field'&&p===press&&exposed<1.03&&g.time-carrier.receivedAt>1.06&&
        g.time-p.receivedAt>2.65&&carrier.pose!=='cross'&&Math.random()<.21){
      perform(g,p,'skill')
    }
  }
}

export function coach(g){
  if(g.sport==='football')return coachFootball(g)
  if(g.reset>0||g.ball.owner<0)matchups.delete(g)
  return coachHoops(g,primaryGuard,guard)
}
