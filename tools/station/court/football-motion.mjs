// Shared match and presentation coordinates. The match may run at a lower
// tick rate than the camera, so sampling the ball never mutates the game.
import {goalBall} from './court-net.mjs'
const radius=.18
const goalLine=9.5,controlDepth=goalLine-.04
// Centre lines and tube radii in the Blender goalPost mesh.
const halfWidth=2.5,barHeight=2.35,postReach=radius+.046,barReach=radius+.049
export function overGoalLine(p){
  return (p.team?p.z:-p.z)>=goalLine
}
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x))
const mix=(a,b,t)=>a+(b-a)*t
function smooth(t){
  t=clamp(t)
  return t*t*(3-2*t)
}
function lerpPoint(a,b,t){
  return {x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),z:mix(a.z,b.z,t)}
}
function ahead(p,forward,side,y,fx=p.faceX??0,fz=p.faceZ??(p.team?1:-1)){
  return {x:p.x+fx*forward-fz*side,y,z:p.z+fz*forward+fx*side}
}

export function resetFootballPlayer(p){
  Object.assign(p,{faceX:0,faceZ:p.team?1:-1,foot:1,beat:0,beatRate:0,
    receivedAt:-10,catchPoint:null,bodyLoad:0,bodyImpact:0,bodyX:0,bodyZ:0,
    plantAt:-10,plantX:0,plantZ:0,accelerating:false,winded:false})
}

export function footballDive(p,now){
  if(p.pose!=='dive'||!Number.isFinite(p.started))return 0
  const t=now-p.started
  return smooth((t-.035)/.205)*(1-smooth((t-.41)/.26))
}

// Preview and release share the same world-space aim. Preserve the two
// keyboard corners (including diagonals), with finer control on a stick.
// Aiming tells you nothing about whether a shot will reach the frame.
export function footballAim(g,p,dx,power){
  const side=Math.sign(dx)*clamp((Math.abs(dx)-.10)/.60)
  const drive=clamp((power-55)/45)
  return {x:side*2.02,y:.50+.99*drive,z:p.team?goalLine:-goalLine}
}

function atFeet(p,now,g){
  if(p.role==='keeper'){
    const d=footballDive(p,now)
    return {x:p.x+p.hand*.8*d,y:1.02-.18*d,z:p.z+(p.team?1:-1)*(.40-.08*d)}
  }
  const beat=(p.beat||0)+(p.beatRate||0)*(now-g.time)
  const pace=clamp(Math.hypot(p.vx,p.vz)/4.8)
  const stride=.5-.5*Math.cos(beat*2*Math.PI)
  let side=(p.foot||1)*.19
  let reach=.4+.05*clamp(pace*3)+stride*pace*.45
  const lift=.027*pace*stride
  if(p.pose==='cross'&&p.until>p.started){
    const t=clamp((now-p.started)/(p.until-p.started))
    const foot=p.hand*(p.team?-1:1)
    side=mix(side,foot*.19,smooth((t-.13)/.60)) + foot*.20*Math.sin(Math.PI*t)*(2*t-1)
    reach=mix(reach,.47,Math.sin(Math.PI*t))
  }
  // In a shoulder challenge, shield rather than pushing through the defender.
  reach*=1-.28*(p.bodyLoad||0)
  for(const q of g.players){
    if(q===p)continue
    const x=q.x-p.x,z=q.z-p.z
    const depth=x*p.faceX+z*p.faceZ
    const offset=Math.abs(-x*p.faceZ+z*p.faceX-side)
    if(depth<=0||offset>=.45)continue
    const space=Math.sqrt(.45*.45-offset*offset)
    const shield=Math.max(.23,depth-space)
    reach=mix(reach,Math.min(reach,shield),smooth((.45-offset)/.14))
  }
  const pos=ahead(p,reach,side,radius+lift)
  pos.x=clamp(pos.x,-5.96,5.96)
  pos.z=clamp(pos.z,-controlDepth,controlDepth)
  return pos
}

