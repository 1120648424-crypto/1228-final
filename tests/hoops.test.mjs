import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'

const run=(g,n)=>{for(let i=0;i<n;i++)advanceCourt(g,.05)}
test('24 second possessions, measured dribble pace, quick stop',()=>{
  const g=createCourt('basketball'),p=g.players[0]
  assert.equal(g.clock,24)
  p.x=0;const start=p.z
  p.dz=-1;p.sprint=true
  run(g,20)
  assert.ok(start-p.z>3&&start-p.z<3.9)
  p.dz=0
  run(g,4)
  assert.ok(Math.abs(p.vz)<.1)
  run(g,446)
  assert.equal(g.ball.owner,0)
  run(g,12)
  assert.equal(g.ball.owner,2)
})

for(const slot of [0,2])test('both teams can chain crossover, hesitation, step and finish '+slot,()=>{
  const g=createCourt('basketball'),p=g.players[slot]
  const dir=-1
  p.z=-3.2;p.x=-2
  g.ball.owner=slot
  perform(g,p,'skill')
  run(g,9)
  assert.ok(p.x < -2.55)
  assert.ok(perform(g,p,'hesi'))
  run(g,12)
  const old=p.z
  assert.ok(perform(g,p,'step'))
  run(g,10)
  assert.ok((p.z-old)*dir < -1)
  assert.equal(perform(g,p,'finish'),false)
  p.x=0;p.z=dir*6.5
  assert.ok(perform(g,p,'finish'))
  assert.equal(g.ball.flight.kind,'dunk')
  run(g,12)
  assert.ok(p.z*dir>7.6)
  run(g,6)
  assert.equal(g.score[p.team],2)
  assert.equal(g.finish.kind,'dunk')
  run(g,16)
  assert.equal(g.finish,undefined)
  assert.equal(p.z,-4.54)
  assert.equal(g.clearTeam,1-p.team)
})
test('layup alternative and penalty for reaching from behind',()=>{
  const g=createCourt('basketball'),p=g.players[0],guard=g.players[2]
  guard.x=p.x;guard.z=p.z+.86
  perform(g,guard,'skill')
  assert.equal(g.ball.owner,0)
  assert.ok(guard.cool>1)
  p.z=-5.6;p.x=0
  perform(g,p,'finish')
  assert.equal(g.ball.flight.kind,'layup')
})
