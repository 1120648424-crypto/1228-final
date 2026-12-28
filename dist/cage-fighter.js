import * as T from './vendor/three.js'
import {groundShadow} from './avatar-kit.js'
import {asset} from './blender-kit.js'
import kit from './blender/characters.mjs'
import {cageFrame} from './cage-motion.mjs'

const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const down=v(0,-1,0)
const {clamp,lerp,smoothstep}=T.MathUtils
const corners=[0xe33f37,0x0aa28f,0x2874ea,0xe89118]

// A short, hollow flash at the confirmed contact point. Leave the middle
// open so the actual fist, guard and face stay visible through the hit.
const rays=new T.BufferGeometry()
const vertices=[]
for(let i=0;i<7;i++){
  const theta=i*Math.PI*2/7+.22
  for(const [angle,length] of [[theta-.095,.088],[theta+.08,.088],[theta,i%2?.19:.248]]){
    vertices.push(Math.cos(angle)*length,Math.sin(angle)*length,0)
  }
}
rays.setAttribute('position',new T.Float32BufferAttribute(vertices,3))

function highlight(actor,a,time){
  const hit=a.impact
  const t=hit?(time-hit.at)/(hit.type==='heavy'?136:102):1
  if(t<0||t>=1){if(actor.burst)actor.burst.visible=false;return}
  const {model,rig}=actor
  if(!actor.burst){
    const material=new T.MeshBasicMaterial({transparent:true,depthWrite:false,side:T.DoubleSide})
    const burst=actor.burst=new T.Mesh(rays,material)
    burst.name='cage-impact'
    model.parent.add(burst)
  }
  const burst=actor.burst
  if(actor.impactId!==hit.id){
    actor.impactId=hit.id
    const arm=rig.arms.find(arm=>arm.side===a.side)
    const point=arm.glove.getWorldPosition(v())
    burst.position.copy(model.parent.worldToLocal(point))
    burst.position.z+=.115
    burst.rotation.z=hit.id*.67
    burst.material.color.set(hit.parried?0x71ffe4:hit.blocked?0x81cfff:hit.counter?0x76ffed:hit.type==='heavy'?0xffb34b:0xfff7d4)
  }
  burst.visible=true
  burst.scale.setScalar((hit.ko?1.45:hit.type==='heavy'?1:.78)*(.65+.64*t))
  burst.material.opacity=1-t*t
}

function glove(arm,slot){
  const existing=arm.elbow.getObjectByName('boxing-glove')
  if(existing)return existing
  const glove=asset(kit,'fightGlove',{accent:corners[slot]})
  glove.name='boxing-glove'
  glove.position.y=arm.grip
  glove.scale.x=arm.side
  arm.elbow.add(glove)
  return glove
}

// The regular supporter exposes pivots. Mascots have a pair of bones on
// each skinned limb. Use their own proportions, clothing and expressions.
export function cageRig(model,slot){
  model.userData.onFloor=true
  model.userData.animate(0)
  const human=model.userData.sportRig
  const mascot=!human.torso.parent.visible
  const body=mascot?model.children.find(c=>c.visible&&c.getObjectByName('hipL')):human.torso.parent
  const torso=mascot?body.children.find(o=>o.children.some(c=>c.isSkinnedMesh)):human.torso
  const head=torso.children.find(o=>o.isGroup&&o.position.y>.4)
  const arms=mascot?torso.children.filter(c=>c.isSkinnedMesh).map(m=>{
    const [shoulder,elbow]=m.skeleton.bones
    return {shoulder,elbow,side:Math.sign(m.position.x),grip:elbow.position.y*.81}
  }):human.arms
  const legs=mascot?body.children.filter(c=>c.isSkinnedMesh).map(m=>{
    const [hip,knee]=m.skeleton.bones
    return {hip,knee,ankle:knee.children.find(c=>c.isGroup),side:Math.sign(m.position.x)}
  }):human.legs
  const hipY=mascot?legs[0].hip.parent.position.y:legs[0].hip.position.y
  const legLength=-legs[0].knee.position.y-legs[0].ankle.position.y
  const sole=mascot?.055:.091
  const height=legLength+sole+torso.position.y-hipY+head.position.y
  model.scale.setScalar(mascot?Math.min(1.16,1.26/height):.95)
  for(const arm of arms)arm.glove=glove(arm,slot)
  for(const leg of legs){
    const key='shoe-shadow'+leg.side
    leg.shade=model.getObjectByName(key)||groundShadow(model)
    leg.shade.name=key
  }
  return {body,torso,head,arms,legs,mascot,hipY,legLength,sole,
    shadow:model.getObjectByName('contact-shadow')}
}