function flightPoint(fl,now){
  const hit=fl.frame
  if(hit&&now>=hit.at)return {x:hit.x,y:hit.y,z:hit.z}
  const dt=now-fl.start,delay=fl.contact||0
  const from={x:fl.x,y:fl.y??radius,z:fl.z}
  if(dt<delay&&fl.origin)return lerpPoint(fl.origin,from,smooth(dt/delay))
  const t=clamp((dt-delay)/(fl.duration-delay))
  // Ground passes lose a little pace on the turf. Throws and shots
  // keep their horizontal momentum and follow a shallow arc.
  const pass=fl.kind==='pass',throwing=pass&&from.y>.6
  const travel=fl.loose?t*(2-t):pass&&!throwing?t+.17*t*(1-t):t
  const crest=fl.loose?0:pass?(throwing?.42:.06):.12+.18*clamp(((fl.power??70)-55)/45)
  return {x:mix(fl.x,fl.tx,travel),z:mix(fl.z,fl.tz,travel),
    y:mix(from.y,fl.ty??radius,t)+4*t*(1-t)*crest}
}

export function footballBall(g,now=g.time){
  const fl=g.ball.flight||g.finish
  if(fl){
    if(fl.overLine)return {...fl.origin}
    if(fl.frame&&now>=fl.frame.at){
      const h=fl.frame,t=now-h.at,d=.39*(1-Math.exp(-11*t))
      return {x:h.x+h.nx*d,y:Math.max(radius,h.y+h.ny*d-4.9*t*t),z:h.z-Math.sign(fl.tz)*d}
    }
    if(g.finish&&now>=fl.start+fl.duration){
      const t=now-fl.start-fl.duration
      if(fl.points>0)return goalBall(fl,t)
      const net=1-Math.exp(-11*t)
      const overRoof=fl.ty>barHeight&&Math.abs(fl.tx)<=halfWidth+barReach
      return {x:fl.tx,z:fl.tz+Math.sign(fl.tz)*(.86*net-.20*smooth((t-.21)/.36)),
        y:Math.max(overRoof?barHeight+radius:radius,fl.ty-4.9*t*t)}
    }
    return flightPoint(fl,now)
  }
  const p=g.players[g.ball.owner]
  if(!p)return {x:0,y:radius,z:0}
  const target=atFeet(p,now,g)
  if(!p.catchPoint)return target
  return lerpPoint(p.catchPoint,target,smooth((now-p.receivedAt)/p.catchDuration))
}

export function controlBall(g,p,at=footballBall(g)){
  g.ball.flight=null
  g.ball.owner=p.slot
  p.receivedAt=g.time
  p.catchPoint=at
  const gap=Math.hypot(at.x-p.x,at.z-p.z)
  p.catchDuration=clamp(.10+.09*gap,.13,.30)
  if(p.role==='field'){
    const side=(at.z-p.z)*p.faceX-(at.x-p.x)*p.faceZ
    if(Math.abs(side)>.08)p.foot=Math.sign(side)
    p.beat=Math.round(p.beat)
  }
}

function releasePoint(p,fl){
  const point=p.role==='keeper'?ahead(p,.62,0,1.16,fl.fx,fl.fz):
    ahead(p,.47,.19*fl.foot,radius,fl.fx,fl.fz)
  if(fl.kind!=='kick')return point
  // Rechecked throughout the wind-up. A runner may drift over the line
  // before contact. Do not send an invalid shot back through the post.
  if(fl.overLine||overGoalLine(p)){
    fl.overLine=true
    fl.points=0
    fl.duration=fl.contact+.05
    fl.tx=fl.origin.x
    return fl.origin
  }
  // A legal close-range strike can extend the boot past the line. Keep
  // its release on the pitch, without imposing a minimum shooting angle.
  point.z=clamp(point.z,-controlDepth,controlDepth)
  return point
}

const passTime=d=>clamp(.094+.039*d,.17,.84)

// Estimate where a runner can arrive, including the first accelerating or
// braking steps. Two refinements account for the longer diagonal to a run.
// Re-use this forecast when a bot weighs the lane before releasing a pass.
export function passLead(p,target,contact=.115){
  const input=Math.hypot(target.dx,target.dz)
  const running=target.sprint&&!target.winded&&target.energy>4&&input>.1
  const keeper=target.role==='keeper'
  const speed=(keeper?(running?4.15:3.2):running?5.36:3.68)/Math.max(1,input)
  const vx=target.dx*speed,vz=target.dz*speed
  const brake=input<.04||vx*target.vx+vz*target.vz<0
  const change=Math.hypot(vx-target.vx,vz-target.vz)/(brake?38:running?18:22)
  let x=target.x,z=target.z
  for(let n=0;n<2;n++){
    const time=contact+passTime(Math.hypot(x-p.x,z-p.z))
    const blend=change>time?time*time/(2*change):time-change*.5
    x=clamp(target.x+target.vx*(time-blend)+vx*blend,-5.85,5.85)
    z=clamp(target.z+target.vz*(time-blend)+vz*blend,-9.38,9.38)
  }
  if(keeper){
    x=clamp(x,-2.65,2.65)
    const sign=target.team?-1:1
    z=sign*clamp(sign*z,6.5,9.38)
  }
  return {x,z}
}

