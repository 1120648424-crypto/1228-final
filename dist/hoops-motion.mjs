import {RIM_Z} from './hoops-half.mjs'
const unit = value => Math.min(1,Math.max(0,value))
const smooth = x => x*x*(3-2*x)

function guideDribble(g,p,dx,exposed,other){
  // Finish the catch or the previous crossover before starting another.
  if(g.time-(p.receivedAt??-1)<.19 || g.time-(p.switchAt??-1)<.46)return
  // Keep the ball on the protected side, including when the player is
  // trying to run through a defender. Don't alternate hands in a trap.
  if(other<1.36)return
  const protect=exposed<1.36
  const wrap=exposed<1.1
  // A tap can start a step without committing to a crossover. On a reversal
  // the old foot absorbs momentum first, then the ball follows the new lane.
  const cutting=dx*p.hand<-.5 && p.vx*p.hand<-.74
  if(!protect&&!cutting)return
  const phase=(p.beat??.5)%1
  if(!wrap && (phase<.2||phase>.8))return
  p.fromHand=p.hand
  p.hand=-p.hand
  p.switchAt=g.time
  p.behind=wrap
}

// Follow the input vector directly. Feints and changes of hand never move the
// player independently of the arrow keys, or lock passing and shooting.
export function guidePlayer(g,p,dt) {
  const length=Math.hypot(p.dx,p.dz)
  const owner=g.players[g.ball.owner]
  const mine=owner===p
  const gathering=mine&&p.gather
  const running=length>.05&&!gathering
  const attack=-1
  const dx=p.dx/Math.max(.05,length), dz=p.dz/Math.max(.05,length)
  const speed=Math.hypot(p.vx,p.vz)
  const dot=dx*p.vx+dz*p.vz
  const reversal=running&&dot<-.75
  const stopping=!running&&speed>1.45
  const turn=running&&speed>1.6 ? unit((1-dot/speed)*.84) : 0
  // Use the incoming velocity to choose the outside foot, including 90°
  // changes where the new direction has no forward component.
  if((turn>.42||stopping)&&g.time-(p.plantAt??-1)>(stopping?.13:.18)&&p.pose==='idle'){
    p.plantAt=g.time
    p.plantX=p.vx/speed
    p.plantZ=p.vz/speed
    p.plantLoad=unit(speed/3.3)*(stopping?1:.48+.52*turn)
    p.cutSide=running?(p.vx*dz-p.vz*dx)/speed:0
  }
  p.runTime=running?Math.min(.8,(reversal?0:p.runTime||0)+dt):0
  const build=smooth(unit((p.runTime-.11)/.45))
  const marking=owner&&owner.team!==p.team
  let distance=Infinity,exposed=Infinity,other=Infinity
  for(const q of g.players){
    if(p.team===q.team || (!mine&&q!==owner))continue
    const x=q.x-p.x,z=q.z-p.z,d=Math.hypot(x,z)
    distance=Math.min(distance,d)
    // A trailing opponent cannot reach through the dribbler's back.
    if(mine&&z<=.24&&Math.abs(x)>.35){
      if(x*p.hand>0)exposed=Math.min(exposed,d)
      else other=Math.min(other,d)
    }
  }
  // Hysteresis prevents stance flicker at the edge of a defender's reach.
  const close=distance<(p.brace?1.88:1.52)
  const guard=marking && close && (p.z-owner.z)*attack>-.35
  const board=g.ball.flight&&g.ball.flight.kind!=='pass'&&!running&&Math.hypot(p.x,p.z-RIM_Z)<2.65
  p.brace=!!(p.pose==='idle'&&((mine&&close&&!running&&!gathering)||guard||board))
  // Store the held key separately from actual exertion. Small recovery
  // hysteresis keeps a held Shift from cycling every frame at low energy.
  if(p.energy<=10)p.winded=true
  else if(p.energy>=23)p.winded=false
  p.accelerating=!!(p.sprint&&running&&!p.winded&&p.pose==='idle')
  if(mine&&!gathering&&p.pose==='idle')guideDribble(g,p,p.dx/Math.max(1,length),exposed,other)
  // Running off the ball and recovering on defense are faster than dribbling.
  // Slow the last step as the player squares up instead of overshooting.
  const pace=mine?3.38:guard?2.72:3.89
  const extra=p.accelerating?(mine?1.23:guard?.86:1.38):0
  const burst=(pace-2.21)*build+extra*smooth(unit(p.runTime/.22))
  // Let the outside foot unload over the first few ticks of the new stride.
  const planted=(p.plantLoad||0)*smooth(unit(1-(g.time-(p.plantAt??-1))/.14))
  const bend=1-Math.max(.21*turn*unit(speed/3),.135*planted)
  // Under pressure take short steps into contact; the solver below keeps
  // the tangential part free so a sidestep still escapes immediately.
  const fatigue=.83+.17*unit(p.energy/20)
  return (2.21+burst)*fatigue*bend
}

export function movePlayer(p,ax,az,dt) {
  // Brake across the current path faster than we accelerate along the new one.
  if(p.bodyLoad>0&&p.pose==='idle'){
    const into=ax*p.bodyX+az*p.bodyZ
    if(into>0){
      const resistance=unit(p.bodyLoad*2.65)*(p.metBrace?.84:.49)
      ax-=p.bodyX*into*resistance
      az-=p.bodyZ*into*resistance
    }
  }
  const magnitude=Math.hypot(ax,az)
  if(magnitude<.001){
    const damp=Math.exp(-dt*33)
    p.vx*=damp;p.vz*=damp
    if(Math.hypot(p.vx,p.vz)<.08)p.vx=p.vz=0
    return
  }
  const ux=ax/magnitude,uz=az/magnitude
  const along=ux*p.vx+uz*p.vz
  const hardCut=unit((Math.hypot(p.vx,p.vz)-3.25)/1.35)
  const response=along<0?27-hardCut*2:along>magnitude?20:14
  const advance=magnitude+(along-magnitude)*Math.exp(-dt*response)
  const slide=Math.exp(-dt*(36-7*hardCut))
  p.vx=ux*advance+(p.vx-ux*along)*slide
  p.vz=uz*advance+(p.vz-uz*along)*slide
}
