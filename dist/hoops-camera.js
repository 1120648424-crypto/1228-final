import {RIM_Z} from './hoops-half.mjs'
import * as T from './vendor/three.js'

const limit=(x,min,max)=>Math.max(min,Math.min(max,x))

// Exact critically damped spring for a fixed target over dt. Fast dolly on
// defensive transitions, slow zoom on passes, no rotation on possession changes.
function spring(state,key,goal,omega,dt){
  const v=key+'Vel'
  if(state[key]===undefined){state[key]=goal;state[v]=0;return goal}
  const error=state[key]-goal, impulse=state[v]+omega*error
  const decay=Math.exp(-omega*dt)
  state[v]=(state[v]-omega*impulse*dt)*decay
  state[key]=goal+(error+impulse*dt)*decay
  return state[key]
}

export function follow(camera,rig,me,selfX,selfZ,bx,bz,g,dt,wide,zoom,height=0,ballY){
  // Both teams share the same view from the centre line. Pull back for
  // the clear so the player can see the arc, corners and outlet teammate.
  const clearing=g.clearTeam!=null
  const mobile=1-T.MathUtils.smoothstep(camera.aspect,.75,1.13)
  const short=height>0?1-T.MathUtils.smoothstep(height,415,610):0
  const flight=g.ball.flight
  const mate=g.players.find(q=>q.team===me.team&&q!==me)
  const receiver=flight?.kind==='pass'?g.players[flight.to]:null
  const outlet=receiver||(g.ball.owner===me.slot?mate:null)
  const spread=limit(Math.hypot(selfX-bx,selfZ-bz)/9,0,1)
  const pull=spring(rig,'pull',wide||clearing?1:spread,7,dt)
  const scale=spring(rig,'scale',(1-.055*limit(zoom||0,-3,3))*Math.max(1,.58/camera.aspect),9,dt)
  // Bring the near-side finish into view without rotating the controls.
  // Use player and hoop positions, never the height of a bouncing ball.
  const paint=1-T.MathUtils.smoothstep(Math.hypot(selfX,selfZ-RIM_Z),1.85,5.55)
  const action=1-T.MathUtils.smoothstep(Math.hypot(bx,bz-RIM_Z),2.5,5.5)
  const close=spring(rig,'close',clearing||wide?0:paint*action,7.2,dt)
  const drift=(1-pull)*.26
  const track=limit(selfX*drift+(bx-selfX)*.08,-1.38,1.38)
  // On a phone centre the passing lane between the two players. Fitting an
  // entire empty sideline would make both the ball and the shooter tiny.
  const left=Math.min(0,selfX,bx,outlet?.x??0)
  const right=Math.max(0,selfX,bx,outlet?.x??0)
  const tx=T.MathUtils.lerp(track,clearing?0:(left+right)*.46,mobile)
  const x=spring(rig,'x',tx,10,dt)
  const z=spring(rig,'z',-5.05+(selfZ+5)*.22*(1-pull)-1.07*close,10,dt)
  const y=spring(rig,'y',clearing?.62:.9+.52*close,8,dt)
  camera.position.set(x*1.19,y+(5.5+1.42*pull-1.05*close)*scale,z+(8.33+1.47*pull-1.42*close)*scale)
  camera.lookAt(x,y,z)
  camera.updateMatrixWorld(true)
  const tan=Math.tan(camera.fov*Math.PI/360)
  const point=rig.point??=new T.Vector3()
  const top=.88-.20*short-.12*mobile
  const bottom=.72-.14*short-.13*mobile
  function fit(px,py,pz,ceiling=top){
    point.set(px,py,pz).applyMatrix4(camera.matrixWorldInverse)
    const minDepth=Math.max(Math.abs(point.x)/(.88*tan*camera.aspect),
        Math.abs(point.y)/((point.y<0?bottom:ceiling)*tan))
    return minDepth+point.z
  }
  // Enforce the current ball and hoop bounds on this frame, even during a
  // full-width pass. Anticipate a receiver smoothly, ease back after a catch.
  const high=flight?ballY??(flight.kind==='shot'?4.64:flight.kind==='pass'?1.68:3.94):1.72
  const visible=Math.max(0,fit(selfX,0,selfZ),fit(selfX,2.78,selfZ),
    fit(-.87,3.86,RIM_Z),fit(.87,3.86,RIM_Z),fit(bx,high,bz,top-.083),fit(bx,.14,bz))
  let ahead=visible
  if(clearing)ahead=Math.max(ahead,fit(-5.5,0,-.48),fit(5.5,0,-.48))
  if(outlet&&(receiver||mobile>0))ahead=Math.max(ahead,fit(outlet.x,2.15,outlet.z))
  rig.safety=rig.safety===undefined?ahead:
    Math.max(visible,Math.min(ahead,rig.safety+dt*(receiver?18:10)),rig.safety*Math.exp(-3*dt))
  camera.translateZ(rig.safety)
  camera.updateMatrixWorld(true)
}

export function meterPosition(camera,el,x,z,w,h,rig,others){
  if(!el||el.hidden){rig.meterSide=0;return}
  if(w<=750){
    el.style.left=''; el.style.top=''
    return
  }
  const at=new T.Vector3(x,1.21,z).project(camera)
  const offset=limit(h*.12,60,155)
  if(!rig.meterSide){
    const score=side=>{
      const goal=at.x+side*2*offset/w
      if(Math.abs(goal)>.92)return -5
      let clearance=.4
      for(const q of others){
        if(q.curX===x&&q.curZ===z)continue
        const point=new T.Vector3(q.curX,1.2,q.curZ).project(camera)
        clearance=Math.min(clearance,Math.hypot(point.x-goal,.49*(point.y-at.y)))
      }
      return clearance
    }
    rig.meterSide=score(-1)>score(1)+.03?-1:1
  }
  const side=rig.meterSide
  el.style.left=Math.round((at.x+1)*w/2+side*offset)+'px'
  el.style.top=Math.round(limit((1-at.y)*h/2,h*.26,h*.74))+'px'
}
