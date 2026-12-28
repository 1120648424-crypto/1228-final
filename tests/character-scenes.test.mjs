import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {orangeCat} from '../dist/orange-cat.js'
import {createVenueGames} from '../dist/venue-games.js'
import {applyMiniGame,createMiniGame,gameSnapshot,ballDuration} from '../dist/minigame-rules.mjs'
import {hoop} from '../dist/basketball.mjs'
import {basketRim} from '../dist/venue-theme-decor.js'
import {ROOM_CAPACITIES,roomForCapacity} from '../dist/venue-layout.mjs'
import {geometry} from '../dist/blender-kit.js'
import kit from '../dist/blender/characters.mjs'

const originalDocument=globalThis.document,originalImage=globalThis.Image
before(()=>{
 const gradient={addColorStop(){}}
 const ctx=new Proxy({measureText:()=>({width:40}),createRadialGradient:()=>gradient,
   createLinearGradient:()=>gradient},{get:(o,k)=>o[k]||(()=>{})})
 globalThis.document={createElement:()=>({getContext:()=>ctx}),getElementById:()=>null}
 globalThis.Image=class{}
})
after(()=>{globalThis.document=originalDocument;globalThis.Image=originalImage})

const point=obj=>obj.getWorldPosition(new T.Vector3())
function visible(root,name){
 const list=[]
 root.traverseVisible(m=>{if(m.name===name)list.push(m)})
 return list
}

test('indexed character kit has complete normals, colours and in-bounds triangles',()=>{
 for(const name of Object.keys(kit)){
  const g=geometry(kit,name)
  const {position,normal,color}=g.attributes
  assert.ok(g.userData.blender&&position.count>0&&g.boundingSphere.radius>0,name)
  assert.equal(position.count,normal.count,name)
  assert.equal(position.count,color.count,name)
  assert.equal(g.index.count%3,0,name)
  assert.ok(g.index.array.every(i=>i<position.count),name)
  assert.ok(position.array.every(Number.isFinite)&&color.array.every(Number.isFinite),name)
 }
})

test('resting cat uses one shared mesh per posture and remains pickable through each gesture',()=>{
 const ray=new T.Raycaster(new T.Vector3(0,.71,3),new T.Vector3(0,0,-1))
 for(const standing of [true,false]){
  const {root,pose}=orangeCat(standing)
  const rest=root.children[0]
  assert.ok(rest.isMesh&&rest.geometry===orangeCat(standing).root.children[0].geometry)
  assert.ok(rest.geometry.index.count<8500*3)
  for(const type of ['cheer','high','talk','sad']){
   for(const t of [0,.36,.47,.71,1]){
    pose(type,t)
    root.updateMatrixWorld(true)
    assert.equal(root.children.length,1)
    assert.equal(root.children[0]===rest,t===0||t===1)
    assert.ok(ray.intersectObject(root,true).length>0,type)
    let count=0
    root.traverseVisible(obj=>{
     assert.ok(obj.matrixWorld.elements.every(Number.isFinite))
     if(obj.isMesh)count+=obj.geometry.index.count
    })
    assert.equal(count,rest.geometry.index.count)
   }
  }
 }
})

test('both court capacities keep the physical launch point and trained keeper movements',()=>{
 const world=new T.Scene(),venue=createVenueGames(world)
 for(const capacity of ROOM_CAPACITIES)for(const football of [true,false]){
  const kind=football?'football':'basketball'
  const room=roomForCapacity(capacity)
  const expected=football?new T.Vector3(0,.25,room.screenZ+3.66):
    basketRim(room).addScaledVector(new T.Vector3(Math.sin(hoop.yaw),0,Math.cos(hoop.yaw)),hoop.launch)
  if(!football)expected.y=hoop.ball+hoop.seam+.014
  venue.setVenue(kind,capacity)
  const game=createMiniGame()
  function frame(t){
   venue.sync(gameSnapshot(game,t),[],'p0')
   venue.animate(performance.now())
   world.updateMatrixWorld(true)
  }
  frame(1000)
  const [ball]=visible(world,football?'matchBall':'hoopsBall')
  assert.ok(point(ball).distanceTo(expected)<1e-5)
  const box=new T.Box3().setFromObject(ball,true)
  assert.ok(box.min.y>.004&&box.min.y<.017)
  if(football){
   const [goal]=visible(world,'practiceGoal')
   const [keeper]=visible(world,'practiceKeeper')
   const arms=visible(world,'practiceArm')
   assert.equal(arms.length,2)
   assert.ok(Math.abs(point(goal).z-room.screenZ-.86)<1e-6)
   game.balls.football={at:1000,keeper:.5,result:'saved',power:72,aim:74}
   frame(1680)
   assert.ok(point(keeper).x>.5&&point(keeper).y>.10)
   assert.ok(arms[1].rotation.z>.70)
   assert.ok(point(ball).z<expected.z-1)
  }else{
   const [board]=visible(world,'practiceBoard')
   assert.ok(Math.abs(point(board).z-basketRim(room).z)<1e-6)
   game.balls.basketball={at:1000,scored:true,power:61,aim:0}
   frame(1510)
   assert.ok(point(ball).y>hoop.height)
  }
  frame(1001+ballDuration)
  assert.ok(point(ball).distanceTo(expected)<1e-5)
 }
})

test('cage releases temporary skins on style and room changes and keeps each glove on its pivot',()=>{
 const world=new T.Scene(),venue=createVenueGames(world),game=createMiniGame()
 const member={id:'p0',name:'A',appearance:{style:'fan'}}
 assert.equal(applyMiniGame(game,member,'esports','join',{},1000),204)
 venue.setVenue('esports',6)
 function frame(){
  venue.sync(gameSnapshot(game,1000),[member],member.id)
  venue.animate(performance.now())
  return visible(world,'match-kit')
 }
 const [first,other]=frame()
 assert.ok(first.isSkinnedMesh&&other.isSkinnedMesh)
 const glove=first.parent.getObjectByName('boxing-glove')
 assert.ok(glove.geometry.userData.blender)
 assert.ok(frame()[0]===first)
 let released=0
 for(const item of [first.geometry,first.material])item.addEventListener('dispose',()=>released++)
 member.appearance={style:'faker-squirrel'}
 const skins=frame()
 assert.equal(released,2)
 assert.ok(skins.length===1&&skins[0]===other)
 assert.equal(visible(world,'boxing-glove').length,2)
 member.appearance={style:'fan',gender:'female'}
 const [fresh]=frame()
 assert.ok(fresh!==first&&fresh.parent.getObjectByName('boxing-glove')===glove)
 venue.setVenue('football',16)
 assert.ok(!fresh.parent&&!other.parent&&!world.getObjectByName('boxing-glove'))
})
