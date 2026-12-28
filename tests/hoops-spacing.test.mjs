import test from 'node:test'
import assert from 'node:assert/strict'
import {coach} from '../dist/court-cpu.mjs'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {HALF_LIMIT,RIM_Z} from '../dist/hoops-half.mjs'

// Hold both ball-side players still so a random steal cannot end the setup.
function checkSpacing(setup){
  const g=createCourt('basketball')
  const [owner,wing,primary,guard]=g.players
  owner.id='owner'
  primary.id='primary'
  Object.assign(primary,{x:owner.x,z:owner.z-1.2})
  setup?.(owner,wing,primary,guard)
  const distance=()=>Math.hypot(wing.x-guard.x,wing.z-guard.z)
  for(let i=0;i<280;i++){
    if(i%2===0)coach(g)
    advanceCourt(g,.025)
    assert.ok(Math.abs(guard.x)<=5.83 && guard.z>=-9.73 && guard.z<=HALF_LIMIT)
    assert.equal(guard.bodyLoad,0,'the defender must not push the receiver')
    if(i>=224){
      assert.ok(distance()>.96 && distance()<1.28,'stay one step off the receiver')
      for(const player of [wing,guard]){
        assert.ok(Math.hypot(player.vx,player.vz)<.01,'stop shuffling after settling')
      }
    }
  }
  assert.ok(Math.hypot(guard.x,guard.z-RIM_Z)<Math.hypot(wing.x,wing.z-RIM_Z))
}

test('the opening weak-side pair settle without colliding',()=>checkSpacing())

test('the weak-side defender approaches opposite corners inside the lines',()=>{
  for(const side of [-1,1])for(const z of [-9.73,HALF_LIMIT]){
    checkSpacing((owner,wing,primary,guard)=>{
      owner.x=primary.x=-side*4
      Object.assign(wing,{id:'receiver',x:side*5.83,z})
      Object.assign(guard,{x:0,z:-3})
    })
  }
})

test('the defender recovers around a stationary receiver from behind',()=>{
  checkSpacing((owner,wing,primary,guard)=>{
    Object.assign(wing,{id:'receiver',x:4,z:-4})
    Object.assign(guard,{x:5,z:-3})
  })
})
