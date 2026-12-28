// Track the carrier rather than each touch. Work in attacking coordinates
// so team changes reverse both the camera and keyboard axes together.
export function followFootball(camera,rig,p,x,z,bx,bz,dt,g){
  const sign=p?.team===1?-1:1
  const keeper=p?.role==='keeper'
  const gap=Math.hypot(x-bx,z-bz)
  const wide=Math.min(1,gap/16)
  const portrait=Math.min(1.52,Math.max(1,.74/camera.aspect))
  const clamp=v=>Math.max(0,Math.min(1,v))
  const close=keeper?0:clamp((5.6-gap)/4.4)*clamp((6-sign*z)/2.4)
  const weight=keeper?.39:.45
  const lateral=(x+(bx-x)*weight)*(.79-.26*close)
  const lead=(keeper?2.18:2.02)*(1-wide)
  const center=sign*(z+(bz-z)*weight)-lead
  const drift=1-Math.exp(-6.3*dt)
  const ease=(last,target,factor)=>last==null?target:last+(target-last)*factor
  rig.x=ease(rig.x,lateral,drift)
  rig.z=ease(rig.z,Math.min(8.85,Math.max(-8.85,center)),drift)
  rig.zoom=ease(rig.zoom,wide,1-Math.exp(-4.6*dt))
  const height=((keeper?4.45:5.04)+rig.zoom*8.36)*portrait
  const depth=((keeper?6.66:7.06)+rig.zoom*7.11)*portrait
  // Project the nearest player's feet onto the turf, leaving room below
  // the control ring for the keyboard strip. A long throw should never
  // pull a human goalkeeper off the bottom of the screen.
  const aim=.61,dy=height-aim
  const tan=Math.tan(camera.fov*Math.PI/360)
  const slope=tan*.714
  const near=(slope*(height*dy+depth*depth)-aim*depth)/(dy+slope*depth)
  const look=Math.max(rig.z,Math.max(sign*z,sign*bz)-near)

  // Fit the player and ball at their own perspective depths. With the ball
  // under control, also show the two posts, even from the opposite corner
  // on a portrait screen. Keep the pitch constant as we pull back so one
  // extra metre of camera distance expands every horizontal interval equally.
  const base=Math.hypot(depth,dy),sin=dy/base,cos=depth/base
  const width=tan*camera.aspect*.89
  let left=-Infinity,right=Infinity,minDistance=base
  function include(x,y,z){
    const forward=look-z,up=y-aim
    const offset=forward*cos-up*sin
    left=Math.max(left,x-offset*width)
    right=Math.min(right,x+offset*width)
    const rise=forward*sin+up*cos
    minDistance=Math.max(minDistance,rise/(tan*.79)-offset,-rise/(tan*.70)-offset)
  }
  include(x,1.82,sign*z)
  include(bx,1.64,sign*bz)
  if(close>0){
    const goalZ=sign*z*(1-close)-9.5*close
    include(x*(1-close)-2.55*close,2.4,goalZ)
    include(x*(1-close)+2.55*close,2.4,goalZ)
    const mate=g?.players.find(q=>q.team===p?.team&&q.slot!==p?.slot&&q.role==='field')
    if(mate){
      const show=close*clamp((14-Math.hypot(mate.x-x,mate.z-z))/3)
      const mx=x+(mate.x-x)*show,mz=sign*(z+(mate.z-z)*show)
      include(mx,1.85,mz)
      include(mx,0,mz)
    }
  }
  minDistance=Math.max(minDistance,(left-right)/(2*width))
  // Open in time to follow the ball, settle gradually once it is trapped.
  rig.fit=Math.max(minDistance,ease(rig.fit,minDistance,drift))
  const cx=Math.max(left-rig.fit*width,Math.min(right+rig.fit*width,rig.x))
  camera.position.set(cx,aim+rig.fit*sin,sign*(look+rig.fit*cos))
  camera.lookAt(cx,aim,sign*look)
}
