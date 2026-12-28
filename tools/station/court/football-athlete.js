import {uniformStyle} from './avatar-options.mjs'
import * as T from './vendor/three.js'
import {footballDive,footballBall} from './football-motion.mjs'

const vec=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const clamp=x=>Math.max(0,Math.min(1,x))
const mix=(a,b,u)=>a+(b-a)*u
const ease=x=>clamp(x)**2*(3-2*clamp(x))
const ramp=(x,a,b)=>ease((x-a)/(b-a))
const pulse=(x,a,b,c)=>ramp(x,a,b)*(1-ramp(x,b,c))
const down=vec(0,-1,0)
const rigs=new WeakMap()

function kit(model,p){
  const variant=uniformStyle(model.userData.uniform)
  const {torso,arms,legs}=model.userData.sportRig
  const body=torso.parent
  const head=torso.children.find(o=>o.isGroup&&o.position.y>.35)
  const material=color=>new T.MeshLambertMaterial({color})
  const team=material(p.team?0xff6b20:0x1d67d5)
  const socks=material(p.team?0x25314c:0xf1f5ff)
  const edge=variant?material(variant.edge):team
  const boot=material(variant?.boot??[0x12304a,0xe8412a,0x263035,0x8adc45,0x10202d,0xffce31][p.slot%6])
  const ring=new T.CylinderGeometry(1,1,1,14,1,true)
  function cuff(parent,mat,y,width,height){
    const m=new T.Mesh(ring,mat)
    m.position.y=y
    m.scale.set(width,height,width*.97)
    parent.add(m)
  }
  for(const {knee,calf,ankle} of legs){
    calf.material=socks
    cuff(knee,edge,-.073,.093,.024)
    cuff(knee,edge,-.11,.09,.009)
    ankle.children[0].material=boot
  }
  if(p.slot%3===0){
    const shoulder=arms[0].shoulder
    cuff(shoulder,material(0xffde41),-.126,.09,.047)
    cuff(shoulder,material(0x183352),-.12,.091,.01)
  }
  if(p.role==='keeper'){
    const glove=material(variant?.tape??0xf9fbff)
    const pad=material(variant?.deep??0x143352)
    for(const {elbow,palm,thumb,wrist} of arms){
      palm.material=thumb.material=glove
      palm.scale.set(.083,.107,.065)
      thumb.scale.set(.043,.059,.04)
      wrist.visible=true
      wrist.material=pad
      wrist.scale.set(.074,.043,.065)
      cuff(elbow,edge,-.17,.076,.022)
    }
  }
  const state={body,head,arms,legs,torso,phase:0,run:0,side:0,forward:0,turn:0,load:0,
    surge:0,impact:0,hitX:0,hitZ:0,carry:0,yaw:model.rotation.y,feet:[{},{}]}
  rigs.set(model,state)
  return state
}

// Endpoints live in the pelvis (legs) or shirt (arms) frame. Preserve the
// original bone lengths and keep each knee and elbow on its own side.
function reach(root,hinge,target,pole,length){
  const axis=target.sub(root.position)
  const a=-hinge.position.y,b=length
  const d=Math.min(a+b-.0001,Math.max(Math.abs(a-b)+.001,axis.length()))
  axis.normalize()
  const along=(a*a-b*b+d*d)/(2*d)
  const joint=pole.addScaledVector(axis,-pole.dot(axis))
  joint.setLength(Math.sqrt(Math.max(0,a*a-along*along))).addScaledVector(axis,along)
  root.quaternion.setFromUnitVectors(down,joint.clone().normalize())
  const inv=root.quaternion.clone().invert()
  const lower=axis.multiplyScalar(d).sub(joint).applyQuaternion(inv)
  hinge.quaternion.setFromUnitVectors(down,lower.normalize())
}

function stride(phase,cycle,run,side,forward,lateral){
  const t=(phase+(side>0?.5:0))%1
  const planted=.48-.27*run
  const u=clamp((t-planted)/(1-planted))
  // Match both position and ground velocity at toe-off and heel strike.
  const travel=cycle*(ease(u)-t+planted*.5)*run
  const swing=Math.sin(u*Math.PI)**2*run
  return {
    contact:t<planted,
    point:vec(side*(.14+.035*Math.abs(lateral))+lateral*travel*.45,
      .096+swing*(.086+.135*run)*(1-.42*Math.abs(lateral)),forward*travel),
    roll:swing*(1.13-1.54*u)
  }
}

