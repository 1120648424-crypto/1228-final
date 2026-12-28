import {receiveBall,RIM_Z} from './hoops-half.mjs'
const clamp=x=>Math.min(1,Math.max(0,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))

// The ball has a 14.4 cm radius. Keep its centre in front of the glass.
export const glassFront=RIM_Z-.21

export function jumperArc(fl,origin){
  const base=1.09+Math.hypot(fl.tx-fl.x,fl.tz-fl.z)*.069
  if(origin.z>=glassFront)return base
  // A jumper from the deep baseline must clear the top edge. Sample its
  // rounded clearance once at release. Most shots keep the original arc.
  let arc=base
  for(let i=-8;i<=8;i++){
    const offset=.021*i
    const u=(RIM_Z-.4+offset-origin.z)/(fl.tz-origin.z)
    if(u<=0||u>=1)continue
    const x=Math.max(0,Math.abs(origin.x+(fl.tx-origin.x)*u)-.9)
    const r2=.17**2-x*x-offset*offset
    if(r2<=0)continue
    const y=3.825+Math.sqrt(r2)
    arc=Math.max(arc,(y-origin.y*(1-u)-(fl.ty??3.05)*u)/(4*u*(1-u)))
  }
  return arc
}

// Jump height and hand extension follow the same timeline in the simulation
// and on every spectator's screen. Bend, take off, catch, then absorb landing.
export function jumpArc(t){
  const u=clamp((t-.11)/.74)
  return 4*u*(1-u)
}
export function jumpReach(t){
  return smooth((t-.04)/.32)*(1-smooth((t-.59)/.33))
}

// Normalized time covers the full move, including the two strides, takeoff
// and landing. Use the same clock for planted feet, the torso and the ball.
function pulse(t,start,peak,end){
  return smooth((t-start)/(peak-start))*(1-smooth((t-peak)/(end-peak)))
}

export function finishMotion(kind,t,release){
  if(release?.play==='putback'){
    // A high catch can be tipped straight back without landing and starting
    // another two-step approach. A low catch uses a short two-foot jump.
    const tip=release.tip
    if(release.settle){
      const remaining=release.settle-t*(.69+release.settle)
      if(remaining>0){
        const phase=.85-remaining/.68,lift=jumpArc(phase)
        return {first:0,second:0,steps:0,lift,jump:.80*lift,load:0,
          extend:jumpReach(phase)*smooth(remaining/.082),press:0,landing:0}
      }
      t=clamp(-remaining/.69)
    }
    const lift=tip?jumpArc(tip+(1-tip)*clamp(t/.8)):jumpArc(t)
    const landing=pulse(t,tip?.52:.79,tip?.77:.91,1)
    const extend=tip?1-smooth((t-.4)/.42):jumpReach(t)
    return {first:0,second:0,steps:0,lift,jump:lift*(tip?.80:.66),
      load:(tip?0:.135*pulse(t,0,.09,.23))+.105*landing,extend,press:0,landing}
  }
  if(release?.play==='floater'){
    const lift=jumpArc(t),landing=pulse(t,.8,.91,1)
    return {first:pulse(t,0,.07,.16),second:0,steps:0,lift,jump:.54*lift,
      load:.124*pulse(t,.01,.095,.22)+.11*landing,extend:jumpReach(t),press:0,landing}
  }
  const dunk=kind==='dunk'
  const first=dunk?pulse(t,0,.069,.15):pulse(t,0,.085,.185)
  const second=dunk?pulse(t,.10,.165,.245):pulse(t,.15,.238,.33)
  const air=dunk?clamp((t-.23)/.64):clamp((t-.31)/.57)
  const lift=4*air*(1-air)
  const landing=pulse(t,.81,dunk?.917:.925,1)
  const load=dunk ? .155*pulse(t,.07,.196,.29)+.158*landing
                  : .041*pulse(t,.08,.151,.21)+.096*pulse(t,.189,.28,.38)+.122*landing
  const extend=dunk ? smooth((t-.175)/.395)*(1-smooth((t-.706)/.251))
                    : smooth((t-.28)/.313)*(1-smooth((t-.666)/.292))
  const press=dunk?pulse(t,.52,.71,.88):0
  return {first,second,steps:first-second,lift,jump:lift*(dunk?1.02:.59),load,extend,press,landing}
}

// Time, fraction of travel, approach speed. Match velocity across each foot
// strike so that the second step never starts from a dead stop.
const layupPath=[[0,0,1.56],[.175,.305,1.23],[.31,.512,.78],[.4,.608,1.1],[.81,.968,.66],[.91,1,0]]
const dunkPath=[[0,0,1.76],[.14,.27,1.65],[.235,.418,1.46],[.61,.948,.70],[.805,1,0]]
function strideDistance(path,t){
  if(t<=0)return 0
  for(let i=1;i<path.length;i++){
    const [end,y1,v1]=path[i]
    if(t>=end)continue
    const [start,y0,v0]=path[i-1]
    const span=end-start,u=(t-start)/span
    return y0+(y1-y0)*smooth(u)+span*u*(1-u)*((1-u)*v0-u*v1)
  }
  return 1
}

