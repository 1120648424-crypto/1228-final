import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourt, advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {jumpArc,jumpReach,layupTravel,layupBall,releaseTime,finishMotion,finishTravel,dunkBall} from '../dist/hoops-air.mjs'
import {movePlayer} from '../dist/hoops-motion.mjs'

function setUp(slot=0){
  const g=createCourt('basketball'),p=g.players[slot]
  g.ball.owner=slot
  Object.assign(p,{id:'me',simple:true})
  function ticks(n){for(let i=0;i<n;i++)advanceCourt(g,.025)}
  return {g,p,ticks}
}

test('either team finishes from either side, on the outside hand, without a sprint',()=>{
  for(const slot of [0,2])for(const side of [-1,1]){
    const {g,p,ticks}=setUp(slot)
    const sign=-1
    Object.assign(p,{x:side*1.3,z:sign*6.3,hand:-side})
    perform(g,p,'shoot',100)
    const f=g.ball.flight
    assert.equal(f.kind,'layup')
    assert.equal(f.hand,side)
    assert.ok(releaseTime(f)>.5&&releaseTime(f)<f.duration)
    const start=Math.hypot(p.x,p.z-f.tz)
    ticks(12)
    const plant=Math.hypot(p.x,p.z-f.tz)
    assert.ok(plant<start&&plant>1.1)
    ticks(12)
    assert.ok(Math.hypot(p.x,p.z-f.tz)<plant)
    ticks(16)
    assert.equal(g.score[p.team],2)
  }
})

test('a cut across the sprint path plants the outside leg then accelerates into the new lane',()=>{
  const {g,p,ticks}=setUp()
  Object.assign(p,{sprint:true,dz:-1})
  ticks(27)
  assert.ok(p.vz<-4.3)
  p.dz=0;p.dx=1
  ticks(1)
  assert.equal(p.plantAt,g.time)
  assert.ok(p.plantLoad>.65&&p.cutSide>.9)
  assert.ok(p.vz<-.8&&p.vx>0&&p.vx<2)
  ticks(6)
  assert.ok(p.vx>3.8&&Math.abs(p.vz)<.16)
})

test('pressing into a planted defender costs forward speed and leaves a way out',()=>{
  const p={pose:'idle',vx:0,vz:0,bodyLoad:.6,bodyX:0,bodyZ:-1,metBrace:true}
  for(let i=0;i<10;i++)movePlayer(p,0,-4,.025)
  assert.ok(Math.abs(p.vz)<.75)
  for(let i=0;i<10;i++)movePlayer(p,4,0,.025)
  assert.ok(p.vx>3.8&&Math.abs(p.vz)<.02)
})

test('layup strides are monotonic and the glass contact redirects the ball toward the rim',()=>{
  let last=0
  for(let i=0;i<=120;i++){
    const amount=layupTravel(i/120)
    assert.ok(amount>=last&&amount-last<.025)
    last=amount
  }
  assert.equal(last,1)
  const f={hand:1,tx:0,tz:8.3}
  const origin={x:.73,y:2.74,z:7.4}
  const glass=layupBall(f,origin,.63)
  assert.equal(glass.z,8.53)
  assert.ok(glass.y>3.2&&glass.y<3.7)
  const rim=layupBall(f,origin,1)
  assert.ok(Math.abs(rim.x)<.001&&Math.abs(rim.z-8.3)<.001&&Math.abs(rim.y-3.05)<.001)
})

test('vertical jump and hand extension leave time to load and land',()=>{
  assert.equal(jumpArc(0),0)
  assert.equal(jumpArc(1),0)
  assert.ok(jumpArc(.48)>.99&&jumpReach(.48)>.99)
  assert.equal(jumpReach(1),0)
})

