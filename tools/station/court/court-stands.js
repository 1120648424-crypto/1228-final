import * as T from './vendor/three.js'
import {instances} from './blender-kit.js'
import sports from './blender/sports.mjs'
import {buildCanopy} from './court-canopy.js'

// A single strip spans the ends and both side walls. Its central run stays
// dark behind the goal net, and the original marks flank the basket.
function ribbon(hoops) {
  const cv=document.createElement('canvas')
  const bands=hoops?5:3
  cv.width=2048;cv.height=128*bands
  const c=cv.getContext('2d')
  const gradients=hoops?['#1a3376','#122958','#16162e','#55283e','#b14124']
                        :['#13366a','#0b4e6b','#071b32','#133753','#026a62']
  const wash=c.createLinearGradient(0,0,2048,0)
  gradients.forEach((color,i)=>wash.addColorStop(i/4,color))
  c.fillStyle=wash;c.fillRect(0,0,2048,124)
  for(let i=0;i<2;i++){
    const x=i?2048:0
    const rim=c.createLinearGradient(x,0,1024,0)
    rim.addColorStop(0,i&&hoops?'#ffc275':'#6df5ff')
    rim.addColorStop(1,'#809bb2')
    c.fillStyle=rim;c.fillRect(i*1024,1,1024,5)
    c.fillStyle='#0a1429';c.fillRect(i*1024,108,1024,16)
    c.fillStyle=rim;c.fillRect(i*1024,114,1024,2)
    const base=422+1204*i
    c.save()
    c.translate(base,59)
    c.transform(1,0,-.19,1,0,0)
    for(let j=0;j<3;j++){
      c.fillStyle=j===2?'#ecfbff':i&&hoops?'#ffb354':'#52e3ef'
      c.fillRect(-294+j*24,-26,14,52)
    }
    c.fillStyle='#f3f9ff'
    c.textAlign='center';c.textBaseline='middle';c.font='900 62px Arial'
    c.fillText('GRANDSTAND',20,2,444)
    c.restore()
    for(let n=0;n<4;n++){
      c.fillStyle='#344660'
      c.fillRect(254+512*n,117,3,8)
      c.fillRect(256+512*n,0,2,6)
    }
  }
  c.fillStyle='#f1f5ff36'
  for(const x of [34,755,1153,1874]){
    for(let j=0;j<9;j++)for(let k=0;k<4;k++)c.fillRect(x+14*j,36+k*15,4,4)
  }
  // Pre-render a small strip for each side and score. Changing the active
  // strip moves UVs on the same texture, with no canvas upload during play.
  for(let row=1;row<bands;row++){
    const orange=row%2===0,base=128*row
    const accent=orange?'#ffbd61':'#67edff'
    const wash=c.createLinearGradient(0,0,0,118)
    wash.addColorStop(0,orange?'#db5d19':'#157aff')
    wash.addColorStop(1,orange?'#88272a':'#163784')
    c.save()
    c.translate(0,base)
    c.fillStyle=wash;c.fillRect(0,-1,2048,128)
    c.fillStyle=accent;c.fillRect(0,2,2048,5)
    c.fillStyle='#081220';c.fillRect(0,109,2048,18)
    c.fillStyle=accent;c.fillRect(0,113,2048,3)
    for(const x of [438,1610]){
      c.save()
      c.translate(x,55);c.transform(1,0,-.18,1,0,0)
      c.fillStyle='#fffefa'
      c.textAlign='center';c.textBaseline='middle'
      c.font='900 78px Arial'
      c.fillText(hoops?(row<=2?'2  POINTS':'3  POINTS'):'G O A L !',0,3,431)
      c.fillStyle=accent
      for(let k=0;k<4;k++){
        for(const side of [1,-1]){
          c.globalAlpha=1-.215*k
          c.fillRect((235+k*31)*side-10,-25,19,51)
        }
      }
      c.restore()
    }
    c.restore()
  }
  const tex=new T.CanvasTexture(cv)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=4
  tex.repeat.y=120/cv.height
  tex.offset.y=1-122/cv.height
  return new T.MeshBasicMaterial({map:tex})
}

