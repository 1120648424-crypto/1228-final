import {uniformStyle} from './avatar-options.mjs'
import {uniformBand} from './avatar-kit.js'
import {uniformWeave} from './kit-art.js'
import {RIM_Z} from './hoops-half.mjs'
import {advanceStride} from './hoops-stride.mjs'
import {finishMotion,glassFront,jumpArc,jumpReach} from './hoops-air.mjs'
import * as T from './vendor/three.js'
import kitData from './blender/sports.mjs'
import {asset} from './blender-kit.js'

const Y = new T.Vector3(0,1,0)
const vec = (x,y,z)=>new T.Vector3(x,y,z)
const sat = x=>Math.max(0, Math.min(1,x))
const ease = x=>sat(x)**2 * (3-2*sat(x))
const mix = (a,b,t)=>a+(b-a)*t
const wave = x=>Math.sin(Math.PI*sat(x))
const cloth = color=>new T.MeshLambertMaterial({color})

function child(parent,object,x=0,y=0,z=0){
  parent.add(object)
  object.position.set(x,y,z)
  return object
}

// Elliptical cross sections, with an unwrapped U axis for the two sides of the jersey.
function loft(parent,mat,rows,n=16,folds=0){
  const pos=[],uv=[],index=[]
  for(let i=0;i<rows.length;i++){
    const [y,w,d=w,z=0]=rows[i]
    for(let j=0;j<=n;j++){
      const a=(j/n-.25)*Math.PI*2
      const pleat=folds*(Math.sin(12*a+1.8*y)+.6*Math.cos(19*a-4*y)+.44*Math.sin(6*a+13*y))
      pos.push((w+pleat)*Math.sin(a),y,(d+pleat)*Math.cos(a)+z)
      uv.push(j/n,(y-rows[0][0])/(rows.at(-1)[0]-rows[0][0]))
      const k=i*(n+1)+j
      if(i&&j)index.push(k-n-2,k-n-1,k,k-n-2,k,k-1)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(index)
  g.computeVertexNormals()
  return child(parent,new T.Mesh(g,mat))
}

function jersey(team,slot,variant){
  const cv=document.createElement('canvas')
  cv.width=1024;cv.height=512
  const c=cv.getContext('2d')
  const grad=c.createLinearGradient(0,0,0,512)
  grad.addColorStop(0,team?'#ff7836':'#1774f3')
  grad.addColorStop(1,team?'#bc3012':'#102e90')
  c.fillStyle=grad;c.fillRect(0,0,1024,512)
  for(let y=6;y<512;y+=6){
    c.fillStyle='#040a231b'
    for(let x=(y%12?0:3);x<1024;x+=6)c.fillRect(x,y,1.5,2)
  }
  c.fillStyle='#ffffff14'
  for(let x=0;x<1024;x+=24)c.fillRect(x,0,2,512)
  for(const x of [0,512,1024]){
    c.fillStyle='#081936';c.fillRect(x-40,0,80,512)
    c.fillStyle=team?'#ffcb6b':'#44e2ff';c.fillRect(x-14,0,28,512)
  }
  // Contrast piping, collar and woven league patch.
  for(const x of [256,768]){
    for(const side of [-1,1]){
      c.lineWidth=11;c.strokeStyle=team?'#ffcb6b':'#68e8ff'
      c.beginPath();c.moveTo(x+side*135,0)
      c.quadraticCurveTo(x+side*128,100,x+side*241,185);c.stroke()
    }
    c.lineWidth=15;c.strokeStyle='#061d46'
    c.beginPath();c.ellipse(x,0,79,x===256?75:39,0,0,Math.PI);c.stroke()
    c.lineWidth=5;c.strokeStyle='#fff';c.stroke()
    c.fillStyle='#f2fbff';c.fillRect(x+89,50,22,33)
    c.fillStyle='#16304d';c.fillRect(x+92,54,16,19)
    c.fillStyle='#ff9147';c.fillRect(x+92,75,16,4)
  }
  uniformWeave(c,variant,[256,768])
  const fallback=['NORTH','WEST','EAST','SOUTH'][slot]
  // Preserve the knitted patch under the name. A substitute in the same
  // roster slot only needs this small patch reprinted, never a new kit.
  const blank=document.createElement('canvas')
  blank.width=244;blank.height=72
  blank.getContext('2d').drawImage(cv,646,83,244,72,0,0,244,72)
  c.textAlign='center'
  c.fillStyle='#fff'
  c.font='900 48px Arial'
  c.fillText(team?'SOLAR':'TIDAL',256,143)
  for(const x of [256,768]){
    c.fillStyle='#fff'
    c.font='900 229px Arial'
    c.lineWidth=14;c.strokeStyle='#0a1938'
    const number=['11','7','24','3'][slot]
    c.strokeText(number,x,371);c.fillText(number,x,371)
    c.fillStyle='#ffffff59'
    for(let i=0;i<4;i++)c.fillRect(x-37+i*20,413,14,5)
  }
  const map=new T.CanvasTexture(cv)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  const material=new T.MeshStandardMaterial({map,roughness:.86})
  material.userData.reprint=name=>{
    c.drawImage(blank,646,83)
    c.fillStyle='#fff'
    c.font='900 48px Arial, sans-serif'
    c.fillText(String(name||fallback).trim().slice(0,8),768,143,220)
    map.needsUpdate=true
  }
  material.userData.reprint()
  return material
}

export function athlete(p,style=0){
  const variant=uniformStyle(style)
  const {team,slot}=p
  const root=new T.Group()
  root.userData.uniform=variant?.id??0
  const skin=cloth([0x965032,0xd89765,0x76412c,0xbd7350][slot])
  const kit=cloth(team?0xe54a20:0x164ac2),trim=cloth(variant?.edge??(team?0xffc653:0x4fe2ff))
  const dark=cloth(variant?.deep??0x0c162c),white=cloth(0xf3f6fd),hair=cloth(0x160f12)
  const sphere=new T.SphereGeometry(1,14,9)
  const detail=new T.SphereGeometry(1,8,6)
  const build=[.97,1.07,1.015,1.045][slot]
  const trainer=variant?{knit:variant.boot,team:variant.tape,trim:variant.edge}:{knit:slot%2?0x152443:0xf9faff,team:kit.color,trim:trim.color}
  const mouth=cloth([0x612d20,0x9d4e42,0x4d251c,0x773728][slot])
  function oval(parent,m,x,y,z,w,h,d){
    const o=child(parent,new T.Mesh(Math.max(w,h,d)<.105?detail:sphere,m),x,y,z)
    o.scale.set(w,h,d)
    return o
  }
  const trunk=child(root,new T.Group())
  const top=loft(trunk,jersey(team,slot,variant),[
    [.012,.189,.134],[.074,.19,.136],[.09,.201,.145],[.106,.199,.144],[.12,.19,.137],
    [.166,.193,.138],[.23,.187,.128],[.32,.206,.14],[.41,.224,.152,.008],
    [.468,.246,.157,.014],[.512,.25,.152,.012],[.56,.24,.134],[.597,.214,.114],
    [.625,.15,.102],[.635,.101,.085],[.632,.064,.06]
  ],40,.0045)
  top.scale.x=build
  root.userData.reprint=top.material.userData.reprint
  oval(trunk,kit,0,-.028,-.012,.197,.13,.152)
  // An overlap with the shorts keeps the waistband closed during deep cuts.
  loft(trunk,kit,[[-.061,.189,.143,-.012],[-.022,.205,.169,-.008],[.022,.207,.164,-.005]],28)
  loft(trunk,dark,[[-.006,.209,.171,-.006],[.018,.212,.17,-.004],[.071,.208,.16]],28)
  loft(trunk,trim,[[.043,.214,.172,-.004],[.059,.211,.167,-.003]],28)
  loft(trunk,skin,[[.57,.117,.097,0],[.642,.085,.084,.016],[.745,.081,.087,.031]])
  loft(trunk,trim,[[.606,.129,.106],[.636,.113,.097],[.642,.078,.073]])
  const head=child(trunk,new T.Group(),0,.843,.06)
  loft(head,skin,[[-.141,.027,.049,.058],[-.128,.06,.071,.042],[-.102,.084,.088,.026],
    [-.066,.093,.098,.016],[-.031,.11,.118,.002],[.001,.108,.113],[.027,.111,.126],
    [.066,.107,.124],[.1,.096,.109],[.13,.055,.062],[.141,0,0]],24)
  // Hairline, jaw, cheekbones, eyelids and face proportions vary across slots.
  loft(head,hair,[[.044,.109,.125,-.006],[.076,.114,.134,-.008],
    [.121,.1,.111,-.011],[.149,.066,.079,-.014],[.16,.002,.002]],32,.002)
  oval(head,hair,0,.018,-.072,.101,.107,.07)
  if(slot===1||slot===2){
    for(let j=0;j<14;j++){
      const a=j*Math.PI/7
      oval(head,hair,.078*Math.sin(a),.12+.017*Math.sin(j*5),.091*Math.cos(a),.047,.059,.055)
    }
    oval(head,hair,0,.139,0,.083,.057,.098)
  }
  if(variant)uniformBand(head,variant,true,.046,-.008,.126,.046,.157)
  else if(slot%2===0)loft(head,slot?dark:white,[[.023,.12,.151,-.01],[.061,.12,.151,-.01]])
  if(slot===0||slot===3){
    loft(head,hair,[[-.148,.038,.055,.056],[-.13,.07,.079,.04],[-.105,.087,.094,.023],[-.089,.087,.089,.021]],24)
    oval(head,hair,0,-.072,.114,.045,.009,.005)
  }
  loft(head,skin,[[-.062,.012,.01,.124],[-.052,.021,.023,.126],[-.035,.013,.024,.122],[.012,.012,.012,.111]])
  oval(head,mouth,0,-.085,.116,.031,.007,.005)
  oval(head,hair,0,-.083,.12,.031,.002,.003)
  head.scale.set(1.47,1.38+(slot===1?.04:0),1.4)
  const limbs=[]
  for(const side of [-1,1]){
    oval(head,skin,side*.108,-.014,-.004,.022,.037,.022)
    oval(head,mouth,side*.121,-.015,-.001,.01,.022,.015)
    oval(head,white,side*.045,-.006,.106,.022,.022,.012)
    oval(head,hair,side*.044,-.006,.117,.013,.018,.008)
    oval(head,white,side*.044-.004,.0005,.125,.005,.006,.003)
    oval(head,hair,side*.046,.02,.118,.029,.006,.008).rotation.z=side*.14
    const upper=child(root,new T.Group()),lower=child(root,new T.Group())
    const sleeve=side===(slot%2?1:-1)
    oval(upper,skin,0,.052,0,.096*build,.29,.092*build)
    oval(upper,skin,0,.47,-.022,.077*build,.31,.065*build)
    loft(upper,skin,[[0,.084],[.16,.092],[.33,.083],[.53,.08],[.66,.077],[.86,.06],[1,.056]],22).scale.x=build
    oval(lower,sleeve?dark:skin,0,0,0,.061,.176,.061)
    loft(lower,sleeve?dark:skin,[[0,.055],[.12,.063],[.29,.064],[.5,.055],[.78,.041],[.95,.036],[1,.038]])
    if(sleeve)loft(lower,kit,[[.11,.064],[.14,.065]])
    if(variant)uniformBand(lower,variant,false,.816,0,.047,.194,.047)
    else loft(lower,sleeve?trim:white,[[.77,.046],[.91,.045]])
    const palm=child(root,new T.Group())
    oval(palm,skin,0,-.012,0,.048,.066,.03)
    for(let k=0;k<4;k++){
      const finger=oval(palm,skin,side*(k-1.5)*.022,.065,.006,.011,.049-.004*Math.abs(1-k),.013)
      finger.rotation.z=-side*(k-1.5)*.075
      finger.rotation.x=.18
    }
    oval(palm,skin,-side*.043,.009,.011,.018,.045,.022)
    const thigh=child(root,new T.Group()),shin=child(root,new T.Group())
    const compression=side===(slot%2?-1:1)
    loft(thigh,compression?dark:skin,[[.35,.109],[.7,.096],[1,.075]])
    loft(thigh,kit,[[-.09,.084,.113],[.05,.113,.143],[.35,.119,.143],[.58,.125,.134],[.695,.121,.134],[.722,.12,.129],[.723,.093,.094]],24,.003)
    loft(thigh,trim,[[.624,.132,.145],[.648,.132,.145]])
    loft(thigh,variant?dark:white,[[.668,.131,.142],[.708,.131,.142]])
    oval(shin,compression?dark:skin,0,0,0,.077,.178,.082)
    loft(shin,compression?dark:skin,[[0,.073],[.27,.08],[.51,.069],[.86,.044],[1,.045]])
    loft(shin,white,[[.6,.065],[.87,.052],[1,.05]])
    loft(shin,variant?trim:kit,[[.65,.065],[.7,.065]])
    const shoe=child(root,new T.Group())
    child(shoe,asset(kitData,'hoopsTrainer',trainer))
    shoe.scale.set(1.07,1,1.07)
    limbs.push({side,upper,lower,palm,thigh,shin,shoe})
  }
  root.userData.sportRig={limbs,trunk,head,phase:0,dribble:null,run:0}
  return root
}

// Two-link IK. Project the bend direction onto the plane normal to the chain.
function chain(first,second,a,b,pole,length){
  const axis=b.clone().sub(a)
  const d=Math.max(.01,axis.length())
  axis.divideScalar(d)
  const bend=pole.addScaledVector(axis,-pole.dot(axis)).normalize()
  const joint=a.clone().lerp(b,.5).addScaledVector(bend,Math.sqrt(Math.max(0,length*length-d*d*.25)))
  align(first,a,joint)
  align(second,joint,b)
}
function align(mesh,a,b){
  mesh.position.copy(a)
  const dir=b.clone().sub(a)
  mesh.scale.y=dir.length()
  mesh.quaternion.setFromUnitVectors(Y,dir.normalize())
}

// In the stance phase the planted shoe stays at its world-space mark.
// On recovery the knee comes through first. A sideways cut uses a shorter step.
function plant(model,limb,hip,r,run,brace,cross,jump,lift,strong,motion,lay,t,contest){
  const {side,shoe,thigh,shin}=limb
  const phase=(r.phase+(side>0?.5:0))%1
  const swing=phase<.5
  const travel=swing?2*ease(phase*2)-1:3-4*phase
  const swingTime=sat(phase*2)
  const liftFoot=wave(swingTime)*run
  const halfStride=r.stride*.5
  const width=.145+.09*brace+.048*cross+.043*Math.abs(r.side)*run+.028*r.contact
  // Keep the plant on the old side until the torso is over the new foot.
  const lateral=travel*Math.min(halfStride,width-.075)*r.side*run
  const push=r.surge*Math.abs(r.forward)
  const foot=vec(side*width+lateral,
    .09+jump+liftFoot*(.135+.084*push-.061*Math.abs(r.side)),
    travel*halfStride*r.forward*run-side*r.leadFoot*.094*(1-run))
  const inside=sat(.5+.5*side*r.hitX)
  foot.x+=side*(.046*r.impact*inside+.018*Math.abs(r.slide))
  foot.z+=.055*side*r.slide*(1-lift)
  if(motion){
    const step=strong?motion.first:motion.second
    const knee=lift*(lay?(strong?.434:.088):(strong?.394:.176))
    const forward=lay?(strong?.33:-.23):(strong?.18:-.35)
    foot.z+=step*(lay?.24:.21)+lift*forward
    foot.y+=.105*step+knee
    foot.x+=side*(lift*.035+.047*motion.landing)
    // Blend out of the actual last running step, then spread the feet
    // to absorb the landing on the balls of both feet.
    if(limb.takeoff&&t<.13)foot.lerp(limb.takeoff,1-ease(t/.13))
    foot.z+=motion.landing*(strong?.06:-.05)
  }else if(contest){
    foot.y+=lift*(strong?.13:.075)
    foot.z+=lift*(strong?-.17:.055)
    foot.x+=side*(.046*(1-lift)-.026*lift)
    // A jump can arrive between snapshots in mid-stride. Blend from the
    // rendered shoe, and return the legs to their stride during landing.
    if(limb.takeoff&&t<.21){
      const blend=ease((t-.05)/.16)
      foot.x=mix(limb.takeoff.x,foot.x,blend)
      foot.z=mix(limb.takeoff.z,foot.z,blend)
      foot.y=mix(limb.takeoff.y,foot.y-jump,blend)+jump
    }
  }
  if(r.brake>0 && !motion){
    const outside=side*r.plantSide<0?.3:1
    foot.x+=r.plantSide*.094*r.brake*outside
    foot.z+=r.plantForward*.165*r.brake*(side>0?1:.28)
    foot.y-=liftFoot*.066*r.brake
  }
  if(swing||motion||run<.08||jump>.005)limb.planted=null
  else {
    if(!limb.planted)limb.planted=foot.clone().applyQuaternion(model.quaternion).add(model.position)
    const lock=limb.planted.clone().sub(model.position).applyAxisAngle(Y,-model.rotation.y)
    const blend=ease((phase-.5)*14)*ease((1-phase)*14)*sat(1.6-2.3*foot.distanceTo(lock))
    const release=ease((r.brake-.11)/.67)
    foot.lerp(lock,blend*ease((run-.08)/.48)*(1-release))
  }
  if((!motion&&!jump&&limb.grounded)||(contest&&limb.takeoff)){
    // Brake into the plant over several frames. Limit only the horizontal
    // reach of a shoe, leaving takeoffs and toe lift on the action clock.
    const step=foot.clone().sub(shoe.position)
    step.y=0
    const reach=(4.6+5.6*liftFoot+1.2*r.surge)*r.dt
    if(step.length()>reach)foot.addScaledVector(step,reach/step.length()-1)
  }
  limb.grounded=!motion&&!jump
  foot.x=side*Math.max(.078,foot.x*side)
  const joint=hip.clone().add(vec(side*.1,0,0))
  const reach=foot.clone().sub(joint)
  // Avoid rubber legs when a direction change breaks the previous plant.
  const strideLimit=Math.sqrt(Math.max(.03,.965**2-reach.y**2))
  const scale=Math.min(1,strideLimit/Math.max(.001,Math.hypot(reach.x,reach.z)))
  foot.x=joint.x+scale*reach.x
  foot.z=joint.z+scale*reach.z
  // Heel lifts at toe-off, then the toe comes up before the next contact.
  const toe=liftFoot*(.46+.17*push-.68*ease((swingTime-.19)/.68))*r.forward
  const pitch=toe+lift*(strong?.51:.335)
  foot.y=Math.max(foot.y,.089*Math.cos(pitch)+(pitch>0?.247:-.119)*Math.sin(pitch))
  shoe.position.copy(foot)
  shoe.rotation.set(pitch,side*(.12+.16*brace+.055*r.contact)+r.side*.3*run,0)
  chain(thigh,shin,joint,foot,vec(side*(.14+.22*brace)+r.side*.26,0,1),.484)
}

// The server sends the bounce phase at 20 Hz. Advance continuously between
// packets and converge by changing speed, never by rewinding a moving hand.
function dribblePhase(r,p,ahead,dt,active){
  if(!active){r.dribble=null;return .5}
  if(r.dribble==null)return r.dribble=.5
  const rate=p.beatRate||1.36
  const step=rate*Math.max(0,dt)
  const next=r.dribble+step
  const error=(p.beat??.5)+ahead*rate-next
  const correction=(error-Math.round(error))*(1-Math.exp(-6*dt))
  r.dribble=(next+Math.max(-.22*step,Math.min(.22*step,correction)))%1
  return r.dribble
}

function resetStance(r){
  // A restart places everyone at new marks. Old foot plants, hand paths
  // and contact impulses don't belong to the new pose.
  Object.assign(r,{run:0,phase:0,side:0,forward:0,surge:0,brace:0,contact:0,
    hitX:0,hitZ:0,impact:0,slide:0,brake:0,twist:0,dribble:null,lastAction:null,
    leadFoot:null,stance:null,carry:null,previousBall:null,initialBall:null})
  for(const limb of r.limbs){
    limb.last=null
    limb.takeoff=null
    limb.grounded=false
    limb.wrist=null
    limb.planted=null
  }
}

export function animateAthlete(model,p,g,now,dt,distance){
  const r=model.userData.sportRig
  const {trunk,head}=r
  const waiting=g.reset>0&&!g.finish
  if(waiting&&!r.waiting)resetStance(r)
  r.waiting=waiting
  r.dt=Math.max(0,dt)
  const mine=g.ball.owner===p.slot&&!g.finish
  const action=p.pose
  const t=sat((now-(p.started??p.until-.4))/Math.max(.01,p.until-(p.started??p.until-.4)))
  const pulse=wave(t)
  const autoChange=mine&&action==='idle'&&!p.gather&&p.switchAt!=null&&now-p.switchAt<.32
  const changePhase=autoChange?sat((now-p.switchAt)/.32):t
  const cross=action==='cross'?pulse:autoChange&&!p.behind?wave(changePhase)*.87:0
  const wrap=action==='wrap'?pulse:autoChange&&p.behind?wave(changePhase)*.82:0
  const hesi=action==='hesi'?pulse:0
  const step=action==='stepback'?pulse:0
  const drive=action==='dash'?pulse:0
  const flight=g.ball.flight
  const giving=action==='pass'
  const pass=giving?ease(t/.25)*(1-ease((t-.42)/.58)):0
  const low=!!(giving&&flight?.passType==='bounce')
  const contest=action==='block'||action==='rebound'
  const air=contest?jumpArc(t):0
  const reach=contest?jumpReach(t):0
  const crouch=contest?wave(t/.17)+.94*wave((t-.795)/.205):0
  const secure=contest&&mine
  const steal=action==='steal'?pulse:0
  const fake=action==='pump'?wave(t)**1.28:0
  const dunk=action==='dunk',lay=action==='layup',shot=action==='shot'
  const finish=dunk||lay
  const putback=lay&&p.release?.play==='putback'
  const floater=lay&&p.release?.play==='floater'
  const quick=shot&&p.release?.quick&&p.release.play!=='catch'
  const shooting=quick?sat((t-.113)/.887):t
  const gather=mine&&p.gather?ease((now-p.gatherAt)/.88):fake
  const motion=finish?finishMotion(action,t,p.release):null
  const lift=motion?.lift??(shot?wave(ease(shooting/.975)):air)
  const scoop=lay?motion.extend:0
  const steps=motion?.steps??0
  const load=motion?.load??0
  const press=motion?.press??0
  const jump=(motion?.jump??(lift*(shot?.38:action==='rebound'?.8:.73)))+step*.105
  const extend=motion?.extend??(shot?ease(shooting/.39)*(1-ease((shooting-.59)/.41)):0)
  const speed=Math.hypot(p.vx,p.vz)
  const defend=!mine&&g.players[g.ball.owner]?.team!==p.team&&!g.ball.flight&&!g.finish
  const hand=-p.hand
  const c=Math.cos(model.rotation.y),s=Math.sin(model.rotation.y)
  const damping=1-Math.exp(-18*dt)
  const plantTime=p.plantAt==null?1:sat((now-p.plantAt)/.25)
  r.brake=wave(plantTime)*(p.plantLoad??1)*(1-lift)
  r.plantSide=(p.plantX||0)*c-(p.plantZ||0)*s
  r.plantForward=(p.plantZ||0)*c+(p.plantX||0)*s
  const turn=Math.atan2(Math.sin(model.rotation.y-(r.lastYaw??model.rotation.y)),Math.cos(model.rotation.y-(r.lastYaw??model.rotation.y)))
  r.lastYaw=model.rotation.y
  r.twist=mix(r.twist||0,Math.max(-1,Math.min(1,turn/Math.max(.001,dt*7))),1-Math.exp(-11*dt))
  r.brace=mix(r.brace||0,Number(!!p.brace&&p.energy>4&&action==='idle'&&!p.gather),damping)
  r.contact=mix(r.contact||0,p.bodyLoad||0,damping)
  r.impact=mix(r.impact||0,p.bodyImpact||0,1-Math.exp(-29*dt))
  r.slide=mix(r.slide||0,p.bodySlide||0,damping)
  r.leadFoot=mix(r.leadFoot??hand,hand,1-Math.exp(-10*dt))
  const stance=defend?.82:mine?.62:0
  r.stance=mix(r.stance??stance,stance,damping)
  r.carry=mix(r.carry??Number(mine),Number(mine),damping)
  const brace=r.brace
  const contact=r.contact*(1-.75*lift)
  r.hitX=mix(r.hitX||0,(p.bodyX||0)*c-(p.bodyZ||0)*s,damping)
  r.hitZ=mix(r.hitZ||0,(p.bodyZ||0)*c+(p.bodyX||0)*s,damping)
  const hitX=r.hitX*contact,hitZ=r.hitZ*contact
  const vx=(p.vx*c-p.vz*s)/Math.max(.1,speed)
  const vz=(p.vx*s+p.vz*c)/Math.max(.1,speed)
  r.side=mix(r.side||0,vx,damping)
  r.forward=mix(r.forward||0,vz,damping)
  r.run=mix(r.run,sat(speed/2.24),1-Math.exp(-(speed<.3?23:15)*dt))
  r.surge=mix(r.surge||0,Number(!!p.accelerating),1-Math.exp(-10*dt))
  const run=r.run*(1-lift)*(1-gather)*(contest||finish?1-ease(t/.16)+ease((t-.84)/.16):1)
  const stride=advanceStride(r,speed,distance,dt)
  const counter=Math.cos((r.phase-.026)*2*Math.PI)*run*r.forward
  const bounceStep=stride*stride*run
  const impact=r.impact*(1-lift)
  const shield=mine?sat(brace+.69*contact+.5*impact)*(1-gather):0
  const plantWeight=(cross+wrap)*hand*(2*changePhase-1)*.23
  const weight=plantWeight+hand*(steps*.052+.084*scoop)+stride*.046*run
    -.08*hitX-.064*r.plantSide*r.brake-.028*r.slide-.044*r.hitX*impact
  const sink=load+(shot?.13*(1-ease(shooting/.29))+.095*wave((shooting-.79)/.21):0)
    +.145*crouch+.044+.05*r.carry+.09*r.stance*(1-r.carry)
    +.107*cross+.09*wrap+.074*drive+.09*hesi+.086*gather+.093*brace
    +.084*contact+.066*impact+.065*step+.092*r.brake+.022*Math.abs(r.twist)
    +.009*Math.sin(3.6*now+p.slot)*(1-run)
  const hip=vec(weight,1.016-sink*(1-lift)+.04*bounceStep+jump,
    -.045*run-.065*hitZ-.034*r.plantForward*r.brake-.058*load)
  trunk.position.copy(hip)
  const lean=(.115+.065*r.carry+(.18+.095*r.surge)*run*r.forward+.21*cross+pass*(low?.24:.088)
    +.14*drive+.17*brace+.13*step+.83*load)*(1-lift)
  // Counter-rotate shoulders into a stride, lower the inside shoulder when
  // turning a corner, then let the torso absorb the defender's impulse.
  trunk.rotation.set(lean-(dunk?.038:.11)*extend+.11*press-.12*hitZ-.14*r.plantForward*r.brake,
    .155*counter+.18*r.brake*(p.cutSide||0)+hand*(.22*steps-.25*scoop-.14*extend*dunk-.16*gather)
      +(.36*cross+.47*wrap)*(1-2*changePhase)*hand+.59*shield*r.leadFoot
      +.20*hitX-.13*r.twist+.18*r.slide,
    -.18*cross*hand-.108*hand*scoop-.045*stride*run+.17*hitX-.16*r.side*run
      -.082*r.twist+.095*r.brake*r.plantSide+.09*r.hitX*impact)
  head.rotation.x=-trunk.rotation.x-.11*r.carry-.12*extend
  head.rotation.y=-.73*trunk.rotation.y+.17*r.side*run+.11*r.twist
  head.rotation.z=-.58*trunk.rotation.z
  const actionKey=autoChange?'hand'+p.switchAt:action
  if(r.lastAction!==actionKey){
    r.lastAction=actionKey
    r.changeTime=now
    r.initialBall=r.previousBall
    for(const limb of r.limbs)limb.takeoff=finish||contest?limb.shoe.position.clone():null
  }
  const changing=autoChange||action==='cross'||action==='wrap'
  const phase=dribblePhase(r,p,now-g.time,dt,mine&&!waiting&&!changing)
  const bounce=4*phase*(1-phase)
  const high=.884-.172*run-.22*shield-.105*contact
  const ball=vec(hand*(.444+.065*shield+.047*run)-.038*hitX,
    .144+high*bounce,
    .29+.185*run-.415*shield+.045*Math.sin(phase*2*Math.PI)-.05*impact)
  const receiving=flight?.kind==='pass'&&flight.to===p.slot
  const catching=waiting&&mine?1:secure?0:receiving?ease((now-flight.start)/(.82*flight.duration)):
    (mine&&p.receivedAt!=null?1-ease((now-p.receivedAt)/.24):0)
  if(changing) {
    // One bounce from the actual height of the old dribble. The handoff
    // happens low, ahead of the knees or behind the hips on a wrap.
    const from=-(p.fromHand??-p.hand)
    const rear=action==='wrap'||(autoChange&&p.behind)
    const start=r.initialBall??vec(from*.46,.144+high,.29)
    const u=changePhase
    const across=ease((u-.065)/.87)
    const sweep=wave(u)
    const floor= Math.max(.31,Math.min(.52,.285+.22*(start.y-.144)/high))
    const rise=u<floor?1-(u/floor)**2:1-((1-u)/(1-floor))**2
    const width=hand*(.444+.065*shield+.047*run)
    ball.x=mix(start.x,width,across)
    if(from===hand)ball.x-=hand*.385*sweep*sweep
    else if(rear)ball.x+=from*.194*Math.sin(2*Math.PI*u)
    const exit=.29+.185*run-.415*shield
    const z=mix(start.z,exit,across)
    ball.z=mix(z,rear?-.50:.595+.046*run,sweep*sweep)
    ball.y=.144+Math.max(.018,u<floor?start.y-.144:high)*rise
  }
  ball.y=mix(ball.y,1.18,hesi)
  ball.x+=hand*(.12*hesi-.05*drive)
  ball.z+=.12*drive
  const setPoint=vec(hand*.108,1.76,.427)
  if(catching)ball.lerp(vec(hand*.17,1.21,.45),catching)
  if(giving){
    // Gather from the current dribble, then drive the ball with both hands.
    const launch=flight?.windup??.06
    const ready=ease((now-(p.started??p.until-.29))/launch)
    ball.set(hand*.08,low?1.12:1.36,.36+.31*pass)
    if(r.initialBall)ball.lerp(r.initialBall,1-ready)
  }
  if(gather){
    const near=Math.hypot(p.x,p.z-RIM_Z)<=3.1
    ball.lerp(near?vec(hand*.204,1.22,.37):setPoint,gather)
  }
  if(secure){
    const wrap=ease((now-p.receivedAt)/.22)
    ball.set(hand*.085*(1-wrap),1.22+.95*reach+jump,.46-.15*wrap)
  }
  if(shot){
    ball.copy(setPoint).lerp(vec(hand*.14,2.22,.54),extend)
    ball.y+=jump-.055*wave(shooting/.22)
    ball.z-=.085*wave(shooting/.4)
  }
  if(dunk){
    // Sweep the ball up on the outside, then bring it over the iron.
    const sweep=wave(t/.56)
    ball.set(hand*(mix(.22,.078,extend)+.18*sweep),
      mix(1.18-.15*motion.second,2.28,extend)+jump-.076*press**3,
      .39+.06*extend-.17*sweep)
    const rim=vec(-model.position.x,0,RIM_Z-model.position.z).applyAxisAngle(Y,-model.rotation.y)
    const align=ease((t-.365)/.21)
    ball.x=mix(ball.x,Math.max(-.24,Math.min(.24,rim.x))+.052*hand,align)
    ball.z=mix(ball.z,Math.max(.21,Math.min(.56,rim.z)),align)
  }
  if(lay){
    // Cradle the ball on the outside hip, then roll it off one palm.
    const cradle=putback?0:wave(t/(floater?.29:.46))
    ball.set(hand*(putback?.098:.185+.15*cradle+.145*scoop),
      1.22-.14*cradle+1.02*scoop+jump,.36+.15*wave((t-.23)/.49))
    if(floater){ball.x*=.72;ball.y+=.06*scoop;ball.z+=.035*scoop}
    if(putback)ball.z=.43+.21*scoop
  }
  if(r.initialBall && (finish||shot||action==='idle'&&!changing)){
    const duration=putback&&p.release.tip?.064:finish?.119:shot?.103:.077
    ball.lerp(r.initialBall,1-ease((now-r.changeTime)/duration))
  }
  if(finish){
    // Approach from beneath the backboard. The wrist and the ball use
    // the same low scoop until the hand can come up in front of the glass.
    const rear=Math.max(0,glassFront-model.position.z+s*ball.x-c*ball.z)
    const forward=dunk?rear*ease((t-.09)/.31):Math.min(.18,rear)*ease((ball.y-1.39)/.98)
    const line=flight?.from===p.slot?flight:p
    const d=Math.hypot(line.x,RIM_Z-line.z)
    if(lay&&d>=.44){
      const cap=2.51-.80*Math.max(0,rear-.18)
      const peak=putback?3.06:floater?2.85:2.84
      ball.y-=(peak-cap)*ease((ball.y-1.25)/(peak-1.25))*ease(rear/.18)
    }
    ball.x-=s*forward
    ball.z+=c*forward
    // Raise the ball outside the iron and press it in only from above.
    // Keep a fixed lane through the jump so a turning torso cannot
    // switch the carrying arm from one side of the hoop to the other.
    const dx=model.position.x+c*ball.x+s*ball.z
    const dz=model.position.z-RIM_Z-s*ball.x+c*ball.z
    const reach=putback?.18:dunk?.46:.36
    const clear=ease((ball.y-1.46)/1.24)*(d<.44?1:ease(1+(.515-Math.hypot(dx,dz))/reach))
    if(clear>0){
      const axisX=d<.22?s:-line.x/d,axisZ=d<.22?c:(RIM_Z-line.z)/d
      const back=putback?Math.max(-.32,Math.min(.50,d-.35)):.315
      const side=Math.sqrt(.51**2-back**2)
      let x=side*hand*axisZ-back*axisX,z=-side*hand*axisX-back*axisZ
      if(z<-.14){
        x=(Math.sign(line.x+hand*axisZ*.28)||hand)*.49
        z=-.14
      }
      const weight=clear*(dunk?1-ease((t-.519)/.09):1)
      ball.x+=weight*(c*(x-dx)-s*(z-dz))
      ball.z+=weight*(s*(x-dx)+c*(z-dz))
    }
  }
  r.previousBall=ball.clone()
  for(const limb of r.limbs){
    const {side,upper,lower,palm}=limb
    const strong=side===hand
    plant(model,limb,hip,r,run,Math.max(brace,r.stance),cross+wrap,jump,lift,strong,motion,lay,t,contest)
    const shoulder=vec(side*.235,.532,.006).applyQuaternion(trunk.quaternion).add(hip)
    const swing=-side*counter
    const runner=run*(1-.5*Math.abs(r.side))
    const target=hip.clone().add(vec(side*(.326+.053*run),
      .024+.194*runner+.155*swing,.21+.35*swing))
    if(defend) {
      const spread=sat(1-.63*runner+.25*brace)
      const block=hip.clone().add(vec(side*(.704-.198*contact),
        .234+.185*brace+.164*contact+.112*r.side*run*side+.051*stride*run,
        .225+.165*brace-.124*impact-.09*hitZ))
      target.lerp(block,spread)
    }
    if(mine){
      target.set(side*(.43+.08*cross-.046*shield),1.084+.131*run+.19*shield+.14*swing,
        .29+.137*shield+.215*swing-.119*hitZ)
      const follow=changing?ease((side*ball.x+.2)/.4):Number(strong)
      const sweep=1-sat((ball.y-.15)/.63)
      // Release the dribble at thigh height. The hand waits for the ball
      // to rise instead of chasing it all the way down to the floor.
      const wristY=.715-.082*shield-.064*run
      const control=vec(ball.x+side*(.018+.083*sweep),
        Math.max(wristY,ball.y+.146),ball.z-.042-.065*sweep)
      if(changing){
        control.x+=side*.145*sweep
        control.y+=.134*sweep
      }
      target.lerp(control,follow)
      target.lerp(ball.clone().add(vec(side*.127,-.058,-.068)),gather)
    }
    if(catching)target.lerp(ball.clone().add(vec(side*.125,-.035,-.07)),catching)
    if(lay&&putback){
      const hold=1-ease((t-(p.release.tip?.29:.49))/.28)
      target.lerp(ball.clone().add(vec(side*.114,-.067,-.05)),hold)
    }else if(lay){
      const hold=(strong?1:1-ease((t-.22)/.19))*(1-ease((t-.66)/.28))
      target.lerp(ball.clone().add(vec(side*.096*(1-scoop),-.072-.077*scoop,-.054)),hold)
      if(!strong)target.lerp(vec(side*.55,1.22+jump,.35),scoop)
    }else if(dunk){
      const tuck=strong?1-ease((t-.706)/.238):1-ease((t-.12)/.198)
      const grip=ball.clone().add(vec(side*.085,-.058+.095*press,-.047))
      if(strong)grip.z+=.055*press
      else target.lerp(vec(side*.57,1.13+jump,-.18),lift)
      target.lerp(grip,tuck)
    }else if(shot){
      const hold=strong?1:1-ease((t-.16)/.25)
      target.lerp(ball.clone().add(vec(side*.094,-.055,-.05)),hold*(1-ease((t-.68)/.32)))
      if(strong)target.z+=.07*extend
    }
    if(giving)target.lerp(ball.clone().add(vec(side*(.124+.057*pass),low?.04:-.04,-.085)),1-ease((t-.42)/.58))
    if(steal)target.lerp(vec(side*.23,1.35,.72),steal)
    if(secure){
      target.copy(ball).add(vec(side*.117,-.058,-.032))
    }else if(contest){
      // Rebound with two hands above the forehead. The blocking arm
      // extends forward, with the off arm out for balance.
      const board=action==='rebound'
      target.lerp(vec(side*(board?.18:strong?.22:.54),jump+(board||strong?2.23:1.83),
        board?.3:strong?.49:.18),reach)
    }
    target.sub(shoulder).clampLength(.12,.729).add(shoulder)
    const blend=1-Math.exp(-(changing||mine||finish||giving||receiving?72:31)*dt)
    if(!limb.last)limb.last=target.clone()
    else limb.last.lerp(target,blend)
    palm.position.copy(limb.last)
    const wrist=shot&&strong?1.06+.99*ease((shooting-.25)/.18)+.62*ease((shooting-.66)/.32):lay&&strong?1.65-1.31*scoop+.91*wave((t-.59)/.22):contest?.48+1.4*(1-reach):strong&&extend?1.42*extend:mine?1.68-.35*gather+.35*(1-bounce):defend?1.14:2.73
    const wristAngle=dunk&&strong?1.48-.89*extend+1.76*press:giving?1.28+.57*pass:mix(wrist,1.34,catching)
    limb.wrist=mix(limb.wrist??wristAngle,wristAngle,1-Math.exp(-36*dt))
    palm.rotation.set(limb.wrist,side*.18,side*.15)
    // Lead the release with an elbow under the ball. The off-hand opens
    // outward while the dribbling arm sweeps past the hip on a wrap.
    const raised=sat(Math.max(gather,shot||finish?1-ease((t-.62)/.32):0,reach))
    const pole=vec(side*mix(.48,strong?.115:.32,raised),mix(-.42,-1,raised),mix(-1,.51,raised))
    if(wrap>.001){
      const carrying=sat((side*ball.x+.20)*2.5)
      pole.lerp(vec(side*.61,-.43,-.25),wrap*carrying)
    }
    chain(upper,lower,shoulder,palm.position,pole,.37)
  }
  return ball.applyQuaternion(model.quaternion).add(model.position)
}
