import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt,ballPosition} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {coach} from '../dist/court-cpu.mjs'
import {footballAim,passLead} from '../dist/football-motion.mjs'
import {footballOutlet,passingLane} from '../dist/football-tactics.mjs'
import {followFootball} from '../dist/football-camera.js'
import {PerspectiveCamera,Vector3} from '../dist/vendor/three.js'

function game(team=0){
  const g=createCourt('football')
  g.ball.owner=team*3
  return g
}

function steps(g,count,dt=.05,cpu=false){
  for(let i=0;i<count;i++){
    if(cpu)coach(g)
    advanceCourt(g,dt)
    assert.equal(g.ball.owner<0,!!g.ball.flight)
  }
}

test('a sprinting receiver meets the predicted lead on either team at 20 and 40 Hz',()=>{
  for(const team of [0,1])for(const dt of [.025,.05]){
    const g=game(team),direction=team?1:-1
    const p=g.players[team*3],q=g.players[p.slot+1]
    Object.assign(q,{sprint:true,dz:direction,vz:direction*5.36})
    const point=passLead(p,q)
    assert.ok(direction*(point.z-q.z)>1.8)
    assert.ok(perform(g,p,'pass'))
    const f=g.ball.flight
    assert.ok(f.through)
    assert.ok(Math.hypot(f.tx-point.x,f.tz-point.z)<1e-6)
    steps(g,Math.ceil(f.duration/dt),dt)
    assert.equal(g.ball.owner,q.slot)
    assert.ok(Math.hypot(q.x-q.catchPoint.x,q.z-q.catchPoint.z)<.3)
  }
})

test('a checked run cannot pull a travelling ball backwards and either side can recover it',()=>{
  for(const winner of [1,4]){
    const g=game(),[p,q]=g.players
    p.x=-4
    Object.assign(q,{id:'receiver',x:4,sprint:true,dz:-1,vz:-5})
    perform(g,p,'pass')
    const f=g.ball.flight,{tx,tz}=f
    steps(g,3)
    q.dz=1
    steps(g,4)
    assert.equal(f.tx,tx)
    assert.equal(f.tz,tz)
    steps(g,8)
    assert.ok(f.loose)
    assert.equal(g.ball.owner,-1)
    const loose=ballPosition(g)
    assert.ok(loose.z<tz)
    assert.ok(Math.hypot(q.x-loose.x,q.z-loose.z)>1.4)
    Object.assign(g.players[winner],{x:loose.x,z:loose.z,dz:0,vz:0})
    steps(g,1)
    assert.equal(g.ball.owner,winner)
    assert.equal(g.ball.flight,null)
    assert.match(g.notice,/第二落点/)
  }
})

test('bots chase loose balls without overriding a human receiver',()=>{
  const g=game(),[p,q]=g.players
  Object.assign(q,{id:'runner',sprint:true,dz:-1,vz:-5})
  perform(g,p,'pass')
  q.dz=1
  steps(g,8)
  assert.ok(g.ball.flight.loose)
  for(let i=0;i<50&&g.ball.flight;i++)steps(g,1,.05,true)
  assert.ok(g.ball.owner>=0)
  assert.equal(q.dz,1)
  assert.equal(q.dx,0)
})

test('a defender on a ground pass stops it after boot contact, not during wind-up',()=>{
  for(const dt of [.025,.05]){
    const g=game(),[p,q,,d]=g.players
    d.x=0;d.z=3
    assert.ok(passingLane(g,p,q).lane<.01)
    perform(g,p,'pass')
    steps(g,Math.round(.10/dt),dt)
    assert.equal(g.ball.owner,-1)
    steps(g,Math.round(.20/dt),dt)
    assert.equal(g.ball.owner,d.slot)
    assert.equal(g.clock,16)
    assert.equal(g.notice,'拦截传球')
  }
})