export function layupTravel(t){
  return strideDistance(layupPath,t)
}

// Incremental displacements in the simulation and renderer share one path.
// A defender can displace the shooter without a snap back to the centre.
export function finishTravel(fl,t){
  const d=Math.hypot(fl.x,fl.tz-fl.z)
  if(fl.play==='putback')return 0
  if(fl.play==='floater'){
    const depth=Math.min(.86,Math.max(0,d-1.57))
    return depth*smooth(t/.82)/Math.max(d,.01)
  }
  const dunk=fl.kind==='dunk'
  const distance=Math.max(0,d-(dunk?.405:.88))
  return (dunk?strideDistance(dunkPath,t):layupTravel(t))*distance/Math.max(.001,d)
}

// Meet the glass at the ball's outer surface. Keep the tangential velocity
// through contact and reverse only the component normal to the backboard.
export function layupBall(fl,origin,u){
  u=clamp(u)
  const hit=.63,sign=Math.sign(fl.tz)
  const high=fl.play==='floater',tip=fl.play==='putback'
  const bank=!high&&!tip&&sign*(fl.tz-origin.z)>.20
  const plane=sign*8.53
  const rise=(fl.ty??3.05)-origin.y
  const arc=Math.max(high?.83:tip?.33:.37+.14*clamp((3.16-origin.y)/.6),.38+.5*(3.05-origin.y))
  // A low reverse finish has to come out under the glass before it
  // can climb. Preserve both endpoints and the original release time.
  const depth=Math.max(0,glassFront-origin.z)
  const slow=depth>.001?clamp((2.59-origin.y)/(depth*(rise+4*arc))):1
  const v=u*(slow+(1-slow)*u)
  const y=origin.y+rise*v+4*v*(1-v)*arc
  // Rise on the outside of the rim before steering inward. Long
  // floaters keep their horizontal speed and normal banks hit at .63.
  const dz=Math.max(glassFront,origin.z)-RIM_Z
  const inside=smooth((1.47-Math.hypot(origin.x,dz))/.63)
  const h=u*(1-inside*(1-smooth((v-.11-.25*clamp((2.84-origin.y)/1.06))/.45)))
  const a=clamp(h/hit),b=clamp((h-hit)/(1-hit))
  let x=origin.x+(fl.tx-origin.x)*h
  let z=bank?origin.z+(plane-origin.z)*a+(fl.tz-plane)*b:origin.z+(fl.tz-origin.z)*h
  if(depth>0)z+=depth*(1-h)*smooth((y-origin.y)/Math.max(.01,2.59-origin.y))
  const width=Math.sqrt(Math.max(0,.515**2-dz*dz))
  if(Math.abs(origin.x)<width){
    x+=((Math.sign(origin.x)||fl.hand||1)*width-origin.x)*(1-h)*smooth((y-origin.y)/Math.max(.01,2.85-origin.y))
  }
  return {x,y,z}
}

// A made dunk is pushed down through the rim while the player is still
// airborne. Continue the fall on the same clock after the score is posted.
export function dunkBall(fl,origin,u){
  u=Math.max(0,u)
  const dt=u*((fl.duration??.87)-releaseTime(fl))
  const miss=fl.points===0
  const lock=miss?smooth(u):smooth(dt/.108)
  const x=fl.tx+((origin?.x??fl.tx)-fl.tx)*(1-lock)
  const z=fl.tz+((origin?.z??fl.tz)-fl.tz)*(1-lock)
  const y=miss ? origin.y+((fl.ty??3.05)-origin.y)*smooth(u)
               : 3.25+((origin?.y??3.25)-3.25)*(1-lock)-1.45*dt-4.9*dt*dt
  return {x,y:Math.max(.145,y),z}
}

// The release frame is shared by the ball renderer and the contact check.
export function releaseTime(fl){
  if(fl.kind==='pass')return fl.windup??0
  if(fl.play==='putback')return fl.tip?.125:.32+(fl.settle??0)
  if(fl.play==='floater')return .42
  if(fl.play==='catch')return .265
  if(fl.kind==='dunk')return .53
  if(fl.kind==='layup')return .60
  if(fl.kind==='shot')return fl.auto?.39:.30
  return 0
}

// Both the server's interception test and the two hands on screen use the
// same time after release. The ball touches the floor once on a bounce pass.
export function passBall(fl,start,end,u){
  u=clamp(u)
  // The endpoint moves with the receiver. Project the rest of the cut so
  // a constant-speed runner meets a straight pass; fade to the real catch.
  const x=start.x+(end.x-start.x+(fl.leadX||0)*(1-u))*u
  const z=start.z+(end.z-start.z+(fl.leadZ||0)*(1-u))*u
  let y=start.y+(end.y-start.y)*u
  if(fl.passType==='bounce'){
    const impact=.57
    if(u<impact){
      const t=u/impact
      y=start.y+(.144-start.y)*t*(.68+.32*t)
    }else{
      const t=(u-impact)/(1-impact)
      y=.144+(end.y-.144)*t*(1.58-.58*t)
    }
  }else y+=4*u*(1-u)*(fl.passType==='lead'?.34:.17)
  return {x,y,z}
}

