import {RIM_Z,HALF_LIMIT} from './hoops-half.mjs'

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export const toRim=p=>Math.hypot(p.x,p.z-RIM_Z)
export const approach=p=>(p.vz*(RIM_Z-p.z)-p.vx*p.x)/Math.max(toRim(p),.01)

// A step-back on the wing goes away from the rim. Near the centre line,
// plant towards the open shoulder so Q still creates room inside the court.
export function retreat(p){
  const d=toRim(p)
  let x=p.x/Math.max(.01,d),z=d>.01?(p.z-RIM_Z)/d:1
  const left=p.x+5.73,right=5.73-p.x
  if(z>0&&p.z+z*1.54>HALF_LIMIT){
    z=Math.max(0,HALF_LIMIT-p.z)/1.55
    const side=right<1.46?-1:left<1.46?1:Math.sign(p.dx)||Math.sign(p.x)||-p.hand
    x=side*Math.sqrt(Math.max(0,1-z*z))
  }else if(x*1.54>right||-x*1.54>left){
    x=clamp(x,-Math.max(0,left)/1.55,Math.max(0,right)/1.55)
    z=Math.sqrt(1-x*x)
  }
  return {x,z}
}

// Measure an actual window across the segment. A player behind the receiver
// should never turn a clear pass into a forced bounce.
export function passGap(g,from,to){
  const dx=to.x-from.x,dz=to.z-from.z
  const len=Math.max(.01,dx*dx+dz*dz)
  let gap=Infinity
  for(const q of g.players){
    if(q.team===from.team)continue
    const x=q.x-from.x,z=q.z-from.z
    const t=(x*dx+z*dz)/len
    if(t>.095&&t<.905)gap=Math.min(gap,Math.hypot(x-t*dx,z-t*dz))
  }
  return gap
}

export function makePass(g,passer,target){
  const length=distance(passer,target)
  const cut=approach(target)>1.05 && toRim(target)<toRim(passer)+.45
  const bounce=length>2.35 && length<8.4 && passGap(g,passer,target)<.79
  const passType=bounce?'bounce':cut?'lead':'chest'
  const windup=bounce?.078:.058
  const duration=clamp(.217+length*.02+(bounce?.042:0),.245,.395)
  const lead={}
  if(cut){
    const dt=duration-windup
    lead.leadX=clamp(target.x+target.vx*dt,-5.83,5.83)-target.x
    lead.leadZ=clamp(target.z+target.vz*dt,-9.73,HALF_LIMIT)-target.z
  }
  return {kind:'pass',passType,cut,windup,...lead,from:passer.slot,to:target.slot,
    x:passer.x,z:passer.z,tx:target.x,tz:target.z,ty:1.21,start:g.time,duration,points:0}
}

// The gather can begin immediately on a catch and last until manual release.
// A dribble after the catch breaks the quick finish but can still earn an assist.
export function nextPlay(g,p,kind,lane){
  const touch=p.touch
  const age=g.time-p.receivedAt
  const planted=p.gatherAt>=p.receivedAt && p.gatherAt-p.receivedAt<.48 && g.time-p.gatherAt<1.08
  const fresh=age<.53||planted
  const distance=toRim(p)
  const info={}
  if(touch?.kind==='pass'&&age<=2.5)info.assist=touch.from
  if(fresh&&touch?.kind==='board'&&distance<=2.12&&kind==='layup'){
    info.play='putback'
    const phase=(g.time-p.started)/(p.until-p.started)
    if(p.pose==='rebound'&&phase>.14&&phase<.85){
      if(age<.17&&phase<.62&&distance<1.61)info.tip=phase
      else info.settle=(.85-phase)*(p.until-p.started)
    }
  }else if(kind==='layup'&&distance>1.83&&lane>.53){
    info.play='floater'
  }else if(fresh&&touch?.kind==='pass'){
    if(kind==='shot')info.play='catch'
    else if(touch.cut||approach(p)>1.1)info.play='cut'
  }
  return info
}

// The radius of the orange iron is .31. At first contact the ball centre
// is one ball radius plus the tube radius above the rim, never outside it.
export function rimTarget(p,power,hit){
  if(hit)return {tx:0,ty:3.05,tz:RIM_Z}
  const side=Math.abs(p.vx)>1.55?Math.sign(p.vx):Math.abs(p.x)>.46?-Math.sign(p.x):-p.hand
  const depth=clamp((100-power)*.003,.035,.205)
  return {tx:side*Math.sqrt(.31**2-depth**2),ty:3.217,tz:RIM_Z+depth}
}