// Solve a two-link limb in its parent's coordinates. The pole is projected
// perpendicular to the reach, keeping the elbow outside and the knee forward.
function solve(upper,lower,tip,goal,pole,axisTip=down){
  const axis=upper.parent.worldToLocal(goal).sub(upper.position)
  const a=-lower.position.y
  const d=clamp(axis.length(),Math.abs(a-tip)+.001,a+tip-.001)
  axis.normalize()
  const along=(d*d+a*a-tip*tip)/(2*d)
  pole.addScaledVector(axis,-axis.dot(pole)).normalize()
  const joint=axis.clone().multiplyScalar(along)
    .addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)))
  upper.quaternion.setFromUnitVectors(down,joint.clone().normalize())
  const lowerAxis=axis.multiplyScalar(d).sub(joint)
    .applyQuaternion(upper.quaternion.clone().invert()).divide(upper.scale)
  lower.quaternion.setFromUnitVectors(axisTip,lowerAxis.normalize())
}

function stance(a,model,r){
  const {body,torso,legs,head,legLength,hipY,sole,shadow}=r
  const {shock,slip,fold,fall,turn,step,load,heavy,side,breath,lean,recoverGuard}=a
  const up=1-fall
  const drive=(heavy?1:.66)*turn
  const roll=lean*(-.372*slip+.11*shock)+side*(a.combo?.172:.105)*load
  const sink=.105+.053*a.cover+.032*a.brace-.049*a.win+.075*load+.155*slip+.064*shock+.39*fold+.012*breath+.034*recoverGuard
  const height=lerp(sole+legLength*(1-sink),r.mascot?.248:.221,fall)
  model.position.set(a.x,.108,a.z)
  model.rotation.set(0,a.yaw,0)
  body.rotation.set(-fall*1.52,(.061-side*.29*drive+side*.145*load)*up,0,'YXZ')
  body.position.set(lean*.032*slip,height,.037*step-.038*load)
    .sub(v(0,hipY,0).applyQuaternion(body.quaternion))
  torso.rotation.set((.112+.127*a.cover-.083*a.brace-.18*a.stun+.145*drive+.21*slip-.222*shock+.113*fold)*up,
    (.126-side*.58*drive+side*.31*load+lean*.163*shock)*up,roll*up,'YXZ')
  torso.position.z=(.014+.067*drive-.033*load-.038*shock-.025*recoverGuard)*up
  head.rotation.set(.062+.154*a.cover-.137*a.win-.08*drive-.31*shock+.19*fall,
    -.78*(torso.rotation.y+body.rotation.y)+lean*.184*shock,-.39*roll-lean*.14*shock)
  shadow.scale.set(1.05,1,.83+.84*fall)
  shadow.position.set(0,.013,-.11*fall)
  const yaw=model.getWorldQuaternion(new T.Quaternion())
  for(const leg of legs){
    const {hip,knee,ankle,side:s,shade}=leg
    const lead=s<0
    const push=lead?0:drive
    const lift=lead?.052*Math.sin(step*Math.PI):.044*push
    const width=(r.mascot?.175:.153)+.033*slip+.036*fold
    // Load over the rear foot without dragging both shoes back. Let the
    // front foot land first and the rear heel turn through the drive.
    const split=legLength*(lead?.26+.09*step:-.29-.175*step)+.047*load/model.scale.x
    const pos=v(s*width,sole+lift+.03*fall,lerp(split,legLength*(lead?.84:.64),fall))
    solve(hip,knee,ankle.position.length(),model.localToWorld(pos.clone()),
      v(s*.22,fall,1),ankle.position.clone().normalize())
    const angle=new T.Quaternion().setFromEuler(new T.Euler(
      .33*push-.45*fall,s*(lead?.095:.49)-.36*push,0,'YXZ'))
    ankle.quaternion.copy(knee.getWorldQuaternion(new T.Quaternion())).invert().multiply(yaw).multiply(angle)
    const foot=model.worldToLocal(ankle.getWorldPosition(v()))
    shade.position.set(foot.x,.015,foot.z+.037)
    shade.scale.set(.38-lift,1,.49-2*lift)
  }
  a.face=head.getWorldPosition(v())
}

