import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCourt, advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {advanceStride} from '../dist/hoops-stride.mjs'

function player(){
  const g=createCourt('basketball')
  const p=Object.assign(g.players[0],{simple:true,id:'controller'})
  function step(dx,dz,n){
    p.dx=dx
    p.dz=dz
    for(let i=0;i<n;i++)advanceCourt(g,.025)
    return Math.hypot(p.vx,p.vz)
  }
  return {g,p,step}
}

test('an arrow tap makes a small step, holding builds speed, release plants without drifting',()=>{
  const {p,step}=player()
  const initial=p.z
  const first=step(0,-1,3)
  assert.ok(first>1.2 && first<2.15)
  assert.ok(initial-p.z>.04 && initial-p.z<.14)
  assert.ok(step(0,-1,27)>3.2)
  const last=p.z
  assert.equal(step(0,0,8),0)
  assert.ok(last-p.z<.1)
  assert.equal(p.plantZ,-1)
  assert.equal(p.runTime,0)
})

test('diagonal movement is normalized and a reversal switches hands without forced travel',()=>{
  const straight=player(),diag=player()
  assert.ok(Math.abs(straight.step(1,0,24)-diag.step(1,-1,24))<.001)
  const {p,step}=straight
  const x=p.x
  step(-1,0,4)
  assert.ok(p.x<x)
  assert.equal(p.fromHand,1)
  assert.equal(p.hand,-1)
  assert.equal(p.plantX,1)
  assert.equal(p.pose,'idle')
  step(0,-1,5)
  assert.ok(Math.abs(p.vx)<.1)
})

test('a tap moves the feet, a sustained change crosses when the ball comes up',()=>{
  const {g,p,step}=player()
  const start=p.x
  step(-1,0,2)
  assert.ok(p.x<start)
  step(0,0,6)
  assert.equal(p.hand,1)
  p.beat=.87
  step(-1,0,5)
  assert.ok(p.vx<-1.5)
  assert.equal(p.hand,1)
  step(-1,0,5)
  assert.equal(p.hand,-1)
  assert.equal(p.behind,false)
  const crossed=p.switchAt
  step(1,0,14)
  assert.ok(p.vx>2&&g.time-crossed<.46)
  assert.equal(p.switchAt,crossed)
  step(1,0,9)
  assert.equal(p.hand,1)
  assert.ok(p.switchAt-crossed>=.46)
})

test('a trailing defender and a two-sided trap do not force repeated hand changes',()=>{
  const {p,g,step}=player()
  const [,,right,left]=g.players
  Object.assign(right,{x:p.x+.75,z:p.z+.7})
  step(0,0,12)
  assert.equal(p.hand,1)
  right.z=p.z-.55
  Object.assign(left,{x:p.x-.8,z:right.z})
  step(0,0,25)
  assert.equal(p.hand,1)
  left.x=-5
  step(0,0,1)
  assert.equal(p.hand,-1)
  assert.equal(p.behind,true)
})

test('no crossover during the catch, a shot gather or an off-ball cut',()=>{
  const {p,g,step}=player()
  p.receivedAt=g.time
  step(-1,0,7)
  p.gather=true
  step(-1,0,15)
  assert.equal(p.hand,1)
  p.gather=false
  g.ball.owner=1
  step(-1,0,20)
  assert.equal(p.hand,1)
  assert.ok(p.vx<-3.5)
})

test('a sprint plants on a stop or a right-angle cut without losing straight-line pace',()=>{
  for(const owner of [0,1])for(const stop of [true,false]){
    const {p,g,step}=player()
    g.ball.owner=owner
    p.sprint=true
    const top=step(1,0,32)
    assert.ok(Math.abs(top-(owner===0?4.61:5.27))<.02)
    const x=p.x
    step(0,stop?0:-1,8)
    assert.ok(p.x>x&&p.x-x<.112)
    assert.ok(p.plantX>.99&&p.plantLoad>.85)
    if(stop)assert.equal(Math.hypot(p.vx,p.vz),0)
    else assert.ok(-p.vz>top*.88&&Math.abs(p.vx)<.02)
  }
})

test('stride cadence follows travel across frame rates, with shorter controlled side steps',()=>{
  function cadence(speed,side,hz){
    const rig={phase:0,side,surge:speed>4?1:0}
    let cycles=0
    for(let i=0;i<hz;i++){
      const last=rig.phase
      const swing=advanceStride(rig,speed,speed/hz,1/hz)
      assert.ok(Math.abs(swing)<=1)
      cycles+=(rig.phase-last+1)%1
    }
    return cycles*2
  }
  for(const speed of [2.21,3.38,4.61,5.27]){
    const straight=cadence(speed,0,60)
    const side=cadence(speed,1,60)
    assert.ok(side>straight && side<4.7)
    assert.ok(Math.abs(cadence(speed,-1,30)-side)<1e-9)
    assert.ok(Math.abs(cadence(speed,0,120)-straight)<1e-9)
  }
  const standing={phase:.375}
  advanceStride(standing,0,1,1/60)
  advanceStride(standing,4,0,1/60)
  assert.equal(standing.phase,.375)
  const braking={phase:.2,run:1,surge:1}
  advanceStride(braking,4.6,4.6/60,1/60)
  const reach=braking.stride
  advanceStride(braking,.8,.8/60,1/60)
  assert.ok(braking.stride<reach&&braking.stride>reach*.8)
})

test('nearby defenders cause automatic shielding and the ball stays on the far side',()=>{
  const {p,g,step}=player()
  Object.assign(g.players[2],{x:p.x+.83,z:p.z-.57})
  step(0,0,1)
  assert.equal(p.brace,true)
  assert.equal(p.hand,-1)
  assert.equal(p.behind,true)
  step(-1,0,3)
  assert.equal(p.brace,false)
  assert.ok(p.vx<0)
})

test('moving into a defensive stance can lead to a clean F steal',()=>{
  const {p,g,step}=player()
  g.ball.owner=2
  p.z=-5
  Object.assign(g.players[2],{x:p.x-.32,z:p.z+.96,hand:1})
  step(0,0,1)
  assert.equal(p.brace,true)
  assert.equal(perform(g,p,'skill'),true)
  assert.equal(g.ball.owner,p.slot)
})

test('a held shot sets the feet, evaluates timing, and can miss despite enough energy',()=>{
  for(const power of [35,70,100]){
    const {g,p,step}=player()
    step(0,-1,30)
    p.gather=true
    p.gatherAt=g.time
    const before=p.z
    assert.equal(step(0,-1,12),0)
    assert.ok(before-p.z<.1)
    const spot=p.z
    step(1,0,14)
    assert.equal(p.z,spot)
    assert.equal(p.vx,0)
    assert.ok(perform(g,p,'shoot',power))
    assert.equal(g.ball.flight.points,power===100?2:0)
    assert.equal(p.release.quick,false)
    assert.equal(p.release.power,power)
  }
})

test('D lays the ball in at close range, Shift drive enables the dunk',()=>{
  for(const [z,kind,sprint=false] of [[-1,'shot'],[-5.6,'layup'],[-6.6,'layup'],[-6.6,'dunk',true]]){
    const {g,p}=player()
    p.z=z
    p.x=0
    p.sprint=sprint
    if(sprint)p.vz=-3
    assert.ok(perform(g,p,'shoot',2,true))
    assert.equal(g.ball.flight.kind,kind)
    assert.equal(p.release.quick,true)
    assert.equal(g.ball.owner,-1)
  }
})
