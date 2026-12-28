import {test,before,after} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {supporter} from '../dist/supporter.js'
import {createVenueGames} from '../dist/venue-games.js'
import {createMiniGame,applyMiniGame,advanceFight,combatants,gameSnapshot} from '../dist/minigame-rules.mjs'
import {cageRig,animateCage} from '../dist/cage-fighter.js'

const oldDoc=globalThis.document,oldImg=globalThis.Image
before(()=>{
  const gradient={addColorStop(){}}
  const context=new Proxy({measureText:()=>({width:40}),createRadialGradient:()=>gradient,
    createLinearGradient:()=>gradient},{get:(o,k)=>o[k]||(()=>{})})
  globalThis.document={createElement:()=>({getContext:()=>context}),getElementById:()=>null}
  globalThis.Image=class{}
})
after(()=>{globalThis.document=oldDoc;globalThis.Image=oldImg})
const point=object=>object.getWorldPosition(new T.Vector3())
const gloves=actor=>actor.rig.arms.map(a=>point(a.glove))
const head=actor=>point(actor.rig.head)

function setup(n=2,styles=[]){
  const game=createMiniGame(),players=[],actors=new Map(),root=new T.Group()
  root.position.z=-8
  const act=(i,move,time,target=1-i)=>{
    assert.equal(applyMiniGame(game,players[i],'esports',move,{target:'p'+target},time),204)
  }
  for(let i=0;i<n;i++){
    players.push({id:'p'+i,name:'player'+i})
    act(i,'join',1000)
  }
  for(const [i,p] of combatants(game).entries()){
    const model=supporter(p.slot)
    model.userData.setAppearance({style:styles[i]||'fan'})
    root.add(model)
    actors.set(p.id,{model,rig:cageRig(model,p.slot)})
  }
  const frame=time=>{
    advanceFight(game,time)
    animateCage(gameSnapshot(game,time),time,actors)
  }
  return {game,root,frame,act,actor:i=>actors.get(players[i]?.id||'practice')}
}

for(const move of ['punch','heavy'])test(move+' winds up, lands on time, recoils and restores the guard',()=>{
  const {game,actor,act,frame}=setup()
  const attacker=actor(0),defender=actor(1)
  const hand=move==='heavy'?1:0
  act(0,move,1010)
  const contact=game.fighters[0].contactAt
  frame(1010)
  const stance=attacker.rig.body.rotation.y
  frame(1010+(contact-1010)*.3)
  const cocked=attacker.rig.torso.rotation.y
  assert.ok(gloves(attacker)[hand].distanceTo(head(defender))>.54)
  frame(contact-8)
  assert.equal(defender.burst,undefined)
  assert.equal(attacker.burst,undefined)
  const before=head(defender)
  frame(contact)
  assert.ok(attacker.burst.visible)
  assert.ok(Math.abs(stance-attacker.rig.body.rotation.y)>.15)
  assert.ok(Math.abs(cocked-attacker.rig.torso.rotation.y)>.4)
  const fist=gloves(attacker)[hand]
  const distance=fist.distanceTo(head(defender))
  assert.ok(distance>.25&&distance<.31)
  assert.ok(gloves(defender).every(other=>fist.distanceTo(other)>.195))
  assert.ok(gloves(attacker)[1-hand].distanceTo(head(attacker))<.4)
  frame(contact+93)
  assert.ok(head(defender).x>before.x+.065)
  frame(contact+480)
  assert.ok(!attacker.burst.visible)
  assert.ok(gloves(attacker).every(glove=>glove.distanceTo(head(attacker))<.4))
  assert.equal(attacker.rig.body.rotation.y,stance)
})

test('a slip leaves the original punch line clear and a counter can land immediately',()=>{
  const {game,actor,act,frame}=setup()
  act(0,'heavy',1010)
  const contact=game.fighters[0].contactAt
  act(1,'dodge',contact-122)
  frame(contact)
  assert.ok(game.impact.dodged)
  assert.ok(gloves(actor(0))[1].distanceTo(head(actor(1)))>.33)
  assert.equal(actor(0).burst,undefined)
  act(1,'punch',contact+30)
  frame(game.fighters[1].contactAt)
  assert.ok(game.impact.counter)
  assert.ok(gloves(actor(1))[0].distanceTo(head(actor(0)))<.32)
  assert.equal(actor(1).burst.material.color.getHex(),0x76ffed)
})

test('four simultaneous punches use distinct targets and keep bodies apart',()=>{
  for(const targets of [[1,0,3,2],[1,2,3,0]]){
    const {game,actor,act,frame}=setup(4)
    targets.forEach((target,i)=>act(i,'heavy',1010,target))
    for(let time=1010;time<1545;time+=16)frame(time)
    frame(1545)
    assert.equal(game.impacts.length,4)
    targets.forEach((target,i)=>{
      const d=gloves(actor(i))[1].distanceTo(head(actor(target)))
      assert.ok(d>.24&&d<.32)
      assert.ok(actor(i).burst.visible)
      for(let j=0;j<i;j++)assert.ok(actor(i).model.position.distanceTo(actor(j).model.position)>.685)
    })
  }
})

