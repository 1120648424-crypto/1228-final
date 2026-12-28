import * as T from './vendor/three.js'
import {buildFanSection,poseFan} from './stand-fans-model.js'

// Local scene dressing. There are no player objects, identities, picks,
// seats to reserve, or timers here. Rendering and event ownership stay with
// the venue so an idle stand can stay completely still.
const reactions=new Map([
  ['cheer','cheer'],['flare','cheer'],['dance','cheer'],['high','raise'],
  ['raise','raise'],['clap','clap'],['oooh','oooh'],['nooo','nooo']
])
const small=[0,3,5,6,8,11]
const {smoothstep}=T.MathUtils
const distance2=(p,s)=>(p.x-s.x)**2+(p.z-s.z)**2
const numberOf=seat=>seat?.label??seat

// The spectator's eye may be on either side of the aisle. Test the actual
// cone from that eye to the lower corners of the 16:9 video, including the
// largest raised arm span, so a wave never pops into a seated user's film.
function inSightline(p,s,room){
  const depth=p.z-room.screenZ-.055
  if(depth<=0||s.z>p.z+.3)return false
  const t=Math.min(1,(p.z-s.z+.84)/depth)
  const low=room.screenHeight/2+1-room.screenWidth*9/32
  const x=Math.abs(s.x-p.x*(1-t))-room.screenWidth*t*.5
  const y=p.y*(1-t)+low*t-s.height
  // The head is taller but narrower than the outstretched arms. Separate
  // envelopes retain spectators on either side of the projected picture.
  return (x<=.35&&y<=1.805)||(x<=.69&&y<=1.67)
}

export function createStandFans(world){
  const frustum=new T.Frustum(),matrix=new T.Matrix4(),sphere=new T.Sphere()
  const taken=new Set(),people=[]
  let enabled=false,disposed=false,section,layout
  let wave='',started=0,until=0,resting=false,detail=0,nearby=0,shown=0

  function reset(){
    wave='';until=0;resting=false;detail=0;nearby=0;shown=0;layout=null
    section?.show(0,0,0)
  }
  function setEnabled(on){
    if(disposed||Boolean(on)===enabled)return
    enabled=Boolean(on)
    if(!enabled)reset()
  }
  function react(type,now=performance.now(),reducedMotion=false){
    const action=reactions.get(type)
    if(!enabled||!action||reducedMotion||!shown)return
    if(wave&&now-started<320)return
    wave=action
    started=now
    until=now+2380
  }
  function needsFrame(now){
    return enabled&&Boolean(wave)&&now<until
  }
  function update(now,{room,camera,viewer,seat,destination,roster=[],selfId,model,reducedMotion=false}){
    if(!enabled)return
    if(layout&&layout!==room)reset()
    const changed=room!==layout
    layout=room
    if(reducedMotion||now>=until)wave=''
    taken.clear()
    people.length=0
    if(viewer)people.push(viewer)
    if(seat!=null)taken.add(numberOf(seat))
    if(destination!=null)taken.add(numberOf(destination))
    for(const player of roster){
      if(player.seatId)taken.add(player.seatId)
      if(player.id===selfId||player.seated)continue
      const actor=model?.(player.id)
      const point=actor?actor.visible!==false&&actor.position:player.position
      if(point)people.push(point)
    }
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const eye=camera.position
    let mask=0,front=0,back=0,close=0,closeDetail=0
    shown=0
    for(let i=0;i<room.seats.length;i++){
      const s=room.seats[i],id=room.capacity===6?small[i]:i,bit=1<<id
      if(taken.has(s.label))continue
      // Release within the approach zone. Separate thresholds keep a fan
      // from flashing in and out as a guest walks along the aisle edge.
      const threshold=nearby&bit?1.10**2:1.01**2
      let near=false
      for(const point of people)if(distance2(point,s)<threshold){near=true;break}
      if(near){close|=bit;continue}
      if(distance2(eye,s)<.78**2&&eye.y<s.height+2.34)continue
      if(seat&&inSightline(eye,s,room))continue
      sphere.center.set(s.x,s.height+.99,s.z-.18)
      sphere.radius=1.26
      if(!frustum.intersectsSphere(sphere))continue
      mask|=bit
      if(sphere.center.distanceToSquared(eye)<(detail&bit?43:33))closeDetail|=bit
      if(eye.z-s.z<.42)front|=bit
      if(eye.z-s.z>-.18)back|=bit
      shown++
    }
    nearby=close
    detail=closeDetail
    if(!shown){
      section?.show(0,0,0)
      wave=''
      if(changed)resting=false
      return
    }
    if(!section){
      section=buildFanSection()
      world.add(section.mesh)
    }
    if(changed||wave||!resting){
      for(let i=0;i<room.seats.length;i++){
        const s=room.seats[i],id=room.capacity===6?small[i]:i
        const delay=.117*(s.row-1)+.059*(s.column-2)+.01*(id%3)
        const t=wave?(now-started)/1000-delay:0
        const gain=wave?smoothstep(t,0,.31)*(1-smoothstep(t,1.14,1.82)):0
        poseFan(section.slots[id],s,room,wave,t,gain)
      }
      section.dirty()
      resting=!wave
    }
    section.show(mask,front,back,detail)
  }
  function dispose(){
    setEnabled(false)
    disposed=true
    section?.dispose()
    section=null
    people.length=0
    taken.clear()
  }
  return {setEnabled,reset,react,needsFrame,update,count:()=>shown,dispose}
}