export function buildStands(scene,hoops,random){
  const board = ribbon(hoops)
  const faceLights=buildCanopy(scene,hoops)
  const solid = new T.BoxGeometry()
  const finish = new T.MeshBasicMaterial()
  const frame = new T.Object3D()
  const paint = new T.Color()
  const home = {shirt:0x417edd,face:0xe0a27e,trim:0xa4ecff,hair:0x211931}
  const away = {shirt:0xed6f42,face:0xb77151,trim:0xffd69a,hair:0x211526}
  const neutral = {shirt:0xb3cde5,face:0xbd8261,trim:0x568ed0,hair:0x38252a}
  const prototype=[['fanSeated',home],['fanSeated',away],['fanSeated',neutral],
                   ['fanUp',home],['fanUp',away]]
  scene.userData.stands=[]
  const gallery=[]
  const crowds=prototype.map(()=>[])
  for(const end of [true,false])for(const side of [-1,1]){
    const section = new T.Group()
    section.name=end?'baseline':'sideline'
    if(end)scene.userData.stands.push({side,section})
    section.rotation.y=end?(side>0?Math.PI:0):-side*Math.PI/2
    const z=end?-12:-8.35
    const wall=new T.Mesh(new T.PlaneGeometry(end?17:25,1),board)
    wall.position.set(0,.50,z+.10)
    section.add(wall)
    section.updateMatrix()
    const blocks=[]
    const count=end?26:37
    // Each stepped aisle has two half-risers with a lamp. Fill the corner
    // wedges by growing the rows with distance from the pitch.
    for(let row=0;row<8;row++){
      const base=.34+.475*row,depth=z-.48-.67*row
      const width=count+2*row
      const shade=.64-.037*row
      blocks.push([0,base/2,depth,width*.658,base,.68,row%2?0x101830:0x121c36])
      for(let i=0;i<width;i++){
        const center=i-(width-1)/2
        const x=center*.655
        if((i-row+12)%10===5){
          blocks.push([x,base-.086,depth+.163,.65,.19,.33,0x364160],
                      [x,base+.013,depth-.17,.65,.024,.33,0x48567c],
                      [x,base+.027,depth-.062,.38,.021,.041,0x95dbee])
          continue
        }
        if(random()<.055)continue
        const neutralFan=random()<.22
        const orange=(x>0)!==(random()<.23)
        const cheering=!neutralFan && random()<(row===0?.09:.18)
        const variant=neutralFan?2:(cheering?3:0)+Number(orange)
        const weight=shade*(.33+.72*random())
        crowds[variant].push([x+random()*.06-.03,base,depth,
                              .89+random()*.12,.93+random()*.16,
                              random()*.38-.19,weight,section])
      }
    }
    // A bridge closes the far end of the tribune for high-angle cameras.
    const width=end?27:34
    blocks.push([0,4.45,z-6.05,width,2.30,.18,0x111a30],
                [0,5.01,z-5.91,width,.07,.04,0x396b9c],
                [0,5.60,z-5.91,width,.14,.33,0x1b3049],
                [0,5.69,z-5.91,width,.027,.25,0x6ec6db])
    for(let k=-4;k<=4;k++){
      const x=k*width/9
      blocks.push([x,5.27,z-5.90,width/10,.32,.04,0x283f61],
                  [x,5.38,z-5.86,width/11,.054,.03,0xa5d7ee],
                  [x,5.19,z-5.86,.052,.36,.05,0x0e172c])
    }
    const steps=new T.InstancedMesh(solid,finish,blocks.length)
    blocks.forEach(([x,y,z,w,h,d,color],i)=>{
      frame.position.set(x,y,z);frame.scale.set(w,h,d)
      frame.rotation.set(0,0,0);frame.updateMatrix()
      steps.setMatrixAt(i,frame.matrix)
      steps.setColorAt(i,paint.setHex(color))
    })
    section.add(steps)
    scene.add(section)
  }

  // An identical Blender pose and kit needs only one draw across the
  // whole stadium. Keep section membership for the camera-side cutaway.
  for(const [variant,fans] of crowds.entries()){
    if(!fans.length)continue
    const [name,palette]=prototype[variant]
    const batch=instances(sports,name,fans.length,palette)
    const seats=[]
    const unit=batch.geometry.boundingBox
    fans.forEach(([x,y,z,w,h,yaw,weight,section],i)=>{
      frame.position.set(x,y,z);frame.scale.set(w,h,w)
      frame.rotation.set(0,yaw,0);frame.updateMatrix()
      frame.matrix.premultiply(section.matrix)
      batch.setMatrixAt(i,frame.matrix)
      batch.setColorAt(i,paint.setRGB(weight*.79,weight*.90,weight))
      const bounds=unit.clone().applyMatrix4(frame.matrix)
      const cheer=variant>=3
      if(cheer)bounds.max.y+=.24
      seats.push({section,bounds,slot:i,base:frame.matrix.elements[13],
                  delay:.026+.129*(.5+.5*Math.sin(42.1*x-11.39*z)),height:.13+.074*Math.cos(9.473*z-4.2*x)})
    })
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    batch.instanceColor.setUsage(T.DynamicDrawUsage)
    batch.computeBoundingSphere()
    gallery.push({batch,seats,slots:seats.slice(),variant})
    scene.add(batch)
  }

  const upper=gallery.filter(pool=>pool.variant>=3)
  const motion=typeof matchMedia==='undefined'||!matchMedia('(prefers-reduced-motion: reduce)').matches
  let active=-1,previousAge=-1,previousTeam=-1
  scene.userData.scoreRibbon=(g,time)=>{
    const f=g.finish
    const team=f?.points>0?g.players[f.from]?.team:-1
    const age=team===0||team===1?Math.max(0,time-f.start-f.duration):-1
    const row=age<0?0:1+team+(hoops&&f.points===3?2:0)
    if(row!==active){
      active=row
      board.map.offset.y=1-(row*128+122)/board.map.image.height
    }
    // Only lift the scoring section, then restore once on landing. A scrub
    // can jump directly to the other team at exactly the same elapsed time.
    const tick=age>0&&age<.64?age:-1
    const cheering=tick===-1?-1:team
    if(!motion||tick===previousAge&&cheering===previousTeam)return
    const restore=previousTeam
    previousAge=tick
    previousTeam=cheering
    for(const {batch,seats,variant} of upper){
      const favored=cheering===variant-3
      if(!favored&&variant-3!==restore)continue
      // Rigid vertical jumps are limited to the standing fans. Each landing
      // is based on game time, so seeking and replay speed never pile up drift.
      const values=batch.instanceMatrix.array
      for(const seat of seats){
        const t=favored?T.MathUtils.clamp((tick-seat.delay)/.48,0,1):0
        values[16*seat.slot+13]=seat.base+4*t*(1-t)*seat.height
      }
      batch.instanceMatrix.needsUpdate=true
    }
  }

  // A camera pan changes only the seats near the edge of the frame. Pack the
  // visible instances into the leading slots, swapping a matrix and a tint
  // only when a fan crosses the frustum. The mesh and GPU buffers persist.
  const frustum=new T.Frustum(), projection=new T.Matrix4(), previous=new T.Matrix4()
  let previousSide=0
  function swap(values,i,j,stride){
    for(let k=0;k<stride;k++){
      const a=i*stride+k,b=j*stride+k,t=values[a]
      values[a]=values[b];values[b]=t
    }
  }
  scene.userData.frameStands=(camera,dir)=>{
    camera.updateMatrixWorld()
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    if(previousSide===dir && previous.equals(projection))return
    previous.copy(projection)
    previousSide=dir
    frustum.setFromProjectionMatrix(projection)
    faceLights(camera,frustum)
    for(const {side,section} of scene.userData.stands)section.visible=side!==dir
    for(const {batch,seats,slots} of gallery){
      let dirty=false
      for(const seat of seats){
        const draw=seat.section.visible&&frustum.intersectsBox(seat.bounds)
        const i=seat.slot
        if(draw===(i<batch.count))continue
        const j=draw?batch.count++:--batch.count
        if(i===j)continue
        const other=slots[j]
        slots[j]=seat;seat.slot=j
        slots[i]=other;other.slot=i
        swap(batch.instanceMatrix.array,i,j,16)
        swap(batch.instanceColor.array,i,j,3)
        dirty=true
      }
      batch.visible=batch.count>0
      if(dirty){
        batch.instanceMatrix.needsUpdate=true
        batch.instanceColor.needsUpdate=true
      }
    }
  }
}