test('a stopped player and a player running away from the basket cannot trigger a sprint dunk',()=>{
  for(const vz of [0,3]){
    const {g,p}=setUp()
    Object.assign(p,{z:-6.75,x:.5,sprint:true,vz})
    perform(g,p,'shoot',100)
    assert.equal(g.ball.flight.kind,'layup')
  }
})

test('both approaches load the plant foot, release near the apex and absorb the landing',()=>{
  for(const [kind,duration] of [['layup',.99],['dunk',.87]]){
    const motion=t=>finishMotion(kind,t)
    const release=releaseTime({kind})/duration
    const pose=motion(release)
    assert.ok(motion(.08).steps>.8)
    assert.ok(motion(kind==='layup'?.24:.165).steps<-.8)
    assert.ok(motion(kind==='layup'?.28:.196).load>.09)
    assert.ok(pose.lift>.95&&pose.extend>.99)
    assert.ok(pose.jump>(kind==='dunk'?.95:.57))
    assert.ok(motion(.92).landing>.9&&motion(.92).load>.1)
    assert.equal(motion(.92).jump,0)
    assert.equal(motion(1).load,0)
    assert.equal(motion(1).extend,0)
    if(kind==='dunk')assert.ok(motion(.71).press>.99&&pose.press<.6)
  }
})

test('predicted finish displacement matches physics through the release and landing',()=>{
  for(const kind of ['layup','dunk']){
    const {g,p,ticks}=setUp()
    Object.assign(p,{x:0,z:-6.1,sprint:kind==='dunk',vz:-3.4})
    assert.ok(perform(g,p,'shoot',100))
    const f=g.ball.flight
    assert.equal(f.kind,kind)
    let previous=p.z
    while(g.time+.025<f.duration){
      ticks(1)
      assert.ok(p.z<=previous+1e-8&&previous-p.z<.14)
      const expected=f.z+(f.tz-f.z)*finishTravel(f,g.time/f.duration)
      assert.ok(Math.abs(p.z-expected)<1e-8)
      previous=p.z
    }
    assert.ok(Math.abs(p.z-f.tz-(kind==='dunk'?.405:.88))<1e-8)
    ticks(1)
    assert.equal(g.score[0],2)
  }
})

test('a banked layup redirects at the glass and a reverse finish stays in front of it',()=>{
  const f={kind:'layup',tx:0,tz:-8.3}
  for(const side of [-1,1]){
    const origin={x:.86*side,y:2.81,z:-7.53}
    const before=layupBall(f,origin,.62),glass=layupBall(f,origin,.63),after=layupBall(f,origin,.64)
    assert.ok(glass.z<before.z&&glass.z<after.z)
    assert.ok(glass.y>3.21&&Math.abs(glass.x)<.4)
    assert.ok(Math.abs((after.x-glass.x)-(glass.x-before.x))<1e-8)
    const reverse=layupBall(f,{...origin,z:-8.44},.63)
    assert.ok(reverse.z> -8.44&&reverse.z<f.tz)
  }
})

test('a dunk drops through the rim before landing and continues below the net without a reset',()=>{
  const f={kind:'dunk',tx:0,tz:-8.3,points:2,duration:.87}
  const hand={x:.09,y:3.26,z:-8.21}
  assert.deepEqual(dunkBall(f,hand,0),hand)
  let prev=hand
  for(let i=1;i<=40;i++){
    const pos=dunkBall(f,hand,i/40)
    assert.ok(pos.y<prev.y)
    if(prev.y>=3.05&&pos.y<3.05){
      assert.ok(i/40<.45)
      assert.ok(Math.hypot(pos.x,pos.z-f.tz)<.05)
    }
    prev=pos
  }
  assert.ok(prev.y<2.6)
  assert.deepEqual(dunkBall(f,null,1),prev)
  assert.ok(dunkBall(f,null,1.1).y<prev.y)
  const miss={...f,points:0,tx:-.68}
  assert.deepEqual(dunkBall(miss,hand,1),{x:miss.tx,y:3.05,z:miss.tz})
})
