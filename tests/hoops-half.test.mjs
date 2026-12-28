import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform,shotWindow} from '../dist/court-skills.mjs'
import {coach} from '../dist/court-cpu.mjs'
import {rimBounce} from '../dist/hoops-air.mjs'
import {RIM_Z,HALF_LIMIT,CORNER_X,THREE_RADIUS,needsClear,outsideArc,receiveBall} from '../dist/hoops-half.mjs'

const game=()=>createCourt('basketball')
function steps(g,n){ for(let i=0;i<n;i++)advanceCourt(g,.025) }

test('both sides shoot at one basket and use the same corner and arc boundaries',()=>{
  for(const team of [0,1]){
    for(const [x,z,points] of [[0,-4,2],[0,RIM_Z+THREE_RADIUS+.01,3],[0,RIM_Z+THREE_RADIUS-.01,2],
                              [-CORNER_X-.05,-8.6,3],[CORNER_X+.05,-8.6,3],[CORNER_X-.05,-8.6,2]]){
      const g=game(),p=g.players[team*2]
      g.ball.owner=p.slot
      Object.assign(p,{x,z,energy:0,id:'human',simple:true})
      Object.assign(g.players[(1-team)*2],{x:x+.1,z:z-.91})
      assert.equal(shotWindow(g,p).ideal,100)
      assert.equal(perform(g,p,'shoot',100),true)
      assert.equal(g.ball.flight.tz,RIM_Z)
      assert.equal(p.release.perfect,true)
      assert.equal(g.ball.flight.points,points)
      steps(g,50)
      assert.equal(g.score[team],points)
    }
  }
})

test('mid-bar releases are not perfect and a made basket restarts under the hoop',()=>{
  const g=game(),p=g.players[0]
  assert.ok(outsideArc(p))
  perform(g,p,'shoot',70)
  assert.equal(p.release.perfect,false)
  assert.equal(g.ball.flight.points,0)
  const h=game()
  perform(h,h.players[0],'shoot',100)
  steps(h,140)
  const orange=h.players[h.ball.owner]
  assert.deepEqual(h.score,[3,0])
  assert.equal(orange.team,1)
  assert.ok(needsClear(h,orange))
  assert.ok(!outsideArc(orange))
  assert.ok(outsideArc(h.players[3]))
  assert.equal(perform(h,orange,'finish'),false)
  assert.equal(perform(h,orange,'shoot',100,true),false)
  assert.equal(h.ball.flight,null)
})

test('a steal in the paint requires one clear before the new owner can return to score',()=>{
  const g=game(),[blue,,orange]=g.players
  Object.assign(blue,{x:0,z:-5})
  Object.assign(orange,{x:.33,z:-5.9,simple:true})
  assert.ok(perform(g,orange,'skill'))
  assert.equal(g.ball.owner,2)
  assert.equal(g.clearTeam,1)
  assert.equal(perform(g,orange,'shoot',100),false)
  assert.equal(g.ball.flight,null)
  orange.z=-1.45
  steps(g,1)
  assert.equal(g.clearTeam,null)
  assert.equal(g.clearedTeam,1)
  orange.z=-6.4
  steps(g,25)
  assert.ok(perform(g,orange,'shoot',100))
  assert.equal(g.ball.flight.kind,'layup')
  assert.equal(g.ball.flight.points,2)
})

test('only the receiver controlling the ball outside can clear a pass',()=>{
  for(const outside of [false,true]){
    const g=game(),[,,holder,mate]=g.players
    receiveBall(g,holder,0)
    Object.assign(mate,{x:4,z:-2})
    assert.ok(perform(g,holder,'pass'))
    steps(g,8)
    assert.equal(g.ball.owner,-1)
    assert.equal(g.clearTeam,1)
    if(!outside)mate.z=-7
    steps(g,8)
    assert.equal(g.ball.owner,3)
    assert.equal(g.clearTeam,outside?null:1)
    assert.equal(perform(g,mate,'shoot',100),outside)
  }
})

test('offensive boards can be put back at once, defensive boards must be cleared',()=>{
  for(const slot of [1,2]){
    const g=game(),p=g.players[slot]
    g.ball.owner=-1
    Object.assign(p,{x:-1.1,z:-7.28})
    rimBounce(g,{from:0,tx:-.68,tz:RIM_Z})
    steps(g,26)
    assert.equal(g.ball.owner,slot)
    assert.equal(g.clearTeam,slot===1?null:1)
    assert.equal(perform(g,p,'shoot',100),slot===1)
  }
})

test('recovering a block in the paint or a shot-clock turnover requires a clear',()=>{
  const g=game(),[p,,guard]=g.players
  Object.assign(p,{x:0,z:-4})
  Object.assign(guard,{x:0,z:-5})
  assert.ok(perform(g,p,'shoot',100))
  assert.ok(perform(g,guard,'jump'))
  steps(g,19)
  assert.equal(g.ball.owner,guard.slot)
  assert.ok(needsClear(g,guard))
  g.clock=.01
  steps(g,1)
  assert.equal(g.ball.owner,p.slot)
  assert.ok(needsClear(g,p))
})

test('AI can clear by dribbling with no outlet and movement stays in one half',()=>{
  const g=game(),[,,holder]=g.players
  g.time=3
  for(const p of g.players)if(p!==holder)p.id='human'+p.slot
  Object.assign(holder,{x:1,z:-6.4})
  receiveBall(g,holder,0)
  assert.ok(needsClear(g,holder))
  for(let i=0;i<125&&needsClear(g,holder);i++){
    coach(g)
    advanceCourt(g,.025)
  }
  assert.equal(g.clearTeam,null)
  assert.equal(g.ball.owner,holder.slot)
  assert.ok(outsideArc(holder))
  holder.dx=0
  holder.dz=1
  steps(g,100)
  assert.ok(holder.z<=HALF_LIMIT)
})

test('an AI jumping from behind cannot cancel a perfect release by proximity',t=>{
  const g=game(),[p,,guard]=g.players
  for(const q of g.players)if(q!==guard)q.id='human'+q.slot
  Object.assign(p,{x:0,z:-2.6})
  Object.assign(guard,{x:0,z:-1.35})
  g.time=3
  assert.ok(perform(g,p,'shoot',100))
  steps(g,5)
  t.mock.method(Math,'random',()=>0)
  coach(g)
  assert.equal(guard.pose,'block')
  assert.equal(g.ball.flight?.kind,'shot')
  steps(g,45)
  assert.deepEqual(g.score,[2,0])
})
