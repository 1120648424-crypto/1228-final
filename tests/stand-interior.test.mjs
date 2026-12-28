import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import kit from '../dist/blender/stand-interior.mjs'
import {geometry,lampMask} from '../dist/blender-kit.js'
import {chair,ROOM_CAPACITIES,roomForCapacity} from '../dist/venue-layout.mjs'

test('all five auditorium models have finite geometry and a separate light mask',()=>{
  assert.deepEqual(new Set(Object.keys(kit)),new Set([
    'standSeat','standSeatLOD','standCanopy','standArray','standCoffer'
  ]))
  const normal=new T.Vector3()
  for(const [key,[count,step,slots,data]] of Object.entries(kit)){
    const bytes=Buffer.from(data,'base64')
    assert(step>0&&Number.isFinite(step),key)
    const g=geometry(kit,key),lit=lampMask(kit,key)
    assert.equal(count,g.attributes.position.count,key)
    assert(g.attributes.position.array.every(Number.isFinite),key)
    assert(g.attributes.color.array.every(Number.isFinite),key)
    assert.equal(g.index.count%3,0,key)
    assert(g.index.array.every(i=>i<count),key)
    assert.equal(lit.length,count,key)
    assert(lit.includes(1)&&lit.includes(0),key)
    for(let i=0;i<count;i++){
      assert(bytes[i*10+9]<slots.length,key)
      normal.fromBufferAttribute(g.attributes.normal,i)
      assert(Math.abs(normal.length()-1)<.012,key)
    }
  }
})

test('club seats keep the same walkable envelope and cushion height across detail levels',()=>{
  const near=geometry(kit,'standSeat'),far=geometry(kit,'standSeatLOD')
  assert(far.index.count<near.index.count*.32)
  assert(far.boundingBox.equals(near.boundingBox))
  const {min,max}=near.boundingBox
  assert(min.x>=-chair.halfWidth&&max.x<=chair.halfWidth)
  assert(min.z>=-chair.front&&max.z<=chair.back)
  assert.equal(min.y,0)
  assert(max.y<1.32)
  for(const g of [near,far]){
    const p=g.attributes.position
    assert(Array.from({length:p.count},(_,i)=>p.getY(i)).some(y=>Math.abs(y-chair.top)<.0001))
  }
})

test('front truss, pennants and seating clear the actual video rectangle without a depth override',async t=>{
  const old=globalThis.document
  const gradient={addColorStop(){}},context=new Proxy(
    {createRadialGradient:()=>gradient,createLinearGradient:()=>gradient},
    {get:(o,k)=>o[k]??(()=>{})})
  globalThis.document={createElement:()=>({getContext:()=>context})}
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document})
  const {buildInterior}=await import('../dist/venue-interior.js')
  const {VENUE_FINISHES}=await import('../dist/venue-theme-decor.js')
  for(const cap of ROOM_CAPACITIES){
    const group=new T.Group(),room=roomForCapacity(cap)
    const paint=buildInterior(group,room)
    const ids=group.getObjectByName('Seat IDs'),signs=group.getObjectByName('Grandstand · wayfinding')
    const page=signs.material.map
    assert.equal(page,ids.material.map)
    assert.equal(page.image.width,1024)
    assert.equal(page.image.height,1024)
    assert.equal(ids.geometry.index.count,cap*6)
    const shell=group.getObjectByName('Hall shell, rigs and aisle lighting')
    const count=group.children.length
    assert(count<=10)
    for(const theme of ['esports','football','basketball','esports']){
      const before=page.version
      paint(VENUE_FINISHES[theme])
      assert.equal(signs.material.map,page)
      assert.equal(page.version,before+1)
      paint(VENUE_FINISHES[theme])
      assert.equal(page.version,before+1)
      assert.equal(group.children.length,count)
      assert(shell.geometry.attributes.color.array.every(Number.isFinite))
    }
    const front=room.screenZ+.055,center=1+room.screenHeight/2
    const camera=new T.PerspectiveCamera(100,16/9,.1,100)
    const large=cap===16,last=room.seats.at(-1)
    const eyes=[
      ['lobby',0,large?5.58:4.26,room.entrance.z+(large?.84:.48)],
      ['entry',0,last.height+1.8+(large?1.13:.83),room.entrance.z],
      ...room.seats.map(s=>[s.label,s.x,s.height+1.42,s.z-.08])
    ]
    for(const [tag,x,y,z] of eyes){
      camera.position.set(x,y,z);camera.lookAt(0,center,front)
      paint.update(camera);group.updateMatrixWorld(true)
      const solid=group.children.filter(m=>m.isMesh&&m.visible&&!m.material.transparent)
      for(const m of solid)if(m.isInstancedMesh)m.computeBoundingSphere()
      for(const u of [-.5,0,.5])for(const v of [-.5,0,.5]){
        const d=new T.Vector3(room.screenWidth*u,center+room.screenWidth*9/16*v,front).sub(camera.position)
        const far=d.length()-.001
        const ray=new T.Raycaster(camera.position,d.normalize(),.1,far)
        const hit=ray.intersectObjects(solid,false)[0]
        assert(!hit,cap+' / '+tag+' / '+u+','+v+' / '+hit?.object.name)
      }
    }
  }
})
