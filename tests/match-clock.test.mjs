import test from 'node:test'
import assert from 'node:assert/strict'
import {createMatchClock} from '../dist/match-clock.mjs'

test('a held match freezes both the clock and animation frames until continued',()=>{
  let t=100
  const c=createMatchClock(()=>t,1200)
  const events=[]
  const remove=c.listen(paused=>events.push([paused,c.now()]))
  c.setPaused(true)
  t=20200
  assert.equal(c.now(),100)
  assert.equal(c.now(20199),100)
  c.setPaused(true)
  t=33200
  assert.equal(c.timestamp(),1300)
  c.setPaused(false)
  c.setPaused(false)
  t+=125
  assert.equal(c.now(),225)
  assert.equal(c.now(t-2),223)
  assert.equal(c.timestamp(),1425)
  remove()
  c.setPaused(true)
  t+=9000
  c.setPaused(false)
  assert.equal(c.now(),225)
  assert.deepEqual(events,[[true,100],[false,100]])
})
test('one clock cannot pause another match',()=>{
  let t=0
  const a=createMatchClock(()=>t,0),b=createMatchClock(()=>t,0)
  a.setPaused(true)
  t+=500
  assert.equal(b.now(),500)
  assert.equal(a.now(),0)
  a.setPaused(false)
  t+=10
  assert.equal(a.now(),10)
  assert.equal(b.now(),510)
})
