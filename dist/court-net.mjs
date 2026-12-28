import {releaseTime} from './hoops-air.mjs'

const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v))
function ease(t){
  t=clamp(t)
  return t*t*(3-2*t)
}

// The first half-wave loads the cord. After peak tension it oscillates
// freely. Evaluate from match time so a late spectator sees the same pose.
function impulse(t,peak,frequency,damping){
  if(t<=0)return 0
  if(t<peak)return ease(t/peak)
  const age=t-peak
  return Math.cos(age*frequency)*Math.exp(-damping*age)
}

export function basketResponse(rim,net){
  const attribute=net.geometry.attributes.position
  const home=attribute.array.slice()
  const bounds=net.geometry.boundingSphere,restRadius=bounds.radius
  const y=rim.position.y,z=rim.position.z
  let active=false,last
  return (g,now)=>{
    // A dunk is already through the hoop by the end of the flight. A
    // jumper or layup starts falling through it on the finish snapshot.
    const f=g.finish??g.ball.flight
    if(!active&&!f)return
    const dunk=f?.kind==='dunk'
    const entering=f?.points>0&&(dunk||g.finish)
    // In dunkBall the centre drops from 3.25 m with v=1.45 m/s, g=9.8.
    const start=dunk?releaseTime(f)+(Math.sqrt(1.45**2+2*9.8*.2)-1.45)/9.8:f?.duration
    const age=entering?now-f.start-start:Infinity
    if(age<(dunk?-.082:0)||age>=.55){
      if(!active)return
      attribute.array.set(home)
      attribute.needsUpdate=true
      bounds.radius=restRadius
      rim.rotation.x=Math.PI/2
      rim.position.set(0,y,z)
      active=false
      return
    }
    if(active&&last===now)return
    if(!active)bounds.radius=restRadius+.17
    active=true;last=now
    const fade=1-ease((age-.39)/.16)
    // Rotate the front lip about the hinge at the backboard bracket.
    const tilt=dunk?.134*impulse(age+.082,.086,34,11)*fade:0
    const sn=Math.sin(tilt),cs=Math.cos(tilt)-1
    rim.rotation.x=Math.PI/2+tilt
    rim.position.set(0,y-.31*sn,z+.31*cs)
    const length=Math.max(.1,Math.hypot(f.x,f.z-f.tz))
    const dx=-f.x/length,dz=(f.tz-f.z)/length
    const position=attribute.array
    // The first ring stays attached. Lower rows flare, stretch and then
    // swing a little in the incoming direction after the ball has cleared.
    for(let row=0;row<=5;row++){
      const depth=row/5
      const t=age-depth*(dunk?.059:.037)
      const tug=impulse(t,dunk?.113:.083,28,7.6)*fade*depth
      const swell=1+Math.max(0,tug)*.32
      const swing=impulse(t-.081,.098,23,7.6)*fade*depth*.046
      for(let i=3*14*row;i<3*14*(row+1);i+=3){
        const lever=(.31+home[i+2])*(1-.65*depth)
        position[i]=home[i]*swell+dx*swing
        position[i+1]=home[i+1]-lever*sn-tug*(dunk?.177:.139)
        position[i+2]=home[i+2]*swell+lever*cs+dz*swing
      }
    }
    attribute.needsUpdate=true
  }
}