export function footballFlight(g,p,fl){
  const pass=fl.kind==='pass'
  fl.start??=g.time
  fl.origin=footballBall(g)
  fl.contact??=pass?.115:.17
  if(pass){
    const receiver=g.players[fl.to]
    const lead=passLead(p,receiver,fl.contact)
    fl.tx=clamp(fl.tx+lead.x-receiver.x,-5.85,5.85)
    fl.tz=clamp(fl.tz+lead.z-receiver.z,-9.38,9.38)
    fl.ty=receiver.role==='keeper'?1.02:radius
    if(receiver.role==='field'&&(receiver.team?1:-1)*(fl.tz-receiver.z)>.68)fl.through=true
  }else fl.ty??=1.2
  const dx=fl.tx-p.x,dz=fl.tz-p.z,distance=Math.hypot(dx,dz)
  fl.foot=p.foot||1
  fl.fx=distance>.01?dx/distance:p.faceX
  fl.fz=distance>.01?dz/distance:p.faceZ
  // A driven finish takes longer to charge but gives the keeper less time.
  const pace=1-.21*clamp(((fl.power??70)-70)/30,-.5,1)
  fl.duration??=fl.contact+(pass?passTime(distance):clamp(.41+.036*distance,.52,1.04)*pace)
  return Object.assign(fl,releasePoint(p,fl))
}

// Keep the body and the ball on the same turn arc, including a keyboard
// reversal. Turning at pace takes longer than opening up from a standstill.
function turn(p,x,z,maxAngle){
  if(Math.abs(x)+Math.abs(z)<.01)return
  const old=Math.atan2(p.faceX,p.faceZ)
  const delta=Math.atan2(x*p.faceZ-z*p.faceX,x*p.faceX+z*p.faceZ)
  const yaw=old+clamp(delta,-maxAngle,maxAngle)
  p.faceX=Math.sin(yaw)
  p.faceZ=Math.cos(yaw)
}

function limit(p){
  const keeper=p.role==='keeper'
  const width=keeper?2.65:5.9
  const x=clamp(p.x,-width,width)
  const z=keeper?(p.team?-1:1)*clamp(p.z*(p.team?-1:1),6.5,9.5):clamp(p.z,-9.8,9.8)
  if(x!==p.x){p.x=x;if(p.vx*x>0)p.vx=0}
  if(z!==p.z){if((p.z-z)*p.vz>0)p.vz=0;p.z=z}
}

