import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {roomForCapacity} from '../dist/venue-layout.mjs'
import {createStandFans} from '../dist/stand-fans.js'

function setup(capacity=16){
  const world=new T.Scene(),camera=new T.PerspectiveCamera(53,1.7,.1,100)
  const fans=createStandFans(world)
  const state={camera,viewer:camera.position,selfId:'local'}
  function enter(n){
    const room=state.room=roomForCapacity(n)
    state.seat=null
    camera.position.set(0,n===6?3.27:4.01,room.entrance.z)
    camera.lookAt(0,room.screenHeight/2+1,room.screenZ+.055)
  }
  enter(capacity)
  const update=(now=0)=>fans.update(now,state)
  return {world,fans,camera,state,enter,update}
}
const positions=mesh=>mesh.skeleton.bones.map(bone=>bone.matrixWorld.elements.slice())

test('local supporters use one lazy, unpickable batch across both room sizes',()=>{
  const {world,fans,enter,update}=setup(6)
  update()
  assert.equal(world.children.length,0)
  assert.equal(fans.count(),0)
  fans.setEnabled(true)
  update()
  const [mesh]=world.children
  assert.ok(mesh.isSkinnedMesh)
  assert.ok(!Array.isArray(mesh.material))
  assert.equal(mesh.geometry.groups.length,0)
  assert.equal(fans.count(),6)
  const hits=[]
  mesh.raycast(null,hits)
  assert.deepEqual(hits,[])
  const triangles=mesh.geometry.drawRange.count/3
  enter(16)
  update()
  assert.equal(fans.count(),16)
  assert.ok(mesh.geometry.drawRange.count/3>triangles)
  assert.ok(mesh.geometry.drawRange.count/3<36000)
  assert.deepEqual(world.children,[mesh])
  assert.equal(mesh.skeleton.dirty,true)
  mesh.skeleton.computeBoneTexture()
  mesh.skeleton.update()
  const gpu=mesh.skeleton.boneTexture
  const versions=[gpu.version,mesh.geometry.index.version]
  for(let n=1;n<=70;n++){
    update(n)
    mesh.skeleton.update()
  }
  assert.deepEqual([gpu.version,mesh.geometry.index.version],versions)
  fans.setEnabled(false)
  assert.equal(mesh.visible,false)
  fans.setEnabled(true)
  update()
  assert.equal(fans.count(),16)
  let freed=0
  for(const item of [gpu,mesh.geometry,mesh.material])item.addEventListener('dispose',()=>freed++)
  fans.dispose()
  fans.dispose()
  fans.setEnabled(true)
  update()
  assert.equal(world.children.length,0)
  assert.equal(freed,3)
})

test('reservations, destinations and the real approach path all take priority',()=>{
  for(const cap of [6,16]){
    const {fans,state,world,update}=setup(cap)
    const [a,b,c,d,e]=state.room.seats
    state.roster=Object.freeze([
      Object.freeze({id:'local',seatId:a.label}),
      Object.freeze({id:'peer',seated:true,seatId:b.label}),
      Object.freeze({id:'moving',position:b})
    ])
    state.destination=c
    const guest={visible:true,position:{x:d.approachX,z:d.approachZ}}
    state.model=id=>id==='moving'?guest:null
    state.viewer={x:e.approachX,z:e.approachZ}
    fans.setEnabled(true)
    update()
    assert.equal(fans.count(),cap-5)
    guest.position.z=d.z+1.055
    update()
    assert.equal(fans.count(),cap-5,'hysteresis inside the approach zone')
    guest.position={x:d.x+1.13,z:d.z}
    update()
    assert.equal(fans.count(),cap-4)
    state.roster=state.room.seats.map(s=>({seatId:s.label,seated:true}))
    update()
    assert.equal(fans.count(),0)
    assert.equal(world.children[0].visible,false)
    fans.react('cheer',0)
    assert.equal(fans.needsFrame(100),false)
    state.roster=[]
    state.viewer=state.camera.position
    state.destination=null
    update()
    assert.equal(fans.count(),cap)
    state.camera.rotation.set(0,Math.PI,0)
    update()
    assert.equal(fans.count(),0)
    fans.dispose()
  }
})

