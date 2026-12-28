import {test} from 'node:test'
import assert from 'node:assert/strict'
import {coach} from '../dist/court-cpu.mjs'
import {createCourt,advanceCourt,ballPosition} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'

// Reflect the pitch and the kicking foot together. The two teams then
// have the same distance to goal and to the ball at boot contact.
function attack(team,side,index=0){
  const g=createCourt('football'),dir=team?1:-1
  const shooter=g.players[team*3+index]
  const marker=g.players[(1-team)*3+index],keeper=g.players[(1-team)*3+2]
  g.time=4
  g.ball.owner=shooter.slot
  Object.assign(shooter,{x:-side*.7,z:dir*6.3,foot:dir*side,receivedAt:1})
  Object.assign(marker,{x:shooter.x+side*.30,z:shooter.z+dir*.94})
  Object.assign(keeper,{x:-side*.42,z:dir*8.6})
  return {g,shooter,marker,keeper}
}

function finish(g,dt){
  for(let i=0;g.ball.flight&&i<2/dt;i++){
    advanceCourt(g,dt)
    if(g.ball.flight)coach(g)
  }
  assert.equal(g.ball.flight,null)
}

test('both CPU teams can shoot from either slot before the marker reacts at contact',t=>{
  let g
  // Centre the power window and take the far corner. Force a defender
  // to take any legal opportunity, including the old same-tick race.
  t.mock.method(Math,'random',()=>g.ball.flight?0:.5)
  for(const dt of [.025,.05])for(const team of [0,1])for(const side of [-1,1])for(const slot of [0,1]){
    const a=attack(team,side,slot)
    g=a.g
    const {shooter,marker,keeper}=a
    coach(g)
    const f=g.ball.flight
    assert.equal(f?.kind,'kick')
    assert.equal(f.from,shooter.slot)
    assert.equal(f.tx,side*2.02)
    assert.equal(f.power,70)
    assert.equal(marker.pose,'idle')
    assert.equal(Math.hypot(keeper.dx,keeper.dz),0)
    finish(g,dt)
    assert.equal(g.ball.owner,marker.slot)
    assert.equal(marker.pose,'steal')
    assert.ok(marker.started>=f.start+f.contact)
    assert.deepEqual(g.score,[0,0])
  }
})

test('first-time shots beat the marker and both CPU keepers read either corner after contact',t=>{
  t.mock.method(Math,'random',()=>0)
  for(const team of [0,1])for(const side of [-1,1])for(const dt of [.025,.05]){
    const {g,shooter,marker,keeper}=attack(team,side)
    Object.assign(shooter,{id:'human',dx:side,receivedAt:g.time-.4})
    assert.ok(perform(g,shooter,'shoot',70))
    const f=g.ball.flight
    coach(g)
    finish(g,dt)
    assert.equal(marker.pose,'idle')
    assert.equal(g.ball.owner,keeper.slot)
    assert.equal(keeper.pose,'dive')
    assert.equal(keeper.hand,side)
    assert.ok(keeper.started>=f.start+f.contact+.16)
    assert.equal(shooter.dx,side)
    assert.deepEqual(g.score,[0,0])
  }
})

test('a defender behind the ball cannot block and a human keeper retains manual control',t=>{
  t.mock.method(Math,'random',()=>0)
  for(const team of [0,1])for(const side of [-1,1]){
    const {g,shooter,marker,keeper}=attack(team,side)
    Object.assign(shooter,{id:'shooter',dx:side})
    Object.assign(keeper,{id:'keeper',dx:-side,dz:0})
    marker.z=shooter.z-(team?1:-1)*.78
    assert.ok(perform(g,shooter,'shoot',70))
    coach(g)
    finish(g,.05)
    assert.equal(marker.pose,'idle')
    assert.equal(keeper.pose,'idle')
    assert.equal(keeper.dx,-side)
    assert.equal(g.score[team],1)
  }
})

test('seeded CPU games produce legal tackles, saves and blocks on both sides',t=>{
  let state=719
  t.mock.method(Math,'random',()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296))
  const blocks=[0,0],saves=[0,0],tackles=[0,0]
  for(const startingTeam of [0,1]){
    const g=createCourt('football')
    g.ball.owner=startingTeam*3
    for(let i=0;i<3600;i++){
      const before=g.players[g.ball.owner]
      coach(g)
      const owner=g.players[g.ball.owner],f=g.ball.flight
      if(before&&owner&&owner.team!==before.team){
        assert.equal(owner.pose,'steal')
        tackles[owner.team]++
      }
      advanceCourt(g,.05)
      const p=g.players[g.ball.owner],ball=ballPosition(g)
      assert.equal(!p,!!g.ball.flight)
      assert.ok(Number.isFinite(ball.x+ball.y+ball.z))
      if(f?.kind!=='kick'||!p||g.finish)continue
      assert.notEqual(p.team,g.players[f.from].team)
      if(p.role==='keeper')saves[p.team]++
      else{
        assert.equal(p.pose,'steal')
        assert.ok(p.started>=f.start+f.contact-1e-8)
        blocks[p.team]++
      }
    }
  }
  for(const count of [...blocks,...tackles,...saves])assert.ok(count>0)
})