function move(g,p,dt){
  const t=g.time,fl=g.ball.flight
  const owner=g.ball.owner===p.slot,keeper=p.role==='keeper'
  if(p.pose!=='idle'&&t>=p.until){
    if(p.pose==='cross')p.foot=p.hand*(p.team?-1:1)
    p.pose='idle'
  }
  if(p.catchPoint&&t-p.receivedAt>=p.catchDuration)p.catchPoint=null
  const pose=p.pose
  const phase=pose==='idle'?1:clamp((t-p.started)/(p.until-p.started))
  const direction=p.team?1:-1
  const input=Math.hypot(p.dx,p.dz)
  if(p.energy<=4)p.winded=true
  if(p.energy>=22)p.winded=false
  const running=p.sprint&&!p.winded&&input>.1&&pose==='idle'&&!(keeper&&owner)
  const speed=keeper?(owner?2.3:running?4.15:3.2):
    owner?(running?4.68:3.18):(running?5.36:3.68)
  const scale=speed/Math.max(1,input)
  let ax=p.dx*scale,az=p.dz*scale
  const wasMoving=Math.hypot(p.vx,p.vz)
  const releasing=pose==='kick'||pose==='pass'
  if(releasing){
    const recovery=.045+.64*smooth((phase-.55)/.45)
    ax*=recovery
    az*=recovery
  }else if(pose==='cross'){
    const cut=smooth((phase-.12)/.28)*(1-smooth((phase-.63)/.37))
    ax=.16*ax+p.hand*(4.7*cut-1.5*(1-smooth(phase/.19)))
    az=.54*az+direction*.71*cut
  }else if(pose==='dash'){
    const burst=3.85+2.65*Math.sin(Math.PI*phase)
    ax=(p.cutX||0)*burst
    az=(p.cutZ??direction)*burst
  }else if(pose==='steal'){
    ax*=.32;az*=.32
  }

  const braking=input<.04||ax*p.vx+az*p.vz<0||releasing
  if(braking&&wasMoving>2.3&&t-p.plantAt>.23){
    p.plantAt=t;p.plantX=p.vx/wasMoving;p.plantZ=p.vz/wasMoving
  }
  const accel=pose==='dash'||pose==='cross'?45:braking?38:running?18:22
  const amount=Math.min(1,dt*accel/Math.max(.001,Math.hypot(ax-p.vx,az-p.vz)))
  const vx=mix(p.vx,ax,amount),vz=mix(p.vz,az,amount)
  if(pose==='dive'){
    // One push from the outside leg followed by a landing, never a
    // constant-speed slide for the entire duration of the animation.
    const age=t-p.started
    const travel=1.24*p.hand*(smooth((age-.015)/.29)-smooth((age-dt-.015)/.29))
    p.x+=travel
    p.vx=travel/dt
    p.vz=0
  }else{
    p.x+=(p.vx+vx)*.5*dt
    p.z+=(p.vz+vz)*.5*dt
    p.vx=vx;p.vz=vz
  }
  limit(p)
  if(releasing&&fl?.from===p.slot&&fl.contact>0){
    const left=fl.contact-(t-dt-fl.start)
    turn(p,fl.fx,fl.fz,Math.PI*dt/fl.contact)
    if(left>0)Object.assign(fl,releasePoint(p,fl))
  }else if(keeper)turn(p,0,direction,dt*14)
  else if(pose==='cross')turn(p,.18*p.hand,direction,dt*10)
  else if(!releasing){
    if(Math.hypot(p.vx,p.vz)>.18)turn(p,p.vx,p.vz,dt*(wasMoving>3?8:12.5))
    else if(!owner){
      const target=g.players[g.ball.owner]
      turn(p,(target?.x??fl?.tx??p.x)-p.x,(target?.z??fl?.tz??p.z)-p.z,dt*9)
    }
  }
  p.accelerating=!!running
  p.energy=clamp(p.energy+(running?-13:pose==='idle'?8:0)*dt,0,100)
  p.bodyLoad*=Math.exp(-dt*12)
  p.bodyImpact*=Math.exp(-dt*16)
}

// Resolve the inward component only. Running along a defender's shoulder
// preserves the cut. An idle opponent or a goalkeeper can hold position.
function separate(a,b){
  const gap=.69
  let x=b.x-a.x,z=b.z-a.z
  const d=Math.hypot(x,z)
  if(d>=gap)return
  if(d<.00001){x=a.slot<b.slot?1:-1;z=0}
  else{x/=d;z/=d}
  const av=Math.max(0,a.vx*x+a.vz*z),bv=Math.max(0,-b.vx*x-b.vz*z)
  const aMove=(.08+av)*(a.role==='keeper'?.24:1)
  const bMove=(.08+bv)*(b.role==='keeper'?.24:1)
  const push=(gap-d)
  const aPush=push*aMove/(aMove+bMove)
  a.x-=aPush*x;a.z-=aPush*z
  b.x+=(push-aPush)*x;b.z+=(push-aPush)*z
  a.vx-=av*x;a.vz-=av*z
  b.vx+=bv*x;b.vz+=bv*z
  limit(a);limit(b)
  const hit=clamp((av+bv)/4.4)
  const pressure=clamp(.21+.7*hit+push)
  if(pressure>=a.bodyLoad){a.bodyX=-x;a.bodyZ=-z;a.bodyLoad=pressure}
  if(pressure>=b.bodyLoad){b.bodyX=x;b.bodyZ=z;b.bodyLoad=pressure}
  a.bodyImpact=Math.max(a.bodyImpact,hit)
  b.bodyImpact=Math.max(b.bodyImpact,hit)
}

function integrate(g,dt){
  for(const p of g.players)move(g,p,dt)
  for(let n=0;n<4;n++){
    for(let i=0;i<g.players.length;i++){
      for(let j=i+1;j<g.players.length;j++)separate(g.players[i],g.players[j])
    }
  }
  for(const p of g.players){
    const speed=Math.hypot(p.vx,p.vz)
    p.beatRate=Math.min(2.68,speed/(1.29+.14*speed))
    p.beat+=p.beatRate*dt
    if(p.beat>1000)p.beat%=1
  }
}