test('a cheer spreads across rows, returns to rest and respects reduced motion',()=>{
  const {fans,world,update,state}=setup()
  fans.setEnabled(true)
  update()
  const [mesh]=world.children,still=positions(mesh)
  assert.equal(fans.needsFrame(0),false)
  fans.react('walk',0)
  assert.equal(fans.needsFrame(1),false)
  fans.react('cheer',100,true)
  assert.equal(fans.needsFrame(110),false)
  fans.react('cheer',200)
  assert.ok(fans.needsFrame(320))
  update(320)
  const early=positions(mesh)
  assert.notDeepEqual(early[1],still[1])
  assert.deepEqual(early.at(-1),still.at(-1))
  update(1070)
  assert.notDeepEqual(positions(mesh).at(-1),still.at(-1))
  update(2800)
  assert.deepEqual(positions(mesh),still)
  assert.equal(fans.needsFrame(2800),false)
  for(const [i,kind] of ['raise','clap','oooh','nooo'].entries()){
    const start=3000*(1+i)
    fans.react(kind,start)
    update(start+720)
    assert.notDeepEqual(positions(mesh),still)
    state.reducedMotion=true
    update(start+740)
    assert.deepEqual(positions(mesh),still)
    assert.equal(fans.needsFrame(start+780),false)
    state.reducedMotion=false
  }
  fans.react('cheer',15000)
  update(16000)
  fans.reset()
  assert.equal(fans.count(),0)
  assert.equal(fans.needsFrame(16001),false)
  update(16002)
  assert.deepEqual(positions(mesh),still)
  fans.dispose()
})

// Project the actual drawn skin vertices to the physical 16:9 plane. A
// player can be to either side, so testing the centre ray is insufficient.
function checkScreen(mesh,room,camera,where){
  const {index,drawRange}=mesh.geometry
  const origin=camera.position
  const p=new T.Vector3(),depth=origin.z-room.screenZ-.055
  const unique=new Set(index.array.subarray(0,drawRange.count))
  for(const vertex of unique){
    mesh.getVertexPosition(vertex,p)
    assert.ok(Number.isFinite(p.lengthSq()),'all joint transforms are finite')
    if(p.z>=origin.z)continue
    const t=(origin.z-p.z)/depth
    if(Math.abs(p.x-origin.x*(1-t))>room.screenWidth*t*.5)continue
    const base=room.screenHeight/2+1-room.screenWidth*9/32
    assert.ok(p.y<origin.y*(1-t)+base*t,where+' has a supporter over the video')
  }
}

test('the real 16:9 video stays clear from every seat in first and third person',()=>{
  for(const cap of [6,16]){
    const {world,fans,state,camera,update}=setup(cap)
    const room=state.room
    fans.setEnabled(true)
    update()
    const [mesh]=world.children
    for(const [i,seat] of room.seats.entries()){
      const now=i*3000
      state.seat=seat
      state.viewer=seat
      for(const [offset,lift,back] of [[0,1.42,-.08],[.86,1.98,1.74],[.54,2.49,1.58]]){
        fans.reset()
        camera.position.set(seat.x-Math.sign(seat.x)*offset,seat.height+lift,seat.z+back)
        camera.lookAt(0,room.screenHeight/2+1,room.screenZ+.055)
        update(now)
        if(offset)assert.ok(fans.count()>0,'the over-shoulder view keeps its clear side rows')
        checkScreen(mesh,room,camera,seat.label)
        fans.react('cheer',now)
        for(const ms of [290,840,1210,1640]){
          update(now+ms)
          checkScreen(mesh,room,camera,seat.label)
        }
      }
    }
    fans.dispose()
  }
})