function guard(a,model,r){
  const {slip,shock,reach,side,load,fall,heavy}=a
  const face=model.worldToLocal(a.face.clone())
  for(const arm of r.arms){
    const {side:s,shoulder,elbow}=arm
    const punching=s===side&&a.rival
    const target=face.clone().add(v(s*((r.mascot?.264:.189)+.097*shock),
      -.121-.083*shock-.246*fall+.031*slip,.202+(s<0?.059:0)+.032*slip))
    // Close the two gloves in front of the eyes, then absorb a block with the elbows.
    if(a.cover){
      const receive=face.clone().add(v(s*(r.mascot?.145:.11),-.064,.264-.037*a.brace))
      target.lerp(receive,a.cover)
    }
    target.x+=s*(.116*a.stun+.079*a.open)
    target.y-=.034*a.open+.12*a.stun
    if(punching){
      target.x+=s*(load*(heavy?.092:.031)+.027*a.recoverGuard)
      target.y+=.039*a.recoverGuard-load*(heavy?.098:.036)
      target.z-=load*(heavy?.174:.064)+.027*a.recoverGuard
      if(reach>0){
        // A clean shot ends on the near surface of the opponent's cheek.
        // A slip keeps the fist on the original line instead of steering it.
        const victim=a.rival
        const start=model.worldToLocal(shoulder.getWorldPosition(v()))
        const shoulderY=start.y
        const aim=model.worldToLocal(victim.face.clone())
        // Very short mascots land on the sternum without stretching their arms.
        const bodyShot=r.mascot&&!victim.rig.mascot&&aim.y-shoulderY>.38
        if(bodyShot)model.worldToLocal(victim.rig.torso.getWorldPosition(aim))
        if(a.missed){
          aim.set(s*.048,face.y-.085,.718)
        }else if(a.blocked){
          // Aim at the actual covering glove, including on short mascot rigs.
          const other=victim.rig.arms.find(arm=>arm.side===-s)??victim.rig.arms[0]
          model.worldToLocal(other.glove.getWorldPosition(aim))
          aim.add(start.sub(aim).setLength(.108*(1+victim.scale/a.scale)))
        }else{
          const pad=(bodyShot?.155:victim.rig.mascot?.225:.178)*victim.scale/a.scale+.104
          const d=Math.max(.001,Math.hypot(aim.x,aim.z))
          aim.x=aim.x*(1-pad/d)+s*.031
          aim.z*=1-pad/d
          aim.y=bodyShot?Math.min(aim.y+.055,shoulderY+.137):
            clamp(aim.y-.078,shoulderY-.19,shoulderY+.263)
        }
        target.lerp(aim,reach)
      }
    }else{
      target.z-=.047*a.turn
      target.y+=.048*a.turn
    }
    if(a.win)target.lerp(face.clone().add(v(s*.33,.237+.018*a.breath,.027)),a.win)
    target.lerp(v(s*.466,.141,-.32-.12*s),fall)
    const flare=punching&&heavy?.68*reach:0
    solve(shoulder,elbow,-arm.grip,model.localToWorld(target),
      v(s*(.61+flare),-1,-.16-.21*load))
  }
}

