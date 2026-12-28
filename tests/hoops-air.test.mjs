import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt,ballPosition} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {jumpType} from '../dist/hoops-air.mjs'

function setup(){
  const g=createCourt('basketball')
  const [shooter,mate,guard]=g.players
  for(const p of g.players)Object.assign(p,{simple:true,id:'test'+p.slot})
  shooter.x=0
  shooter.z=-2
  guard.x=.2
  guard.z=-3
  const run=n=>{for(let i=0;i<n;i++)advanceCourt(g,.025)}
  return {g,shooter,mate,guard,run}
}

test('Shift changes pace without a dash, releasing slows down, gathering and standing conserve energy',()=>{
  const {run,shooter:p}=setup()
  p.sprint=true
  run(8)
  assert.equal(p.energy,100)
  p.dx=1
  run(25)
  assert.ok(p.vx>4.35&&p.accelerating&&p.energy<93)
  p.sprint=false
  run(7)
  assert.ok(p.vx<3.5&&!p.accelerating)
  const energy=p.energy
  p.gather=true
  p.sprint=true
  run(10)
  assert.equal(p.vx,0)
  assert.ok(p.energy>energy&&!p.accelerating)
})

test('winded players recover instead of toggling sprint at the stamina threshold',()=>{
  const {guard:p,run}=setup()
  Object.assign(p,{energy:10,sprint:true,dz:-1})
  run(8)
  assert.ok(p.winded&&!p.accelerating&&p.energy>10)
  p.dz=0
  run(64)
  p.dz=-1
  run(1)
  assert.ok(p.accelerating&&!p.winded)
})

test('an anticipated jump or a jump just after release can block a close shooter',()=>{
  for(const wait of [-8,3]){
    const {g,guard,shooter,run}=setup()
    if(wait<0){
      assert.ok(perform(g,guard,'jump'))
      run(-wait)
    }
    perform(g,shooter,'shoot',100)
    if(wait>0){
      run(wait)
      assert.ok(perform(g,guard,'jump'))
    }
    run(12)
    assert.equal(guard.pose,'block')
    assert.equal(g.ball.owner,guard.slot)
    assert.equal(g.ball.flight,null)
    assert.match(g.notice,/封盖成功/)
    run(45)
    assert.deepEqual(g.score,[0,0])
  }
})

test('late, rear and distant challenges cannot take a made jumper out of the air',()=>{
  for(const [x,z,ticks] of [[0,-3,15],[.1,-1,1],[3,-3,1]]){
    const {g,guard,shooter,run}=setup()
    Object.assign(guard,{x,z})
    perform(g,shooter,'shoot',100)
    run(ticks)
    perform(g,guard,'jump')
    run(42)
    assert.deepEqual(g.score,[3,0])
  }
})

test('A does not strip the ball, cannot interrupt a pass and is unavailable while holding the ball',()=>{
  const {g,shooter,mate,guard,run}=setup()
  assert.equal(perform(g,shooter,'jump'),false)
  assert.equal(perform(g,mate,'jump'),false)
  assert.ok(perform(g,guard,'jump'))
  assert.equal(perform(g,guard,'jump'),false)
  run(34)
  assert.equal(g.ball.owner,shooter.slot)
  assert.ok(perform(g,shooter,'pass'))
  assert.equal(jumpType(g,guard),null)
  assert.equal(perform(g,guard,'jump'),false)
  assert.equal(g.ball.flight.kind,'pass')
})

test('a timed jump beats a nearer grounded player for either team, but cannot reach across the lane',()=>{
  for(const slot of [1,2,3]){
    const {g,shooter,run}=setup()
    const jumper=g.players[slot],near=g.players[slot===1?2:1]
    Object.assign(jumper,{x:slot===3?4:-1.63,z:-7.48})
    Object.assign(near,{x:-.9,z:-7.62})
    perform(g,shooter,'shoot',20)
    run(39)
    assert.equal(g.ball.flight.kind,'rebound')
    assert.ok(ballPosition(g).y>=3)
    assert.equal(g.ball.owner,-1)
    assert.ok(perform(g,jumper,'jump'))
    run(15)
    if(slot===3){
      assert.equal(g.ball.owner,-1)
      run(12)
      assert.equal(g.ball.owner,near.slot)
    }else{
      assert.equal(g.ball.owner,jumper.slot)
      assert.equal(jumper.pose,'rebound')
      assert.match(g.notice,slot===1?/进攻篮板/:/防守篮板/)
    }
    assert.equal(g.ball.flight,null)
    assert.equal(g.clock<=24&&g.clock>23,true)
  }
})

test('A is basketball only',()=>{
  const g=createCourt('football')
  assert.equal(perform(g,g.players[3],'jump'),false)
  assert.equal(g.players[3].pose,'idle')
})
