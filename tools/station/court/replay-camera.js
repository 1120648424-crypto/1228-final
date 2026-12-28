import * as T from './vendor/three.js'
import {RIM_Z} from './hoops-half.mjs'
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
const ease=(a,b,t)=>a+(b-a)*t
// A low three-quarter sideline view. Use the same end of the pitch for the
// whole clip. Following the ball avoids the sudden cuts of a possession flip.
export function replayCamera(camera,rig,clip,ball,dt){
 const hoops=clip.kind==='basketball'
 const end=hoops?RIM_Z:clip.side?9.5:-9.5
 const dir=end<0?1:-1
 const side=clip.shot.x<0?1:-1
 const portrait=clamp((1.22-camera.aspect)*1.45,0,1)
 const d=Math.hypot(ball.x,ball.z-end)
 const paint=1-T.MathUtils.smoothstep(d,hoops?1.4:2.3,hoops?5.4:7.8)
 const jump=hoops?T.MathUtils.smoothstep(ball.y,1.6,3.8):0
 const height=hoops?clamp(ball.y*.69+.39,1.26,3.55):clamp(ball.y*.48+.58,.98,1.58)
 const x=ball.x*(1-.23*paint),z=ease(ball.z,end,.28*paint)
 const pull=hoops?5.55+.5*jump:6.48
 const distance=pull+portrait*2.15
 const yaw=(hoops?.75:.62)-paint*.18
 const speed=1-Math.exp(-dt*16)
 const value=(key,target)=>rig[key]=rig[key]==null?target:ease(rig[key],target,speed)
 const fx=value('tx',x),fy=value('ty',height),fz=value('tz',z)
 const dx=side*Math.sin(yaw)*distance
 const dz=dir*Math.cos(yaw)*distance
 const eyeHeight=hoops?2.50+.48*jump+.72*(1-paint):2.84+.56*(1-paint)
 camera.position.set(clamp(fx+dx,-6.15,6.15),value('ey',eyeHeight),clamp(fz+dz,-10.4,10.4))
 camera.lookAt(fx,fy,fz)
 camera.updateMatrixWorld()
 const project=rig.temp??=new T.Vector3()
 const tan=Math.tan(Math.PI*camera.fov/360)
 // Fit the kick or basket inside the clean area between the replay controls.
 function fit(x,y,z,limit=.74){
   project.set(x,y,z).applyMatrix4(camera.matrixWorldInverse)
   return project.z+Math.max(Math.abs(project.y)/(limit*tan),Math.abs(project.x)/(.84*tan*camera.aspect))
 }
 let room=Math.max(0,fit(ball.x,ball.y+.25,ball.z),fit(ball.x,ball.y-.24,ball.z))
 if(paint>.5&&hoops)room=Math.max(room,fit(0,3.5,end,.81))
 if(room>0)camera.translateZ(Math.min(room,1.55))
 camera.updateMatrixWorld()
}