// A common plane keeps all four labels above the silhouettes, including
// the far fighter, as the camera moves between the duel and group views.
function placeLabels(frames,actors,focused,camera,targetId){
  const multi=frames.length>2
  const order=multi?[...frames].sort((a,b)=>a.homeX-b.homeX):frames
  let height=2.01,width=.84
  if(multi&&camera){
    const root=actors.get(order[0].p.id).model.parent
    const center=root.localToWorld(v(0,.88,0))
    const span=2*center.distanceTo(camera.position)/camera.projectionMatrix.elements[5]
    width=span*Math.min(.186,.22*camera.aspect)
    const row=camera.localToWorld(v(0,.268*span,-center.distanceTo(camera.position)))
    root.worldToLocal(row)
    height=row.y
    for(const a of frames)a.labelZ=row.z
  }
  for(const [i,a] of order.entries()){
    const tag=actors.get(a.p.id).tag
    if(!tag)continue
    const sprite=tag.sprite
    sprite.visible=true
    if(multi){
      sprite.scale.set(width,width*.25,1)
      sprite.position.set((i-(order.length-1)/2)*width*1.075,height,a.labelZ??0)
    }else{
      sprite.scale.set(.78,.195,1)
      const point=sprite.parent?sprite.parent.worldToLocal(a.face.clone()):a.face
      sprite.position.set(point.x,point.y+.36,point.z)
    }
    const selected=multi&&focused&&targetId===a.p.id
    sprite.material.color.set(a.p.attack?.type==='heavy'?0xffad81:a.cover>.7?0x84f5ff:selected?0xffe482:0xffffff)
  }
}

const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
export function placeCageCamera(camera,game,selfId,time,dt,z,count){
  const multi=count>2
  const narrow=clamp((1.1-camera.aspect)/.6,0,1)
  const ease=1-Math.exp(-7*dt)
  // Apply a short impulse only to the local duel. No accumulating camera offset
  // and no additional player motion on the server or on spectator cameras.
  const hit=game.impact
  const age=time-hit?.at
  const visible=hit&&!hit.dodged&&(hit.target===selfId||hit.actor===selfId)
  const kick=!reduced?.matches&&visible&&age>=0&&age<220?
    Math.sin(age*.031)*Math.exp(-age/92)*(hit.blocked?.42:hit.ko?1.45:hit.type==='heavy'?1:.57):0
  camera.position.y+=((multi?2.91+.88*narrow:1.88-.358*narrow)-camera.position.y)*ease
  camera.position.z+=(z+(multi?3.91-.61*narrow:3.42-1.014*narrow)-camera.position.z)*ease
  camera.lookAt(kick*.028,.88+kick*.049,z)
  if(kick)camera.rotateZ(kick*.009)
}

export function animateCage(game,time,actors,focused=false,camera,targetId){
  const frames=cageFrame(game,time)
  for(const a of frames){
    const actor=actors.get(a.p.id)
    const {model,rig}=actor
    if(actor.down&&a.p.hp>0)actor.riseAt=game.serverTime??time
    actor.down=a.p.hp<=0
    if(actor.riseAt!=null&&!actor.down&&!a.p.attack){
      const rise=smoothstep(time-actor.riseAt,0,540)
      a.fall=1-rise
      a.fold=Math.sin(rise*Math.PI)
      a.x-=Math.sin(a.yaw)*.20*a.fall
      a.z-=Math.cos(a.yaw)*.20*a.fall
      if(rise===1)delete actor.riseAt
    }else delete actor.riseAt
    a.rig=rig
    a.scale=model.scale.x
    stance(a,model,rig)
  }
  // Place both defending gloves before any intercepted punches are solved.
  const order=frames.some(a=>a.blocked)?[...frames].sort((a,b)=>Number(a.blocked)-Number(b.blocked)):frames
  for(const a of order){
    const actor=actors.get(a.p.id)
    const {model,rig}=actor
    guard(a,model,rig)
    if(model.parent)highlight(actor,a,time)
  }
  placeLabels(frames,actors,focused,camera,targetId)
}
