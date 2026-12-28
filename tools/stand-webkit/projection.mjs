// Validate the homography independently of WebKit's screenshot pipeline.
// CSS coordinates are in logical pixels and the scene is measured in metres.
import * as T from '../../dist/vendor/three.js'
import {webkitScreen} from '../../dist/stand-webkit.js'
import {roomForCapacity} from '../../dist/venue-layout.mjs'
import assert from 'node:assert/strict'

const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator')
function agent(userAgent){
  Object.defineProperty(globalThis,'navigator',{value:{userAgent},configurable:true})
}
const host={style:{}},media={style:{width:'960px',height:'540px'}}
const screen=new T.Mesh(new T.PlaneGeometry())
agent('AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')
assert.equal(webkitScreen(media,host,screen),null)
agent('AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15')
const draw=webkitScreen(media,host,screen)
if(nav)Object.defineProperty(globalThis,'navigator',nav)
else delete globalThis.navigator
assert.equal(typeof draw,'function')

let poses=0,points=0,maxError=0,relocated=0,coverage=0
for(const [width,height] of [[1280,800],[390,844],[280,1024]]){
  const camera=new T.PerspectiveCamera(65,width/height,.1,100)
  for(const capacity of [6,16]){
    const room=roomForCapacity(capacity)
    screen.scale.set(room.screenWidth,room.screenWidth*9/16,1)
    screen.position.set(0,room.screenHeight/2+1,room.screenZ+.055)
    screen.updateMatrixWorld()
    function check(){
      camera.updateMatrixWorld()
      draw(camera,width,height)
      const css=media.style.transform
      assert(css.startsWith('matrix3d('))
      const m=css.slice(9,-1).split(',').map(Number)
      assert(m.length===16&&m.every(Number.isFinite)&&m[15]===1)
      const [ox,oy]=media.style.transformOrigin.split(' ').map(parseFloat)
      const [dx,dy]=host.style.transform.slice(10,-1).split(',').map(parseFloat)
      const fullyVisible=[-1,1].every(x=>[-1,1].every(y=>
        new T.Vector3(x/2,y/2,0).applyMatrix4(screen.matrixWorld)
          .applyMatrix4(camera.matrixWorldInverse).z<=-camera.near))
      if(ox||oy)relocated++
      for(let i=0;i<=8;i++)for(let j=0;j<=6;j++){
        const u=i/8,v=j/6
        const p=new T.Vector3(u-.5,.5-v,0).applyMatrix4(screen.matrixWorld)
        if(p.clone().applyMatrix4(camera.matrixWorldInverse).z>=-camera.near)continue
        p.project(camera)
        const x=u*960-ox,y=v*540-oy,w=m[3]*x+m[7]*y+1
        const actualX=dx+ox+(m[0]*x+m[4]*y+m[12])/w
        const actualY=dy+oy+(m[1]*x+m[5]*y+m[13])/w
        const error=Math.hypot((p.x+1)*width/2-actualX,(1-p.y)*height/2-actualY)
        assert(error<1e-6,'Projection drift '+error)
        if(fullyVisible){
          // A software paint can drop the perspective divide. In that case,
          // each projected pixel must still sample inside the media surface.
          const a=actualX-dx-ox-m[12],b=actualY-dy-oy-m[13]
          // CSS applies transform-origin before flattening the local matrix.
          const xx=m[0]+ox*m[3],yx=m[1]+oy*m[3]
          const xy=m[4]+ox*m[7],yy=m[5]+oy*m[7]
          const det=xx*yy-yx*xy
          const px=ox+(a*yy-b*xy)/det,py=oy+(b*xx-a*yx)/det
          assert(px>=-1e-6&&px<960.000001&&py>=-1e-6&&py<540.000001)
          coverage++
        }
        maxError=Math.max(error,maxError)
        points++
      }
      poses++
    }
    for(const seat of room.seats)for(const shoulder of [false,true]){
      camera.position.set(seat.x-(shoulder?Math.sign(seat.x)*.65:0),
        seat.height+(shoulder?2.05:1.42),seat.z+(shoulder?1.61:-.08))
      camera.lookAt(screen.position)
      if(shoulder)camera.rotateX(-.21)
      check()
    }
    // A viewer passing across the front row may look past a side edge.
    camera.position.set(0,1.8,screen.position.z+1.35)
    for(const yaw of [-1.3,0,1.3]){
      camera.rotation.set(.15,yaw,0,'YXZ')
      check()
    }
    camera.rotation.set(0,Math.PI,0)
    camera.updateMatrixWorld()
    draw(camera,width,height)
    assert.equal(media.style.transform,'translate(-200%,-200%)')
  }
}
assert(relocated>0&&coverage>0)
console.log(JSON.stringify({poses,points,relocated,coverage,maxErrorPixels:maxError}))