// Sweep the relative motion of boot and ball over one integration step.
// The first body in the lane matters even on a long, fast ground pass.
function cutOut(g,fl,dt){
  const elapsed=g.time-fl.start-(fl.contact||0)
  if(elapsed<0)return false
  const shot=fl.kind==='kick'
  const team=g.players[fl.from].team
  const step=Math.min(dt,elapsed)
  const a=flightPoint(fl,g.time-step),b=flightPoint(fl,g.time)
  let winner,first=Infinity
  for(const p of g.players){
    const keeper=p.role==='keeper'
    if(!fl.loose&&p.team===team)continue
    const age=g.time-p.started
    const reaching=p.pose==='steal'&&age>=.015&&age<.23
    if(shot&&(!reaching||keeper))continue
    const x=a.x-p.x+p.vx*step,z=a.z-p.z+p.vz*step
    const dx=b.x-p.x-x,dz=b.z-p.z-z
    const t=clamp(-(x*dx+z*dz)/Math.max(.000001,dx*dx+dz*dz))
    const d=Math.hypot(x+dx*t,z+dz*t)
    const reach=fl.loose?.73:reaching?.97:keeper?.59:.39
    if(d>reach||mix(a.y,b.y,t)>(keeper?1.86:reaching?1:.67))continue
    const arrival=t+d*.025
    if(arrival<first){first=arrival;winner=p}
  }
  if(!winner)return false
  controlBall(g,winner,b)
  if(winner.team!==team)g.clock=16
  g.notice=fl.loose?'抢到第二落点':shot?'伸脚封堵':'拦截传球'
  g.noticeAt=g.time
  return true
}

function completePass(g,fl,dt){
  if(cutOut(g,fl,dt)||fl.loose||g.time<fl.start+fl.duration-1e-8)return
  const target=g.players[fl.to],at=flightPoint(fl,g.time)
  if(Math.hypot(target.x-at.x,target.z-at.z)<=1.04){
    controlBall(g,target,at)
    g.notice=fl.through?'前插接应':'传球到位'
  }else{
    // A late reversal or a checked run can miss the ball. Let it roll to
    // rest in play where either team can recover it, keeping the same
    // owner / flight contract for the renderer and server snapshots.
    const x=at.x-fl.x,z=at.z-fl.z
    const run=Math.min(.33,1.22/Math.max(.01,Math.hypot(x,z)))
    Object.assign(fl,at,{start:g.time,contact:0,duration:.49,loose:true,
      tx:clamp(at.x+run*x,-5.82,5.82),tz:clamp(at.z+run*z,-9.38,9.38),ty:radius})
    g.notice='传球落空 · 争抢落点'
  }
  g.noticeAt=g.time
}

// Sweep the ball centre against the finite tubes, expanded by its radius.
// An upright needs only the x/z projection. Include the upper end caps at
// the joints. Keep the first hit so the keeper can beat it to the ball.
function frameContact(fl,start,end){
  // A step can straddle boot contact. The direction changes there.
  const launch=fl.start+(fl.contact||0)
  if(start<launch&&launch<end)return frameContact(fl,start,launch)||frameContact(fl,launch,end)
  const a=flightPoint(fl,start),b=flightPoint(fl,end)
  if(Math.min(Math.abs(fl.tz-a.z),Math.abs(fl.tz-b.z))>barReach)return null
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,z=a.z-fl.tz
  let best=Infinity,hit=null
  function sweep(x,y,vx,vy,r,part){
    const c=x*x+y*y+z*z-r*r
    const dot=x*vx+y*vy+z*dz
    const disc=dot*dot-c*(vx*vx+vy*vy+dz*dz)
    if(dot>=0||disc<0)return
    const t=c<=0?0:c/(Math.sqrt(disc)-dot)
    if(t>1+1e-10||t>=best)return
    const p=lerpPoint(a,b,t)
    if(part==='post'&&p.y>barHeight||part==='bar'&&Math.abs(p.x)>halfWidth)return
    const rx=x+vx*t,ry=y+vy*t,rz=z+dz*t
    const scale=1/Math.max(1e-8,Math.hypot(rx,ry,rz))
    // A controlled ball can already rest against a post at the first read.
    if(c<0){
      const push=r*scale-1
      p.x+=rx*push;p.y+=ry*push;p.z+=rz*push
    }
    best=t
    hit={...p,at:mix(start,end,t),part,nx:rx*scale,ny:ry*scale}
  }
  const high=Math.max(a.y,b.y)>=barHeight-barReach
  for(const side of [-1,1]){
    const x=a.x-side*halfWidth
    sweep(x,0,dx,0,postReach,'post')
    if(high)sweep(x,a.y-barHeight,dx,dy,barReach,'corner')
  }
  if(high)sweep(0,a.y-barHeight,0,dy,barReach,'bar')
  return hit
}

