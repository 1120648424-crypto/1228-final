import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {supporter} from '../dist/supporter.js'
import {animateFootball} from '../dist/football-athlete.js'
import {createCourt} from '../dist/court-world.mjs'
import {resetFootballPlayer,footballBall,footballFlight} from '../dist/football-motion.mjs'

function setup(slot){
  const g=createCourt('football')
  const p=g.players[slot]
  resetFootballPlayer(p)
  g.ball.owner=p.slot
  const {window,document,Image}=globalThis
  let model
  try{
    globalThis.window={devicePixelRatio:1}
    globalThis.Image=class{}
    const ctx=new Proxy({
      createLinearGradient:()=>({addColorStop(){}}),
      createRadialGradient:()=>({addColorStop(){}}),
      measureText:()=>({width:60})
    },{get:(obj,k)=>obj[k]??(()=>{})})
    globalThis.document={createElement:()=>({getContext:()=>ctx,style:{}})}
    model=supporter(slot)
    model.userData.setAppearance({team:'自由配色',style:'fan'})
  }finally{
    Object.assign(globalThis,{window,document,Image})
  }
  const {torso,arms,legs}=model.userData.sportRig
  function frame(now,distance=0){
    model.position.set(p.x,0,p.z)
    model.rotation.y=Math.atan2(p.faceX,p.faceZ)
    g.time=now
    const ball=animateFootball(model,p,g,now,.01,distance)
    model.updateMatrixWorld(true)
    return ball
  }
  function strike(kind,foot=1){
    p.foot=foot
    Object.assign(p,{pose:kind,started:0,until:kind==='pass'?.34:.48})
    const fl=footballFlight(g,p,{kind,from:slot,to:slot<3?1:4,tx:p.x,tz:p.z+p.faceZ*4})
    g.ball.flight=fl
    g.ball.owner=-1
    return fl.contact
  }
  return {g,p,model,torso,legs,arms,frame,strike}
}
const vector=(x,y,z)=>new T.Vector3(x,y,z)
const world=(o,x=0,y=0,z=0)=>o.localToWorld(vector(x,y,z))
const pos=v=>vector(v.x,v.y,v.z)

// Measure the actual leather and sole, not the ankle joint or its pivot.
function bootDistance(ankle,ball){
  let nearest=Infinity
  const v=new T.Vector3()
  for(const shoe of ankle.children.slice(0,2)){
    const vertices=shoe.geometry.attributes.position
    for(let i=0;i<vertices.count;i++){
      v.fromBufferAttribute(vertices,i).applyMatrix4(shoe.matrixWorld)
      nearest=Math.min(nearest,v.distanceTo(ball))
    }
  }
  return nearest
}

test('either instep or boot strikes the match ball on the contact frame, with a supporting foot on the pitch',()=>{
  for(const slot of [0,3])for(const kind of ['pass','kick'])for(const foot of [-1,1]){
    const {g,p,legs,frame,strike}=setup(slot)
    const at=strike(kind,foot)
    const boot=legs.find(l=>l.side===-foot).ankle
    const other=legs.find(l=>l.side===foot).ankle
    frame(at*.54)
    const back=(world(boot).z-p.z)*p.faceZ
    frame(at)
    const nearest=bootDistance(boot,pos(footballBall(g)))
    assert.ok(Math.abs(nearest-.18)<.018,`${kind}: ${nearest}`)
    assert.ok(Math.abs(world(other).y-.096)<.01)
    frame(at+.085)
    assert.ok((world(boot).z-p.z)*p.faceZ>back+.45)
    assert.ok(world(boot).y>.19)
  }
})

test('goalkeeper receives, dives to the selected world side and throws between both gloves',()=>{
  for(const slot of [2,5])for(const hand of [-1,1]){
    const {g,p,arms,legs,frame,strike}=setup(slot)
    function held(time){
      frame(time)
      const centre=pos(footballBall(g))
      for(const {palm} of arms){
        const gap=world(palm).distanceTo(centre)
        assert.ok(.145<gap&&gap<.22,`palm gap ${gap}`)
      }
    }
    held(0)
    Object.assign(p,{pose:'dive',hand,started:0,until:.69})
    const point=new T.Vector3()
    for(let i=1;i<=69;i++){
      held(i*.01)
      if(i===28)assert.ok(arms.every(a=>(world(a.palm).x-p.x)*hand>.6))
      for(const {ankle} of legs){
        const sole=ankle.children[1]
        const vertices=sole.geometry.attributes.position
        for(let j=0;j<vertices.count;j++){
          point.fromBufferAttribute(vertices,j).applyMatrix4(sole.matrixWorld)
          assert.ok(point.y>-.002)
        }
      }
    }
    held(strike('pass'))
  }
})

test('the dribble moves across the body at boot height and the tackle leads with the foot',()=>{
  for(const slot of [0,3]){
    const {g,p,legs,arms,frame}=setup(slot)
    Object.assign(p,{pose:'cross',started:0,until:.34,hand:p.team?1:-1})
    const start=frame(0)
    for(let i=1;i<=33;i++){
      const ball=frame(i*.01)
      assert.ok(ball.y>=.18&&ball.y<.22)
      for(const {palm} of arms)assert.ok(world(palm).distanceTo(ball)>.45)
    }
    assert.ok((start.x-frame(.33).x)*p.faceZ<-.3)
    g.ball.owner=p.team?0:3
    Object.assign(p,{pose:'steal',started:.4,until:.7})
    frame(.54)
    assert.ok((world(legs[0].ankle).z-p.z)*p.faceZ>.29)
  }
})

test('sprinting alternates heels and decelerating under shoulder contact lowers the hips',()=>{
  const {p,legs,torso,frame}=setup(0)
  p.vz=-4.65
  p.accelerating=true
  const highs=[0,0]
  for(let i=0;i<100;i++){
    p.z-=.0465
    p.beat=i*.024
    frame(i*.01,.0465)
    legs.forEach(({ankle},j)=>{
      const y=world(ankle).y
      assert.ok(y>.085)
      highs[j]=Math.max(y,highs[j])
    })
  }
  assert.ok(highs.every(y=>y>.25))
  p.vz=0
  p.accelerating=false
  for(let i=0;i<48;i++)frame(1+i*.01)
  const hip=torso.parent
  const height=hip.position.y
  Object.assign(p,{plantAt:1.5,plantZ:-1,bodyLoad:1,bodyImpact:1,bodyX:1})
  for(let i=0;i<9;i++)frame(1.5+i*.01)
  assert.ok(hip.position.y<height-.07)
  assert.ok(hip.position.x*p.faceZ>.03)
})