// A boot stays planted in world space while the hips turn over it.
// Let go when a tackle, change of pace or packet correction moves it too far.
function anchorFoot(model,foot,placement,active){
  if(!active){foot.anchor=null;return}
  const world=placement.clone().applyQuaternion(model.quaternion).add(model.position)
  if(!foot.anchor)foot.anchor=world
  const correction=foot.anchor.clone().sub(world)
  correction.y=0
  if(correction.lengthSq()>.012){foot.anchor=null;return}
  placement.add(correction.applyQuaternion(model.quaternion.clone().invert()))
}

function localBall(model,position){
  return vec(position.x,position.y,position.z).sub(model.position).applyQuaternion(model.quaternion.clone().invert())
}

export function animateFootball(model,p,g,now,dt,distance){
  const r=rigs.get(model)||kit(model,p)
  const {body,torso,head}=r
  const keeper=p.role==='keeper',owner=g.ball.owner===p.slot&&!g.finish
  const flight=g.ball.flight
  const fl=flight?.from===p.slot?flight:null
  const pose=p.pose
  const age=Math.max(0,now-(p.started??now))
  const t=clamp(age/Math.max(.01,p.until-(p.started??now)))
  const pass=pose==='pass',shot=pose==='kick'
  const strike=shot||pass&&!keeper
  const contact=fl?.contact??(shot?.17:.115)
  const foot=-(fl?.foot||p.foot||1)
  const yaw=model.rotation.y,c=Math.cos(yaw),s=Math.sin(yaw)
  const turn=yaw-r.yaw
  r.yaw=yaw
  const speed=Math.hypot(p.vx,p.vz)
  const accel=1-Math.exp(-dt*18)
  const waiting=g.reset>0
  if(waiting||distance>1){
    r.side=r.forward=r.run=r.turn=r.surge=r.load=r.hitX=r.hitZ=r.impact=0
    for(const foot of r.feet)foot.anchor=null
  }else{
    r.run=mix(r.run,clamp(speed/3.28),accel)
    r.surge=mix(r.surge,Number(!!(p.accelerating||p.sprint)&&speed>3),accel)
    r.side=mix(r.side,(p.vx*c-p.vz*s)/Math.max(.12,speed),accel)
    r.forward=mix(r.forward,(p.vz*c+p.vx*s)/Math.max(.12,speed),accel)
    const rate=Math.atan2(Math.sin(turn),Math.cos(turn))/Math.max(.001,dt*9)
    r.turn=mix(r.turn,Math.max(-1,Math.min(1,rate)),1-Math.exp(-dt*11))
    r.hitX=mix(r.hitX,(p.bodyX||0)*c-(p.bodyZ||0)*s,accel)
    r.hitZ=mix(r.hitZ,(p.bodyZ||0)*c+(p.bodyX||0)*s,accel)
    r.load=mix(r.load,clamp(p.bodyLoad||0),accel)
    r.impact=mix(r.impact,clamp(p.bodyImpact||0),accel)
  }
  const cycle=.91+.89*r.run+.42*r.surge
  if(!waiting)r.phase=(r.phase+Math.min(distance,dt*7.4)/cycle)%1
  const drive=pose==='dash'?pulse(t,0,.42,1):0
  const cross=pose==='cross'?pulse(t,0,.46,1):0
  const poke=pose==='steal'?pulse(t,0,.47,1):0
  const dive=keeper&&pose==='dive'&&p.started!=null?footballDive(p,now):0
  const diveSide=(p.hand||1)*(p.team?1:-1)
  const contactAge=age-contact
  const kick=strike?ramp(age,0,contact*.63)*(1-ramp(t,.67,1)):0
  // Change the backswing and follow-through, keeping the actual boot /
  // ball contact frame fixed for both a placed shot and a full drive.
  const force=shot&&fl?.power!=null?.78+.39*clamp((fl.power-55)/45):1
  const wind=strike?force*pulse(age,0,contact*.54,contact):0
  const follow=strike?force*pulse(contactAge,0,shot?.111:.071,shot?.31:.225):0
  const plant=p.plantAt==null?0:pulse(now-p.plantAt,0,.066,.245)
  const plantX=(p.plantX||0)*c-(p.plantZ||0)*s
  const plantZ=(p.plantZ||0)*c+(p.plantX||0)*s
  const hold=keeper&&(owner||pass)
  const throwing=keeper&&pass?ramp(age,0,contact)*(1-ramp(t,.5,1)):0
  r.carry=mix(r.carry,Number(hold),1-Math.exp(-dt*29))
  const run=r.run*(1-kick)*(1-poke)*(1-dive)*(1-.68*cross)
  const sway=Math.sin(2*Math.PI*(r.phase+.11))*run
  const beat=(p.beat||0)+(p.beatRate||0)*(now-g.time)
  const touch=owner&&!keeper?1-ease(Math.abs(beat-Math.round(beat))/.29):0
  const exitFoot=pose==='cross'?(p.hand||1)*(p.team?1:-1):foot
  const strikeSide=foot*(kick+poke*.82)
  const collision=r.load*.64+r.impact*.36
  const hipX=-strikeSide*.046+.028*sway-.06*plantX*plant+.069*collision*r.hitX
  const hipZ=.062*collision*r.hitZ+.052*poke-.037*plantZ*plant
  const breath=.004*Math.sin(now*3.2+p.slot)
  let hipY=.665+breath-.058*Number(keeper)-.032*run-.035*kick-.059*poke-.071*plant-.047*cross-.055*collision
  const carrying=owner&&!keeper
  const worldBall=owner||keeper&&pass?footballBall(g,now):null
  const groundBall=carrying?localBall(model,worldBall):null

  const bootBall=strike&&fl?localBall(model,fl):vec(.19*foot,.18,.47)
  for(let i=0;i<r.legs.length;i++){
    const {side,hip}=r.legs[i]
    const footState=r.feet[i]
    const {point,contact:stance,roll}=stride(r.phase,cycle,run,side,r.forward,r.side)
    point.x+=side*(keeper?.076:.017*collision)
    point.z+=side*.043*(1-run)
    point.x+=plantX*plant*(plantX*side>0?.104:.025)
    point.z+=plantZ*plant*.12
    let pitch=roll,open=side*.09
    const active=side===foot
    if(carrying&&(active||side===exitFoot)){
      const transfer=ramp(t,.32,.78)
      const share=exitFoot===foot?1:active?1-transfer:transfer
      const tap=Math.max(touch,cross)*share
      const reach=Math.min(.216,Math.max(-.04,groundBall.z-.37))
      const width=Math.max(.076,Math.min(.28,side*groundBall.x))
      point.lerp(vec(side*width,.118+.035*run,reach),tap)
      pitch=mix(pitch,-.09,tap)
      open+=side*.65*cross
    }
    if(active&&strike){
      // Inside-of-the-boot passes open the ankle. Shots drive the laces
      // into the back of the ball and follow through above the grass.
      const setup=vec(side*.175,.115,-.015)
      const contactTarget=vec(side*Math.max(.09,Math.min(.26,side*bootBall.x))+(pass?side*.08:0),
        .138,Math.min(.225,Math.max(.055,bootBall.z-(pass?.259:.373))))
      setup.lerp(contactTarget,ramp(age,.56*contact,contact))
      setup.y+=(shot?.236:.126)*wind+(shot?.231:.105)*follow
      setup.z-=(shot?.337:.224)*wind
      setup.z+=(shot?.268:.155)*follow
      point.lerp(setup,kick)
      open+=side*(pass?.87:.07)*kick
      pitch=mix(pitch,.75*wind-.33*follow-.07,kick)
    }else if(!active&&kick){
      point.lerp(vec(side*.177,.096,.09),kick)
      open-=side*.13*kick
      pitch*=1-kick
    }
    if(poke){
      point.lerp(active?vec(side*.165,.149,.346):vec(side*.20,.096,-.154),poke)
      pitch=mix(pitch,active?-.17:0,poke)
      open+=side*.29*poke
    }
    if(carrying&&active&&!strike&&groundBall.z>.18){
      // Follow the trapped ball on a tackle instead of kicking through it.
      const toe=Math.max(-.035,groundBall.z-.363)
      point.z=Math.min(point.z,toe)
    }
    anchorFoot(model,footState,point,stance&&run>.36&&!(carrying&&active)&&!(kick||poke||cross||dive||plant))
    const dx=point.x-hipX-hip.position.x,dz=point.z-hipZ
    const extension=Math.sqrt(Math.max(.11,.567**2-dx*dx-dz*dz))
    // Let a high follow-through use its reach limit rather than pulling the
    // planted side into a deep squat. Both feet share one pelvis.
    if(!active||!(kick||poke))hipY=Math.min(hipY,point.y-hip.position.y+extension)
    footState.point=point
    footState.pitch=pitch
    footState.open=open
  }
  const launch=pose==='dive'?pulse(age,.034,.233,.52):0
  body.position.set(hipX+.125*diveSide*dive,hipY+.114*launch-.118*dive,hipZ+.046*throwing)
  body.rotation.z=-diveSide*1.079*dive
  for(let i=0;i<r.legs.length;i++){
    const {side,hip,knee,ankle}=r.legs[i]
    const {point,pitch,open}=r.feet[i]
    point.sub(body.position)
    if(dive){
      const trailing=side!==diveSide
      point.applyQuaternion(body.quaternion.clone().invert())
      point.lerp(vec(side*.206,trailing?-.534:-.407,trailing?-.136:.138),dive)
      point.y+=.326*dive*(1-dive)
    }
    reach(hip,knee,point,vec(side*.13+.25*open,0,1),-ankle.position.y)
    const sole=new T.Quaternion().setFromEuler(new T.Euler(pitch,open,-body.rotation.z*(1-dive),'ZYX'))
    ankle.quaternion.copy(hip.quaternion).multiply(knee.quaternion).invert().multiply(sole)
  }

  const bend=.061+.175*run+.068*r.surge+.126*drive+.125*poke+.101*plant+.17*Number(keeper)+.17*throwing
  torso.rotation.set(bend-.16*wind+.123*follow+.17*r.hitZ*collision,
    -.156*sway+foot*(.32*wind-.395*follow)+.12*r.turn+.19*foot*cross+.13*r.hitX*collision,
    -.078*sway-.13*r.side*run-.14*r.turn+.15*strikeSide-.16*r.hitX*collision+.112*plantX*plant)
  // Rotate around the belt instead of separating the shirt from the shorts.
  torso.position.set(0,.215,0).applyQuaternion(torso.quaternion)
  torso.position.y+=.046
  if(head){
    head.rotation.set(-.72*torso.rotation.x+(owner?.127:.01)-.12*dive,
      -.69*torso.rotation.y+.24*r.turn,-.57*torso.rotation.z+diveSide*.21*dive)
  }

  const handTarget=keeper&&hold&&(!pass||age<=contact)?localBall(model,worldBall):null
  if(handTarget){
    handTarget.sub(body.position).applyQuaternion(body.quaternion.clone().invert())
    handTarget.sub(torso.position).applyQuaternion(torso.quaternion.clone().invert())
  }
  for(const {side,shoulder,elbow,grip} of r.arms){
    const guarding=keeper?1:0
    const swing=side*sway
    const spread=.364+.049*run+.106*guarding+.17*kick+.119*poke+.07*cross
    const forward=.108+.084*run+.253*swing+.13*guarding
    const wrist=vec(side*spread,-.249+.068*run+.089*swing+.09*guarding,forward)
    wrist.x-=.077*collision*r.hitX+.062*r.turn
    wrist.z+=side*foot*(.23*wind-.21*follow-.142*poke)
    wrist.y+=kick*(side===foot?.078:.235)+.156*poke+.105*collision
    if(keeper){
      const reachPoint=vec(side*.143,.622,.175)
      wrist.lerp(reachPoint,dive)
      const catchPoint=handTarget||vec(side*.012,.118,.46)
      const target=catchPoint.clone().add(vec(side*.165,-.028,-.054))
      const catching=owner?1:Math.max(r.carry,throwing)
      wrist.lerp(target,catching)
    }
    reach(shoulder,elbow,wrist,vec(side*.78,-1,-.72),-grip)
  }
  return owner?vec(worldBall.x,worldBall.y,worldBall.z):null
}
