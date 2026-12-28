import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {overheadNames} from '../dist/nameplates.js'

function fixture(t,w=1200,h=800){
  const original=globalThis.document
  const ctx={beginPath(){},roundRect(){},fill(){},arc(){},fillText(){},measureText(){return {width:102}}}
  globalThis.document={createElement(tag){assert.equal(tag,'canvas');return {getContext:()=>ctx}}}
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document})
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(64,w/h,.1,100)
  const names=overheadNames(scene)
  const screen=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial())
  screen.position.set(0,0,-10)
  screen.scale.set(10,5.625,1)
  const size=Math.max(19,Math.min(25,h*.031))
  function viewer(x,y,depth=4){
    const model=new T.Group()
    const scale=2*depth/(h*camera.projectionMatrix.elements[5])
    model.position.set(x*scale,(y-size/2-3)*scale-.3,-depth)
    model.userData.headPoint=out=>out.copy(model.position)
    model.userData.onFloor=true
    return model
  }
  const visible=()=>scene.children.filter(sprite=>sprite.visible)
  function draw(models,own=null){
    for(const m of models)names.add(m,'Viewer',m===own)
    names.draw(camera,h,null,screen)
    return visible()
  }
  return {names,screen,scene,camera,visible,draw,viewer,h,size}
}

test('seated names stay off the video and a walking name never crosses its edges',t=>{
  const {draw,screen,scene,viewer}=fixture(t)
  const a=viewer(0,-270)
  assert.equal(draw([a]).length,1)
  const [tag]=scene.children
  a.userData.onFloor=false
  assert.equal(draw([a]).length,0)
  a.userData.onFloor=true
  assert.equal(draw([a])[0],tag)
  const middle=viewer(0,0),edge=viewer(338,0),cutoff=viewer(580,-280)
  assert.equal(draw([middle,edge,cutoff]).length,0)
  screen.position.x=7
  assert.equal(draw([middle,edge,cutoff]).length,1)
  screen.position.z=8
  assert.equal(draw([middle,edge,cutoff]).length,2)
  screen.position.z=-.04
  screen.rotation.y=1.4
  assert.doesNotThrow(()=>draw([middle,edge,cutoff]))
  draw([])
  assert.equal(scene.children.length,0)
})

test('overlapping names prioritise the local player then the nearest walker without stacking',t=>{
  const {viewer,draw}=fixture(t)
  const near=viewer(0,270,3),far=viewer(0,270,7)
  const [closest]=draw([far,near])
  assert.equal(closest.position.z,-3)
  const tags=draw([near,far],far)
  assert.equal(tags.length,1)
  assert.equal(tags[0].position.z,-7)
})

test('density limits scale with the actual viewport',t=>{
  for(const [width,max] of [[390,2],[820,3],[1440,5]]){
    const {viewer,draw}=fixture(t,width)
    const rows=[-330,-265,265,330].flatMap(y=>[-90,90].map(x=>viewer(x,y)))
    assert.equal(draw(rows).length,max)
  }
})

test('plaza and sports labels retain their separate protection rules',t=>{
  const {h,names,camera,visible,viewer}=fixture(t)
  const model=viewer(0,0)
  model.userData.onFloor=false
  names.add(model,'Athlete',false)
  names.draw(camera,h)
  assert.equal(visible().length,1)
  const ball={at:new T.Vector3(0,0,-4),radius:.4}
  names.add(model,'Athlete',false)
  names.draw(camera,h,[ball])
  assert.equal(visible().length,0)
  ball.at.x=2
  names.add(model,'Athlete',false)
  names.draw(camera,h,[ball])
  assert.equal(visible().length,1)
  names.clear()
  assert.equal(visible().length,0)
})

