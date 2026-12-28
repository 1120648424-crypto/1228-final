import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {supporter, setSupporterAction} from '../dist/supporter.js'
import {cageRig} from '../dist/cage-fighter.js'
import {batchSpectators} from '../dist/render-batching.js'

function stadium(t) {
  const {document, Image} = globalThis
  const gradient = {addColorStop(){}}
  const ctx = new Proxy({measureText:()=>({width:40}), createRadialGradient:()=>gradient,
    createLinearGradient:()=>gradient}, {get:(o,k)=>o[k]||(()=>{})})
  globalThis.document = {createElement:()=>({getContext:()=>ctx}), getElementById:()=>null}
  globalThis.Image = class {}
  t.after(()=>{globalThis.document=document; globalThis.Image=Image})
  const world = new T.Scene(), cam = new T.PerspectiveCamera(53,1.6,.1,40)
  const looks = [
    {gender:'male',tone:'peach',outfit:'jersey',jerseyColor:'#da4522'},
    {gender:'female',tone:'cocoa',outfit:'warmup',jerseyColor:'#1281b5'},
    {gender:'male',tone:'wheat',outfit:'hoodie',jerseyColor:'#d69f31'},
  ]
  const models = looks.map((look,i)=>{
    const model = supporter(i)
    model.userData.setAppearance({...look,team:'自由配色',kitNumber:String(i+1)})
    model.position.x = (i-1)*.87
    model.userData.onFloor = true
    model.userData.animate(0)
    world.add(model)
    return model
  })
  const players = new Map(models.map((model,i)=>[i,{model}]))
  const clear = batchSpectators(world,players)
  t.after(clear)
  function render(distance,inspect,eyeHeight=1) {
    cam.position.set(0,eyeHeight,distance)
    cam.updateMatrixWorld(true)
    world.updateMatrixWorld(true)
    const parts = []
    for(const {model} of players.values()) model.traverseVisible(o=>{if(o.isMesh)parts.push(o)})
    world.onBeforeRender(null,world,cam)
    const batches = world.children.filter(m=>m.isInstancedMesh&&m.visible)
    try { inspect(batches,parts) }
    finally { world.onAfterRender() }
    for(const part of parts) assert.equal(part.layers.mask,1)
    for(const batch of batches) assert.equal(batch.visible,false)
  }
  return {render,models,players}
}

// An identical geometry can serve several viewers. Its instance tint and
// matrix must still follow the matching mesh after a gesture or kit change.
function checkInstances(batch,parts) {
  const sources = parts.filter(p=>p.geometry===batch.geometry&&p.material.roughness===batch.material.roughness)
  assert.equal(sources.length,batch.count)
  const color = new T.Color(), matrix = new T.Matrix4()
  for(const [i,source] of sources.entries()) {
    assert.equal(source.layers.mask,0)
    batch.getMatrixAt(i,matrix)
    batch.getColorAt(i,color)
    assert.deepEqual(matrix.elements,source.matrixWorld.elements.map(Math.fround))
    assert.deepEqual(color.toArray(),source.material.color.toArray().map(Math.fround))
  }
}

test('crowd batches preserve iris palettes, trainer colours, skin, decals and glove accents', t=>{
  const {render,models} = stadium(t)
  function inspect(expectedEyes) {
    return (batches,parts)=>{
      const eyes = batches.filter(m=>m.geometry.name==='supporterEye')
      const trim = batches.find(m=>m.geometry.name==='trainerTrim')
      assert.deepEqual(eyes.map(m=>m.count).sort(),expectedEyes)
      assert.equal(trim.count,6)
      for(const m of [...eyes,trim]) {
        assert.equal(m.material.vertexColors,true)
        checkInstances(m,parts)
      }
      const palms = batches.find(m=>m.geometry.name==='fanPalm')
      assert.equal(palms.count,6)
      checkInstances(palms,parts)
      const gradients = parts.filter(p=>p.material.vertexColors&&!p.geometry.userData.blender)
      assert.ok(gradients.length>=3)
      for(const p of parts) if(p.material.map||gradients.includes(p)||p.name==='boxing-glove')
        assert.equal(p.layers.mask,1)
      assert.ok(!batches.some(m=>m.geometry.name==='fightGlove'))
    }
  }
  render(2.8,inspect([2,4]))
  const rig1=cageRig(models[0],0), rig2=cageRig(models[1],1)
  assert.notDeepEqual(rig1.arms[0].glove.geometry.attributes.color.array,
                      rig2.arms[0].glove.geometry.attributes.color.array)
  models[1].userData.setAppearance({gender:'male',tone:'ivory',outfit:'jersey',jerseyColor:'#269b5c'})
  setSupporterAction(models[2],'cheer')
  models[2].userData.animate(models[2].userData.actionStart+500)
  render(2.8,inspect([6]))
})

test('distance changes restore original details, while hidden and empty rosters leave no batches', t=>{
  const {render,models,players} = stadium(t)
  const hasLimb=(b,n)=>b.some(m=>m.geometry.type==='LatheGeometry'&&
    m.geometry.parameters.phiStart===-Math.PI&&m.geometry.parameters.segments===n)
  const hasRound=(b,n)=>b.some(m=>m.geometry.type==='SphereGeometry'&&m.geometry.parameters.widthSegments===n)
  const close=b=>{assert.ok(hasLimb(b,16));assert.ok(hasRound(b,12));assert.ok(!hasRound(b,8))}
  const far=b=>{assert.ok(hasLimb(b,12));assert.ok(hasRound(b,8));assert.ok(!hasLimb(b,16))}
  render(2.7,close)
  render(7,far)
  render(3.45,far)
  render(2.7,close)
  models[1].visible=false
  render(2.7,b=>assert.equal(b.find(m=>m.geometry.name==='trainerTrim').count,4))
  players.delete(1)
  render(2.7,b=>assert.equal(b.length,0))
  players.clear()
  render(2.7,b=>assert.equal(b.length,0))
})

test('cropped close-ups submit only the visible Blender details', t=>{
  const {render}=stadium(t)
  const names=b=>b.filter(m=>m.material.vertexColors).map(m=>m.geometry.name)
  render(.8,b=>assert.deepEqual(names(b),['supporterEye']),1.43)
  render(.8,b=>assert.deepEqual(names(b),['trainerTrim']),.15)
  render(2.8,b=>assert.deepEqual(names(b).sort(),['supporterEye','supporterEye','trainerTrim']))
})
