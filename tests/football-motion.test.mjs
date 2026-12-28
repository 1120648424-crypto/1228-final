import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt,ballPosition} from '../dist/court-world.mjs'
import {footballBall,footballFlight,footballDive,controlBall} from '../dist/football-motion.mjs'
import {perform} from '../dist/court-skills.mjs'
import {coach} from '../dist/court-cpu.mjs'

const match=()=>createCourt('football')
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
function advance(g,n,dt=.025){
  for(let i=0;i<n;i++)advanceCourt(g,dt)
}

function shoot(g,x=2,points=1){
  const p=g.players[0]
  p.x=0;p.z=-7
  const fl=footballFlight(g,p,{kind:'kick',from:0,to:-1,tx:x,tz:-9.5,ty:1.2,points})
  g.ball={owner:-1,flight:fl}
  Object.assign(p,{pose:'kick',started:g.time,until:g.time+.48})
  return fl
}

test('football dribbles touch the turf, open up at speed and brake on key-up',()=>{
  const g=match(),p=g.players[0]
  p.dz=-1;p.sprint=true
  let near=1,far=0,last=footballBall(g)
  for(let i=0;i<36;i++){
    advanceCourt(g,.025)
    const ball=ballPosition(g)
    assert.ok(gap(last,ball)<.25)
    assert.ok(ball.y>=.18&&ball.y<.22)
    near=Math.min(near,gap(p,ball))
    far=Math.max(far,gap(p,ball))
    last=ball
  }
  assert.ok(far-near>.35)
  assert.ok(p.beat>1.5)
  const release=p.z
  p.dz=0
  advance(g,8)
  assert.equal(p.vz,0)
  assert.ok(release-p.z<.32)
  assert.ok(p.plantAt>.85)
  const held=footballBall(g)
  advance(g,10)
  assert.deepEqual(held,footballBall(g))
})

test('football shoulder stops a charge, still permits a diagonal run past the defender',()=>{
  const g=match(),a=g.players[0],d=g.players[3]
  Object.assign(a,{x:0,z:1.5,dz:-1,sprint:true})
  Object.assign(d,{x:0,z:0})
  for(let i=0;i<40;i++){
    advanceCourt(g,.025)
    assert.ok(gap(a,d)>.688)
    assert.ok(gap(footballBall(g),d)>.39)
  }
  assert.ok(Math.abs(d.z)<.05)
  assert.ok(a.bodyLoad>.1&&a.bodyZ>0&&d.bodyZ<0)
  a.dx=1
  advance(g,24)
  assert.ok(a.x>1&&a.z<d.z)
  assert.ok(a.bodyLoad<.05)
})

test('football overlapping keeper and field player separate inside the posts',()=>{
  const g=match(),a=g.players[0],k=g.players[5]
  k.x=a.x=2.65;k.z=a.z=-9.5
  advance(g,8)
  assert.ok(gap(a,k)>.68)
  assert.ok(k.x<=2.65&&k.z>=-9.5)
  assert.ok(a.x<=5.9&&a.z>=-9.8)
})

test('football 20 and 40 Hz updates produce the same burst and controlled change of foot',()=>{
  const results=[]
  for(const dt of [.025,.05]){
    const g=match(),p=g.players[0]
    p.dx=-1;p.dz=-1
    assert.equal(perform(g,p,'skill'),true)
    const after=footballBall(g,p.until+.01)
    const finish=footballBall(g,p.until-.0001)
    assert.ok(gap(after,finish)<.005)
    advance(g,Math.round(.55/dt),dt)
    assert.equal(p.foot,-1)
    assert.ok(p.x< -2.55)
    assert.equal(perform(g,p,'dash'),true)
    advance(g,Math.round(.4/dt),dt)
    results.push({...p})
  }
  assert.ok(gap(...results)<.02)
})

test('football pass waits for the boot and arrives without teleporting to the receiver',()=>{
  const g=match(),[a,b]=g.players
  const start=footballBall(g)
  const fl=footballFlight(g,a,{kind:'pass',from:0,to:1,tx:b.x,tz:b.z})
  assert.ok(fl.duration>.32&&fl.duration<.4)
  Object.assign(a,{pose:'pass',started:0,until:.34})
  g.ball={owner:-1,flight:fl}
  assert.deepEqual(ballPosition(g),start)
  assert.ok(gap(footballBall(g,.10),a)<.53)
  assert.ok(gap(footballBall(g,.15),{x:0,z:3})<1.25)
  const release=footballBall(g,fl.contact)
  assert.ok(gap(release,fl)<1e-7)
  advance(g,15)
  assert.equal(g.ball.owner,1)
  assert.deepEqual(footballBall(g),b.catchPoint)
  assert.equal(g.ball.flight,null)
  advance(g,9)
  assert.equal(b.catchPoint,null)
  assert.ok(gap(b,footballBall(g))<.55)
  const at=footballBall(g)
  controlBall(g,g.players[3],at)
  assert.deepEqual(footballBall(g),at)
})

test('football keeper must be on the flight path, facing the right dive direction at contact',()=>{
  for(const [hand,started,save] of [[1,.35,true],[-1,.35,false],[1,.6,false]]){
    const g=match(),k=g.players[5]
    shoot(g)
    advance(g,Math.round(started/.025))
    k.dx=hand
    perform(g,k,'skill')
    assert.equal(footballDive(k,g.time),0)
    assert.ok(footballDive(k,g.time+.29)>.95)
    advance(g,18)
    assert.equal(g.ball.owner===5,save)
    assert.equal(g.score[0],save?0:1)
    if(save){
      assert.equal(perform(g,k,'pass'),true)
      assert.equal(g.ball.flight.kind,'pass')
    }
  }
})

