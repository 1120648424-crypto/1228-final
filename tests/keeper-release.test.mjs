import test from 'node:test'
import assert from 'node:assert/strict'
import {advanceCourt,createCourt} from '../dist/court-world.mjs'
import {keeperCountdown,perform} from '../dist/court-skills.mjs'
import {trackCourt} from '../dist/court-stats.mjs'
import {coach} from '../dist/court-cpu.mjs'
import {controlBall} from '../dist/football-motion.mjs'

function court(team=0){
  const g=createCourt('football'),k=g.players[team*3+2],mate=g.players[team*3]
  k.id='keeper'
  controlBall(g,k)
  trackCourt(g)
  return {g,k,mate}
}
for(const team of [0,1])test('a real back-pass cannot strand a room with an idle keeper, side '+team,()=>{
  const {g,k,mate}=court(team)
  controlBall(g,mate)
  mate.id='field'
  mate.dz=team?-1:1
  assert.equal(perform(g,mate,'pass'),true)
  assert.equal(g.ball.flight.to,k.slot)
  trackCourt(g)
  for(let i=0;i<20&&g.ball.flight;i++){coach(g);advanceCourt(g,.05);trackCourt(g)}
  assert.equal(g.ball.owner,k.slot)
  assert.equal(keeperCountdown(g),8)
  const start=k.receivedAt
  for(let i=0;i<163&&g.ball.owner===k.slot;i++){
    assert.equal(perform(g,mate,'pass'),false,'teammate cannot force a human pass')
    coach(g);advanceCourt(g,.05);trackCourt(g)
  }
  assert.equal(g.ball.flight.kind,'pass')
  assert.equal(g.ball.flight.from,k.slot)
  assert.ok(g.ball.flight.start-start>=7.999999)
  assert.ok(g.ball.flight.start-start<8.051)
  assert.match(g.notice,/自动出球/)
  assert.equal(g.stats[team].passes,2)
  assert.equal(g.stats[team].complete,1)
  assert.equal(keeperCountdown(g),null)
})
test('the new quick release prefers space while directional throws keep the selected lane',()=>{
  for(const cmd of ['skill','pass','shoot']){
    const {g,k}=court()
    const [a,b,,d]=g.players
    d.x=a.x;d.z=a.z-.77
    k.dx=-1;k.cool=1
    assert.equal(perform(g,k,cmd),true)
    assert.equal(g.ball.flight.to,cmd==='skill'?b.slot:a.slot)
    assert.equal(k.dx,-1)
    assert.equal(keeperCountdown(g),null)
  }
})
test('goal kicks start at eight seconds, inputs during the last tick beat the deadline',()=>{
  const {g,k}=court()
  g.reset=.4
  g.time=40
  assert.equal(keeperCountdown(g),null)
  while(g.reset>0)advanceCourt(g,.05)
  assert.equal(keeperCountdown(g),8)
  for(let i=0;i<159;i++)advanceCourt(g,.05)
  assert.equal(keeperCountdown(g),1)
  assert.equal(perform(g,k,'pass'),true)
  advanceCourt(g,.05)
  trackCourt(g)
  assert.equal(g.stats[0].passes,1)
  assert.equal(g.notice,'门将手抛球')
  assert.equal(keeperCountdown(g),null)
})
test('other roles have no keeper clock and a returning keeper gets a fresh possession',()=>{
  const {g,k,mate}=court()
  g.time=7.8
  assert.equal(keeperCountdown(g),1)
  controlBall(g,mate)
  assert.equal(keeperCountdown(g),null)
  controlBall(g,k)
  assert.equal(keeperCountdown(g),8)
  k.id=''
  assert.equal(keeperCountdown(g),null)
  assert.equal(keeperCountdown(createCourt('basketball')),null)
})