// Show a geometric warning for the current angle. No opponent read or
// future player positions are used. The simulation still resolves the kick.
export function postInPath(g,p,target,power){
  if(Math.abs(p.x)+1<halfWidth-postReach)return false
  const fl=footballFlight(g,p,{kind:'kick',tx:target.x,ty:target.y,tz:target.z,power})
  return !fl.overLine&&!!frameContact(fl,fl.start,fl.start+fl.duration)
}

function catchShot(g,fl,k,dt){
  const dir=k.team?1:-1
  // A shot must reach the keeper's actual depth. Sweep the whole tick
  // so a fast shot cannot tunnel, and a late dive cannot reach behind.
  const before=flightPoint(fl,g.time-dt),after=flightPoint(fl,g.time)
  const near=(before.z-k.z)*dir,far=(after.z-k.z)*dir
  const allowance=Math.abs(k.z)>goalLine-barReach?0:.09
  if(near<-.06||far>allowance||g.time-fl.start<(fl.contact||0))return false
  const part=clamp(near/Math.max(.001,near-far))
  const at=lerpPoint(before,after,part)
  const instant=g.time-(1-part)*dt
  const reach=footballDive(k,instant)
  const lateral=at.x-(k.x-k.vx*(g.time-instant))
  const toward=lateral*k.hand
  const span=.57-.15*reach
  if(toward< -span||toward>span+.87*reach||at.y>1.97-.21*reach)return false
  controlBall(g,k,at)
  g.notice=(k.team?'橙':'蓝')+'队门将'+(reach>.18?'飞扑救险！':'稳稳接住！')
  g.noticeAt=g.time
  return true
}

function finishShot(g,fl,dt){
  const team=g.players[fl.from].team
  const keeper=g.players.find(p=>p.team!==team&&p.role==='keeper')
  if(!fl.overLine){
    const hit=frameContact(fl,Math.max(fl.start,g.time-dt),Math.min(g.time,fl.start+fl.duration))
    if(hit)fl.frame=hit
    if(cutOut(g,fl,dt)||catchShot(g,fl,keeper,dt))return
  }
  if(!fl.frame&&g.time-fl.start<fl.duration-1e-8)return
  if(fl.frame||Math.abs(fl.tx)>halfWidth||fl.ty>barHeight)fl.points=0
  g.ball.flight=null
  g.finish=fl
  g.noticeAt=g.time
  for(const p of g.players){
    p.vx=p.vz=p.beatRate=0
    p.accelerating=false
  }
  if(!fl.points){
    g.ball.owner=keeper.slot
    g.notice=fl.overLine?'越过底线 · 球门球':fl.frame?
      (fl.frame.part==='post'?'击中门柱 · 球门球':'击中横梁 · 球门球'):'射门偏出 · 球门球'
    g.restartAt=g.time+.48
    g.reset=.76
    return
  }
  g.score[team]++
  g.ball.owner=g.players.find(p=>p.team!==team&&p.role==='field').slot
  const side=(team?'橙':'蓝')+'队'
  g.notice=side+'进球！'
  g.restartAt=g.time+.68
  g.reset=1.7
  if(g.score[team]>=3){
    g.winner=team
    g.reset=5
    g.notice=side+'赢得比赛！5秒后再开一局'
  }
}

export function advanceFootball(g,dt){
  if(dt<=0)return
  const steps=Math.ceil(dt/.025),step=dt/steps
  const end=g.time
  for(let i=0;i<steps;i++){
    g.time=end-(steps-i-1)*step
    integrate(g,step)
    const fl=g.ball.flight
    if(fl?.kind==='pass')completePass(g,fl,step)
    else if(fl)finishShot(g,fl,step)
    if(g.reset>0)break
  }
  g.time=end
}