// Rear panel coordinates: lateral in [-1,1], v from lawn to crossbar.
// The visual ball and fixed mesh sample exactly the same sloped back face.
export function goalDepth(lateral,v){
  return 1.2-.36*v+.095*(1-lateral*lateral)*Math.sin(Math.PI*v)
}
const height=(fl,t)=>Math.max(.18,fl.ty-4.9*t*t)
function impact(fl){
  const speed=clamp(Math.abs(fl.tz-fl.z)/(fl.duration-(fl.contact||0)),4.8,15)
  const lateral=fl.tx/2.5
  const roof=2.35-.055*(1-lateral*lateral)
  // A low drive meets a deeper part of the net as it drops. Allow for
  // the ball radius and the small slope across the surrounding strands.
  let contact=.88/speed
  for(let i=0;i<3;i++)contact=(goalDepth(lateral,height(fl,contact)/roof)-.194)/speed
  const high=ease((height(fl,contact)-.34)/.64)
  const stroke=(.138+.267*high)*(.78+.22*clamp(((fl.power??85)-55)/45))
  const peak=clamp(2*stroke/speed,.054,.15)
  return {speed,contact,stroke,peak,ty:fl.ty}
}
function plunge(hit,t){
  const {contact,speed,stroke,peak}=hit
  if(t<contact)return speed*t
  const u=(t-contact)/peak
  const deepest=speed*contact+stroke
  const depth=u<1?speed*contact+stroke*u*(2-u):
    deepest+(.66-deepest)*ease((t-contact-peak)/.275)
  // Low drives run into the tension of the laced ground edge. The mesh is
  // free to stretch further up, while its bottom row cannot leave the turf.
  return depth>1.09?1.09+(depth-1.09)*ease((height(hit,t)-.18)/.265):depth
}

// Only post-goal presentation uses this path. Shots, saves and misses keep
// their original physics. The ball settles inside the goal before restart.
export function goalBall(fl,age){
  return {x:fl.tx,y:height(fl,age),z:fl.tz+Math.sign(fl.tz)*plunge(impact(fl),age)}
}

function panel(net,count){
  const attr=net.geometry.attributes.position
  // All rear vertices are contiguous. Roof, side panels and posts are fixed.
  const home=attr.array.slice(0,count*3)
  const tether=new Float32Array(count)
  for(let i=0;i<count;i++){
    const x=home[3*i],y=home[3*i+1]
    tether[i]=ease((2.5-Math.abs(x))/.47)*ease(y/.32)*ease((2.29-y)/.49)
  }
  function upload(){
    attr.clearUpdateRanges()
    attr.addUpdateRange(0,home.length)
    attr.needsUpdate=true
  }
  function deform(fl,hit,t){
    const side=Math.sign(fl.tz)
    const z=plunge(hit,t),y=height(fl,t)
    const age=t-hit.contact
    const pull=Math.max(0,z-hit.speed*hit.contact)
    const after=age-hit.peak
    const fade=1-ease((t-.47)/.17)
    const clearance=.194+.036*ease(age/.023)
    for(let i=0;i<count;i++){
      if(tether[i]===0)continue
      const j=3*i
      const dx=home[j]-fl.tx,dy=home[j+1]-y
      const d2=dx*dx+dy*dy
      const delay=Math.sqrt(d2)*.051
      const wave=impulse(after-delay,.116,26,8)
      const load=(1.07*pull-.26*hit.stroke*wave)*Math.exp(-1.72*d2)
      let offset=load*tether[i]*fade
      // Keep the line segments between neighbouring knots outside the
      // sphere, including the lowest row where the net meets the ground.
      if(d2<clearance*clearance){
        const required=z+Math.sqrt(clearance*clearance-d2)-(home[j+2]-fl.tz)*side
        offset=Math.max(offset,required)
      }
      attr.array[j+2]=home[j+2]+side*offset
    }
    upload()
  }
  return {deform,reset(){attr.array.set(home);upload()}}
}

export function goalResponse(nets,count){
  const panels=nets.map(net=>panel(net,count))
  let active,hit,start,last
  return (g,now)=>{
    const fl=g.finish
    const selected=fl?.kind==='kick'&&fl.points>0?panels[fl.tz>0?1:0]:null
    if(!selected){
      if(!hit&&!active)return
      if(active)active.reset()
      active=null
      hit=null
      return
    }
    if(!hit||start!==fl.start){
      hit=impact(fl)
      start=fl.start
    }
    const t=now-fl.start-fl.duration
    const next=t>=hit.contact&&t<.64?selected:null
    if(active&&active!==next)active.reset()
    if(next&&(!active||last!==now))next.deform(fl,hit,t)
    active=next
    last=now
  }
}