export function passPosition(fl,time){
  const launch=releaseTime(fl)
  const u=clamp((time-fl.start-launch)/(fl.duration-launch))
  const dx=fl.tx-fl.x,dz=fl.tz-fl.z
  const span=Math.max(.01,Math.hypot(dx,dz))
  const reach=Math.min(.48,span*.24)/span
  return passBall(fl,{x:fl.x+dx*reach,y:1.31,z:fl.z+dz*reach},
    {x:fl.tx-dx*reach,y:1.21,z:fl.tz-dz*reach},u)
}

export function jumpType(g,p){
  if(g.sport!=='basketball'||g.reset>0)return null
  const holder=g.players[g.ball.owner]
  if(holder)return holder.team!==p.team?'block':null
  const fl=g.ball.flight
  if(!fl||fl.kind==='pass')return null
  if(fl.kind==='rebound')return 'rebound'
  const shooter=g.players[fl.from]
  const close=Math.hypot(shooter.x-p.x,shooter.z-p.z)<2.5
  return shooter.team!==p.team&&close&&g.time-fl.start<=releaseTime(fl)+.08?'block':'rebound'
}

function takeBall(g,p,notice){
  const pending=g.ball.flight
  const team=g.players[pending.from].team
  const offensive=pending.kind==='rebound'&&p.team===team
  receiveBall(g,p,team,offensive?{kind:'board'}:null)
  g.ball.flight=null
  // Renderer blends the catch from the actual contact point into both hands.
  p.catchPoint=pending.kind==='rebound'&&p.pose==='rebound'?reboundPosition(pending,g.time):null
  g.clock=24
  g.notice=notice
  g.noticeAt=g.time
}

// Only a contested release is blockable. Reaching the basket first does not
// let a defender intercept an opponent's descending jumper.
export function contestShot(g,fl){
  const age=g.time-fl.start-releaseTime(fl)
  if(age<-.035||age>.105)return
  const shooter=g.players[fl.from]
  const dx=-shooter.x,dz=fl.tz-shooter.z
  const len=Math.max(.01,Math.hypot(dx,dz))
  const radius=fl.kind==='dunk'?.91:1.14
  for(const p of g.players){
    if(p.pose!=='block'||p.team===shooter.team)continue
    const phase=(g.time-p.started)/(p.until-p.started)
    const reach=jumpReach(phase)
    if(jumpArc(phase)<.28||reach<.29)continue
    const x=p.x-shooter.x,z=p.z-shooter.z
    const front=(x*dx+z*dz)/len
    if(front<-.18||Math.hypot(x-.44*dx/len,z-.44*dz/len)>radius*(.8+.2*reach))continue
    takeBall(g,p,'封盖成功！'+(p.team===0?'蓝队':'橙队')+'拿到球权')
    return
  }
}

export function rimBounce(g,shot){
  // Long jumpers carry further off the iron than a short miss at the rim.
  // Choose the landing only at contact so defenders must read the carom.
  const distance=Math.hypot(shot.x??0,(shot.z??shot.tz)-shot.tz)
  const carry=clamp((distance-1.15)/6.35)
  const side=Math.sign(shot.tx)||-1
  g.ball.flight={
    kind:'rebound',from:shot.from,to:-1,points:0,
    x:shot.tx,y:shot.ty??3.05,z:shot.tz,tx:side*(.96+.70*carry),
    tz:shot.tz-Math.sign(shot.tz)*(.84+.64*carry),
    start:g.time,duration:.62,ty:1.46,lift:3.28+.43*carry
  }
  g.notice='投篮未中 · 争抢篮板'
  g.noticeAt=g.time
}

export function reboundPosition(fl,now){
  const u=Math.max(0,Math.min(1,(now-fl.start)/fl.duration))
  const y=fl.y??3.05
  return {x:fl.x+(fl.tx-fl.x)*u,z:fl.z+(fl.tz-fl.z)*u,
          y:y+(fl.ty-y)*u+(fl.lift??2.14)*u*(1-u)}
}

export function contestRebound(g,fl){
  const ball=reboundPosition(fl,g.time)
  const landed=g.time-fl.start>=fl.duration
  let best=Infinity,winner=null
  for(const p of g.players){
    const gap=Math.hypot(ball.x-p.x,ball.z-p.z)
    const phase=p.pose==='rebound'?(g.time-p.started)/(p.until-p.started):0
    const lift=jumpArc(phase),reach=jumpReach(phase)
    if(!landed&&(lift<.18||reach<.3||gap>.68+.43*reach||ball.y>1.65+.66*reach+.82*lift))continue
    const score=gap-.52*lift-.13*reach
    if(score<best){winner=p;best=score}
  }
  if(winner){
    const label=winner.team===g.players[fl.from].team?'进攻篮板':'防守篮板'
    takeBall(g,winner,(winner.team===0?'蓝队':'橙队')+'抢下'+label)
  }
}
