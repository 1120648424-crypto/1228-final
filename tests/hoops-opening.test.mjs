import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourtView} from '../dist/court-view.js'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'

// Keep the real Three.js models, replace only the drawing surfaces.
function opening(t){
  const {window,document}=globalThis
  t.after(()=>Object.assign(globalThis,{window,document}))
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop(){}}),
    createRadialGradient:()=>({addColorStop(){}}),
    measureText:()=>({width:60})
  },{get:(obj,key)=>obj[key]??(()=>{})})
  globalThis.window={devicePixelRatio:1}
  globalThis.document={createElement:()=>({getContext:()=>ctx,style:{}})}
  let players,ball
  class Renderer {
    shadowMap={}
    setPixelRatio(){}
    setSize(){}
    dispose(){}
    render(scene){
      players??=scene.children.filter(o=>o.userData.sportRig)
      ball??=scene.children.find(o=>o.isMesh&&o.children.some(c=>c.isLineLoop))
    }
  }
  const view=createCourtView({clientWidth:1280,clientHeight:720},'basketball',Renderer)
  t.after(()=>view.dispose())
  const g=createCourt('basketball')
  g.players[0].id='me'
  // 40 Hz physics, 20 Hz snapshots, 100 Hz client.
  function sample(packets,observe){
    for(let i=0;i<packets;i++){
      advanceCourt(g,.025)
      advanceCourt(g,.025)
      for(let j=0;j<5;j++){
        view.render(g,'me',.01)
        observe(players,ball)
      }
    }
  }
  return {g,sample}
}

test('stationary players face their opening targets without a leftover turn',t=>{
  const {sample}=opening(t)
  let initial,drift=0
  sample(10,players=>{
    initial??=players.map(p=>p.rotation.y)
    players.forEach((p,i)=>{drift=Math.max(drift,Math.abs(p.rotation.y-initial[i]))})
  })
  assert.equal(initial.length,4)
  assert.ok(drift<.005,`uncommanded turn: ${drift} radians`)
})

test('ball and hand do not jerk back at each snapshot while waiting to restart',t=>{
  const {g,sample}=opening(t)
  const shooter=g.players[0]
  shooter.gatherAt=0
  shooter.gather=true
  sample(19,()=>{}) // Hold D for 950 ms.
  shooter.gather=false
  assert.ok(perform(g,shooter,'shoot',100))
  const heights=[],palms=[]
  sample(60,(players,ball)=>{
    if(g.reset<=0||g.finish)return
    const owner=g.players[g.ball.owner]
    const arm=players[owner.slot].userData.sportRig.limbs.find(l=>l.side===-owner.hand)
    heights.push(ball.position.y)
    palms.push(arm.palm.position.y)
  })
  assert.ok(heights.length>=80)
  // A held ball or a natural dribble is fine. A sawtooth reverses twice per packet.
  function reversals(values){
    let previous=0,count=0
    for(let i=1;i<values.length;i++){
      const dy=values[i]-values[i-1]
      if(Math.abs(dy)<.003)continue
      if(previous*dy<0)count++
      previous=dy
    }
    return count
  }
  assert.ok(heights.every(Number.isFinite)&&palms.every(Number.isFinite))
  const ball=reversals(heights),hand=reversals(palms)
  assert.ok(ball<=6&&hand<=6,`height reversals in ${heights.length/100}s: ball ${ball}, hand ${hand}`)
})


test('a full-speed cut rolls the stance across the plant and dribbles once through the handoff',t=>{
  const {g,sample}=opening(t)
  const p=g.players[0]
  Object.assign(p,{simple:true,dx:1,sprint:true})
  let last,maxStep=0,low=Infinity,high=0,changes=0,previous
  function track(players,ball){
    const rig=players[0].userData.sportRig
    const feet=rig.limbs.map(l=>l.shoe.position.clone())
    if(last)for(let i=0;i<2;i++){
      const step=feet[i].clone().sub(last[i])
      maxStep=Math.max(maxStep,Math.hypot(step.x,step.z))
    }
    last=feet
    assert.ok(ball.position.y>=.143)
    if(p.switchAt!=null && g.time-p.switchAt<.29){
      low=Math.min(low,ball.position.y)
      high=Math.max(high,ball.position.y)
      if(previous!==undefined&&previous>.225&&ball.position.y<=.225)changes++
      previous=ball.position.y
    }
  }
  sample(13,track)
  p.dx=-1
  sample(18,track)
  p.dx=0
  sample(7,track)
  assert.equal(p.hand,-1)
  assert.equal(changes,1)
  assert.ok(low<.215&&high>.68)
  assert.ok(maxStep<.123,'shoe discontinuity over 10 ms: '+maxStep)
})

test('both finishes release near the raised hand, clear the rim and return to the floor',t=>{
  for(const type of ['layup','dunk']){
    const {g,sample}=opening(t)
    const p=g.players[0]
    Object.assign(p,{simple:true,x:.54,z:-6.45,vz:-3,sprint:type==='dunk'})
    assert.ok(perform(g,p,'shoot',100))
    const fl=g.ball.flight
    assert.equal(fl.kind,type)
    let above=0,handGap=Infinity,top=0,landing=0,released=false
    sample(24,(players,ball)=>{
      const model=players[0],r=model.userData.sportRig
      const palm=r.limbs.find(l=>l.side===-p.hand).palm
      const pos=palm.position.clone().applyQuaternion(model.quaternion).add(model.position)
      const u=g.time/fl.duration
      if(u>.45&&u<.64){
        handGap=Math.min(handGap,pos.distanceTo(ball.position))
        top=Math.max(top,r.trunk.position.y)
      }
      if(ball.position.y>3.05)above++
      if(above&&ball.position.y<3.05)released=true
      if(u>.925&&u<1.08)landing=Math.max(landing,...r.limbs.map(l=>l.shoe.position.y))
      assert.ok(Number.isFinite(pos.y)&&Number.isFinite(ball.position.y))
    })
    assert.ok(handGap<.29,'release too far from hand: '+handGap)
    assert.ok(top>(type==='dunk'?1.92:1.5))
    assert.ok(above>3&&released)
    assert.ok(landing>0&&landing<.16)
    assert.deepEqual(g.score,[2,0])
  }
})