test('KO folds the knees, falls within the cage and returns to guard after rejoin',()=>{
  const {game,actor,act,frame}=setup()
  const victim=actor(1)
  game.fighters[1].hp=12
  act(0,'heavy',1010)
  const contact=game.fighters[0].contactAt
  for(let t=0;t<800;t+=10){
    frame(contact+t)
    assert.ok(head(victim).y>.316)
    assert.ok(gloves(victim).every(g=>g.y>.195))
    assert.ok(victim.rig.legs.every(l=>point(l.ankle).y>.19))
  }
  assert.ok(head(victim).y<.42&&head(victim).x<1.75)
  act(1,'join',contact+4100)
  frame(contact+4100)
  assert.ok(head(victim).y<.42)
  frame(contact+4700)
  assert.ok(head(victim).y>1.27)
  assert.ok(gloves(victim).every(g=>g.distanceTo(head(victim))<.4))
})

test('skinned mascot rigs keep their original arm length and can hit a human',()=>{
  for(const style of ['faker-squirrel','theshy-goat','milk-dragon']){
    const {game,actor,act,frame}=setup(2,[style])
    act(0,'heavy',1010)
    frame(game.fighters[0].contactAt)
    const arm=actor(0).rig.arms[1],fist=point(arm.glove)
    assert.ok(arm.shoulder.isBone)
    assert.ok(fist.distanceTo(point(arm.shoulder))<=actor(0).model.scale.x*(-arm.elbow.position.y-arm.grip)+.001)
    assert.ok(Math.min(fist.distanceTo(head(actor(1))),fist.distanceTo(point(actor(1).rig.torso)))<.33)
  }
})

test('the practice bot uses its own windup and room switches free dynamic overlays',()=>{
  const {game,actor,frame}=setup(1)
  frame(3000)
  const contact=game.bot.contactAt
  frame(contact-300)
  assert.ok(gloves(actor(1))[1].distanceTo(head(actor(0)))>.55)
  frame(contact)
  assert.ok(gloves(actor(1))[1].distanceTo(head(actor(0)))<.31)
  const scene=new T.Scene(),venue=createVenueGames(scene)
  let first
  for(const other of ['football','basketball','football']){
    venue.setVenue('esports',6)
    venue.sync(gameSnapshot(game,contact),[],'p0')
    venue.animate(performance.now())
    const flash=scene.getObjectByName('cage-impact')
    assert.ok(flash?.visible)
    const rig=scene.getObjectByName('boxing-glove')
    first??=rig
    assert.equal(first,rig)
    let released=0
    flash.material.addEventListener('dispose',()=>released++)
    scene.traverseVisible(o=>{
      if(o.isSprite&&o.material.map?.image?.width===256){
        o.material.addEventListener('dispose',()=>released++)
        o.material.map.addEventListener('dispose',()=>released++)
      }
    })
    venue.setVenue(other,6)
    venue.sync(gameSnapshot(createMiniGame(),contact),[],'p0')
    venue.animate(performance.now())
    assert.equal(released,5)
    assert.equal(scene.getObjectByName('boxing-glove'),undefined)
    assert.equal(scene.getObjectByName('cage-impact'),undefined)
  }
})

test('duel HUD keeps participant nameplates, group fights keep compact labels',()=>{
  const scene=new T.Scene(),venue=createVenueGames(scene)
  venue.setVenue('esports',6)
  const labels=(game,id,focused)=>{
    venue.setInput(focused?{aim:0,power:0}:null)
    venue.sync(gameSnapshot(game,1000),[],id)
    venue.animate(performance.now())
    const out=[]
    scene.traverseVisible(o=>{if(o.isSprite&&o.material.map?.image?.width===256)out.push(o)})
    return out
  }
  const duel=setup(1).game
  assert.equal(labels(duel,'p0',true).length,2)
  assert.equal(labels(duel,'p0',false).length,2)
  assert.equal(labels(duel,'spectator',true).length,2)
  for(const n of [3,4]){
    const tags=labels(setup(n).game,'p0',true)
    assert.equal(tags.length,n)
    assert.ok(tags.every(o=>o.scale.x<1&&o.position.y>1.8))
    for(const a of tags)for(const b of tags){
      if(a===b)continue
      assert.ok(Math.abs(a.position.x-b.position.x)>.83||Math.abs(a.position.y-b.position.y)>.21)
    }
    const camera=new T.PerspectiveCamera(53,16/9,.1,100)
    camera.position.copy(venue.view().camera)
    for(let i=0;i<65;i++){
      venue.animate(performance.now(),1/60,camera)
      camera.updateMatrixWorld()
      const rects=tags.map(tag=>{
        const q=point(tag),depth=-q.clone().applyMatrix4(camera.matrixWorldInverse).z
        q.project(camera)
        const half=tag.scale.x*camera.projectionMatrix.elements[0]*320/depth
        return {x:(q.x+1)*640,y:(1-q.y)*360,half}
      }).sort((a,b)=>a.x-b.x)
      for(const [index,r] of rects.entries()){
        assert.ok(r.y-r.half*.25>142&&r.y+r.half*.25<190)
        if(index)assert.ok(rects[index-1].x+rects[index-1].half<r.x-r.half-5)
      }
    }
  }
})

test('recovering from contact does not pull the striker after a recoiling rival',()=>{
  const {frame,act,game,actor}=setup()
  act(0,'heavy',1010)
  const at=game.fighters[0].contactAt
  frame(at)
  let last=actor(0).model.position.x
  for(let ms=4;ms<=376;ms+=4){
    frame(at+ms)
    const x=actor(0).model.position.x
    assert.ok(x<=last+.0001&&last-x<.01)
    last=x
  }
})