test('football keeper angles are checked at keeper depth, not at the far post',()=>{
  for(const [x,save] of [[.57,true],[2,false]]){
    const g=match(),k=g.players[5]
    k.x=x;k.z=-7.55
    shoot(g)
    advance(g,32)
    assert.equal(g.ball.owner===5,save)
    assert.equal(g.score[0],save?0:1)
  }
})

test('football goals settle in the net, a miss gives a goal kick without moving everyone',()=>{
  for(const points of [0,1]){
    const g=match()
    shoot(g,points?2:3.4,points)
    advance(g,34)
    assert.equal(g.score[0],points)
    assert.equal(g.finish?.points,points)
    assert.ok(footballBall(g).z< -9.5)
    advance(g,37)
    assert.equal(g.finish,undefined)
    assert.equal(g.ball.owner,points?3:5)
    assert.equal(g.players[0].z,points?3:-7)
    assert.equal(g.players[0].pose,'idle')
  }
})

test('football AI supports on the far wing and screens the receiver instead of swarming',()=>{
  const g=match(),[a,b,,c,d,k]=g.players
  a.id='human'
  advance(g,90)
  a.receivedAt=g.time
  for(let i=0;i<18;i++){
    coach(g)
    advanceCourt(g,.05)
  }
  assert.ok(b.x>3.1&&b.z<1)
  assert.ok(c.x<0&&d.x>1.5)
  assert.ok(gap(c,d)>3)
  assert.ok(k.x<0&&k.z< -8)
  assert.equal(a.dx,0)
  assert.equal(a.dz,0)
})

test('football AI works around a stationary shield, then tackles the exposed ball',t=>{
  t.mock.method(Math,'random',()=>0)
  const g=match(),a=g.players[0],defender=g.players[3]
  Object.assign(a,{id:'human',faceX:.44,faceZ:.898,receivedAt:2.25})
  g.time=2.25
  for(let i=0;i<110&&g.ball.owner===a.slot;i++){
    coach(g)
    advanceCourt(g,.05)
  }
  assert.equal(g.ball.owner,defender.slot)
  assert.ok(gap(a,defender)>.68)
  assert.equal(defender.pose,'steal')
})

test('football AI releases a forward pass to a human teammate in space',()=>{
  const g=match(),mate=g.players[1]
  g.time=3
  mate.id='human'
  mate.z=.5
  coach(g)
  assert.equal(g.ball.flight?.kind,'pass')
  assert.equal(g.ball.flight.to,mate.slot)
  assert.equal(mate.dx,0)
  assert.equal(mate.dz,0)
})

test('football keeper possession allows both space and pass to distribute immediately',()=>{
  for(const cmd of ['shoot','pass']){
    const g=match(),k=g.players[2]
    g.ball.owner=k.slot
    k.cool=1
    const held=footballBall(g)
    assert.ok(Math.abs(held.y-1.02)<1e-8)
    assert.equal(perform(g,k,cmd,100),true)
    assert.deepEqual(footballBall(g),held)
    const fl=g.ball.flight
    assert.equal(fl.kind,'pass')
    assert.equal(fl.from,k.slot)
    assert.ok(footballBall(g,fl.contact).y>1)
    advance(g,Math.ceil(fl.duration/.025))
    assert.equal(g.ball.owner,fl.to)
  }
})

test('football full games produce shots, saves and scores by both teams',t=>{
  let seed=719
  t.mock.method(Math,'random',()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  })
  const g=match(),goals=[0,0]
  let saves=0,wins=0,passes=0,cuts=0,tackles=0
  const lastCut=new Map()
  for(let i=0;i<3600;i++){
    coach(g)
    for(const p of g.players){
      if(p.started!==g.time||p.role==='keeper')continue
      if(p.pose==='cross'){
        lastCut.set(p.slot,g.time)
        cuts++
      }
      if(p.pose==='steal'&&g.ball.owner===p.slot)tackles++
      if(p.pose==='pass'){
        passes++
        assert.ok(g.time-(lastCut.get(p.slot)??-10)>.8,'let the player carry through the cut')
      }
    }
    const kick=g.ball.flight?.kind==='kick'
    const reset=g.reset>0
    advanceCourt(g,.05)
    if(kick&&g.ball.owner>=0&&!g.finish&&g.players[g.ball.owner].role==='keeper')saves++
    if(!reset&&g.finish?.points){
      goals[g.players[g.finish.from].team]++
      if(g.winner!=null)wins++
    }
    const ball=footballBall(g)
    assert.ok([ball.x,ball.y,ball.z].every(Number.isFinite))
    assert.equal(g.ball.owner===-1,!!g.ball.flight)
    for(const p of g.players){
      assert.ok(Math.abs(p.x)<=5.9&&Math.abs(p.z)<=9.8)
      if(p.role==='keeper')assert.ok(Math.abs(p.x)<=2.65&&Math.abs(p.z)>=6.5)
    }
  }
  assert.ok(goals[0]>0&&goals[1]>0)
  assert.ok(saves>0&&wins>0)
  assert.ok(passes>0&&cuts>0&&tackles>0)
})