test('a human can run a diagonal one-two, while a marked straight return can be cut out',t=>{
  t.mock.method(Math,'random',()=>.92)
  for(const dx of [-1,0,1]){
    const g=game(),[a,b]=g.players
    a.id='runner'
    perform(g,a,'pass')
    Object.assign(a,{dx,dz:-1,sprint:true})
    steps(g,8,.05,true)
    assert.equal(g.ball.owner,b.slot)
    steps(g,8,.05,true)
    assert.equal(g.ball.flight.from,b.slot)
    assert.equal(g.ball.flight.to,a.slot)
    assert.ok(g.ball.flight.through)
    steps(g,11,.05,true)
    assert.equal(g.ball.owner,dx?a.slot:3)
    assert.equal(a.dx,dx)
    assert.equal(a.dz,-1)
  }
})

test('goalkeeper chooses the open outlet but a manual direction still wins',()=>{
  const g=game(),[left,right,k,d]=g.players
  g.ball.owner=k.slot
  d.x=left.x;d.z=left.z-.77
  assert.equal(footballOutlet(g,{...k}).slot,right.slot)
  assert.equal(footballOutlet(g,{...k,dx:-1}).slot,left.slot)
  perform(g,k,'pass')
  assert.equal(g.ball.flight.to,right.slot)
})

test('stick aim has a neutral zone, fine adjustment and matching keyboard corners',()=>{
  for(const team of [0,1])for(const dx of [.06,.4,.707,-1]){
    const g=game(team),p=g.players[g.ball.owner]
    p.dx=dx
    const before=JSON.stringify(g)
    const aim=footballAim(g,p,dx,100)
    assert.equal(JSON.stringify(g),before)
    const expected=dx===.06?0:dx===.4?1.01:Math.sign(dx)*2.02
    assert.ok(Math.abs(aim.x-expected)<1e-6)
    assert.equal(aim.z,team?9.5:-9.5)
    assert.ok(perform(g,p,'shoot',100))
    const f=g.ball.flight
    assert.deepEqual(aim,{x:f.tx,y:f.ty,z:f.tz})
  }
})

test('driven finishes travel faster and rise above a timed foot block',()=>{
  let placed
  for(const power of [70,100]){
    const g=game(),[p,,,d]=g.players
    Object.assign(p,{x:0,z:-3,dx:1})
    Object.assign(d,{x:1.46,z:-7.7})
    perform(g,p,'shoot',power)
    const f=g.ball.flight
    steps(g,8)
    assert.ok(perform(g,d,'skill'))
    steps(g,8)
    if(power===70){
      placed=f
      assert.equal(g.ball.owner,d.slot)
      assert.equal(g.notice,'伸脚封堵')
      assert.equal(g.score[0],0)
    }else{
      assert.ok(f.duration<placed.duration-.10)
      assert.ok(f.ty>placed.ty+.54)
      assert.equal(g.score[0],1)
    }
  }
})

test('camera shows the runner, both posts and an available teammate on both sides of the pitch',()=>{
  for(const team of [0,1])for(const aspect of [16/9,1.33,1,.68,.45]){
    const g=game(team),p=g.players[g.ball.owner],mate=g.players[g.ball.owner+1]
    const camera=new PerspectiveCamera(aspect<1?65:50,aspect,.5,200)
    const dir=team?1:-1
    const check=(x,y,z)=>{
      const point=new Vector3(x,y,z).project(camera)
      assert.ok(Math.abs(point.x)<.92&&Math.abs(point.y)<.82,
        [team,aspect,x,y,z,point.toArray()].join(' '))
    }
    for(const side of [-1,1])for(const depth of [-3,0,4,7,9]){
      Object.assign(p,{x:side*5.82,z:depth*dir})
      Object.assign(mate,{x:-side*3.9,z:(depth+1)*dir})
      followFootball(camera,{},p,p.x,p.z,p.x,p.z,1/60,g)
      camera.updateMatrixWorld(true)
      for(const x of [-2.5,2.5])for(const y of [0,2.35])check(x,y,dir*9.5)
      for(const q of [p,mate])for(const y of [0,1.78])check(q.x,y,q.z)
    }
  }
})
