import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {trackCourt} from '../dist/court-stats.mjs'

function match(sport='basketball'){
 const g=createCourt(sport)
 trackCourt(g)
 return g
}
function sync(g){
 trackCourt(g)
 const before=JSON.stringify(g.stats)
 for(let i=0;i<5;i++)trackCourt(g)
 assert.equal(JSON.stringify(g.stats),before)
}
function act(g,slot,cmd,power=100){
 assert.ok(perform(g,g.players[slot],cmd,power))
 sync(g)
}
function step(g,n=1){for(let i=0;i<n;i++){advanceCourt(g,.025);sync(g)}}
function expect(g,name,blue={},orange={}){
 const base={shots:0,made:0,passes:0,complete:0,boards:0,stops:0,saves:0,assists:0}
 assert.deepEqual(g.stats,[{...base,...blue},{...base,...orange}],name)
}
for(const kind of ['basketball','football'])test(kind+' keeps the right totals across steals, passes and a slot replacement',()=>{
 const g=match(kind),def=kind==='basketball'?2:3
 Object.assign(g.players[0],{x:0,z:-2})
 Object.assign(g.players[def],{x:.76,z:-2,hand:-1})
 for(let i=0;i<4;i++){
  act(g,i%2?0:def,'skill')
  assert.equal(g.ball.owner,i%2?0:def)
  step(g,32)
 }
 expect(g,kind+'-repeat-steals',{stops:2},{stops:2})
 const h=match(kind)
 act(h,0,'pass')
 h.players[1].id='replacement'
 step(h,20)
 assert.equal(h.ball.owner,1)
 h.players[1].dx=-1
 act(h,1,'shoot')
 expect(h,kind+'-in-flight',{passes:1,complete:1,shots:1})
 step(h,48)
 expect(h,kind+'-assist-and-change',{passes:1,complete:1,shots:1,made:1,assists:1})
})
test('a violation in mid-pass does not credit the opponent with a steal',()=>{
 const g=match()
 g.clock=.1
 act(g,0,'pass');step(g,4)
 assert.equal(g.violationAt,g.time)
 assert.equal(g.ball.owner,2)
 expect(g,'pass-clock-expiry',{passes:1})
 step(g,16)
 expect(g,'after-clock-expiry',{passes:1})
})
test('a shot in the air is counted after the clock runs out',()=>{
 const g=match()
 g.clock=.05
 act(g,0,'shoot')
 step(g,48)
 expect(g,'on-time-shot',{shots:1,made:1})
})
test('a rebound counts only when secured',()=>{
 const g=match()
 act(g,0,'shoot',0)
 step(g,48)
 expect(g,'rim-contact',{shots:1})
 step(g,40)
 const def=g.ball.owner>=2
 expect(g,'one-rebound',{shots:1,boards:def?0:1},{boards:def?1:0})
})
test('a block is not a rebound',()=>{
 const g=match()
 g.players[2].x=g.players[0].x;g.players[2].z=g.players[0].z-1
 act(g,0,'shoot')
 act(g,2,'shoot')
 expect(g,'shot-block',{shots:1},{stops:1})
})
test('the keeper must actually catch a shot to earn a save',()=>{
 const g=match('football')
 g.players[0].x=0;g.players[0].z=-7
 act(g,0,'shoot')
 step(g,32)
 expect(g,'keeper-save',{shots:1},{saves:1})
})
test('cutting out a pass is a defensive stop',()=>{
 const g=match('football')
 g.players[3].x=0;g.players[3].z=3
 act(g,0,'pass')
 step(g,16)
 expect(g,'pass-interception',{passes:1},{stops:1})
})
test('a miss is not a save',()=>{
 const g=match('football')
 g.players[0].x=0;g.players[0].z=-7
 act(g,0,'shoot',5)
 step(g,68)
 expect(g,'miss-is-not-save',{shots:1})
})
