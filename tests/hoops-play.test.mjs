import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt,ballPosition} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {coach} from '../dist/court-cpu.mjs'
import {RIM_Z,HALF_LIMIT,receiveBall} from '../dist/hoops-half.mjs'
import {passBall,releaseTime,rimBounce,reboundPosition,finishMotion,jumpArc,layupBall} from '../dist/hoops-air.mjs'

function setup(){
  const g=createCourt('basketball')
  const [p,mate,guard,wing]=g.players
  for(const q of g.players)Object.assign(q,{id:'p'+q.slot,simple:true})
  g.time=3
  const tick=n=>{for(let i=0;i<n;i++)advanceCourt(g,.025)}
  return {g,p,mate,guard,wing,tick}
}

test('either side can catch, plant and shoot before the defence recovers',()=>{
  for(const team of [0,1])for(const manual of [false,true]){
    const {g,tick}=setup()
    const [p,mate]=g.players.filter(q=>q.team===team)
    for(const rival of g.players.filter(q=>q.team!==team))rival.z=-6.3
    g.ball.owner=p.slot
    Object.assign(p,{x:1,z:-2.3})
    Object.assign(mate,{x:4.25,z:-2.5})
    const now=g.time
    assert.ok(perform(g,p,'pass'))
    const pass=g.ball.flight
    assert.equal(pass.passType,'chest')
    assert.ok(releaseTime(pass)>0&&releaseTime(pass)<pass.duration)
    tick(16)
    assert.equal(g.ball.owner,mate.slot)
    assert.ok(mate.receivedAt-now<.35)
    if(manual){mate.gatherAt=g.time;mate.gather=true;tick(38)}
    assert.ok(perform(g,mate,'shoot',manual?100:1,!manual))
    const f=g.ball.flight
    assert.equal(f.kind,'shot')
    assert.equal(f.play,'catch')
    assert.equal(f.assist,p.slot)
    assert.equal(mate.release.quick,!manual)
    assert.ok(releaseTime(f)<releaseTime({kind:'shot',auto:!manual}))
    if(manual)assert.equal(f.points,3)
  }
})

test('a dribble ends catch-and-shoot timing, a new possession cancels the assist',()=>{
  const {g,p,mate,guard,tick}=setup()
  assert.ok(perform(g,p,'pass'))
  tick(44)
  assert.ok(perform(g,mate,'shoot',100))
  assert.equal(g.ball.flight.play,undefined)
  assert.equal(g.ball.flight.assist,0)
  g.ball.flight=null
  receiveBall(g,guard,mate.team)
  mate.x=5.6
  receiveBall(g,mate,guard.team)
  tick(28)
  assert.ok(perform(g,mate,'shoot',100))
  assert.equal(g.ball.flight.assist,undefined)
})

test('a bounce pass actually hits the floor once, with a smaller interception radius there',()=>{
  for(const offset of [.51,.95]){
    const {g,p,mate,guard}=setup()
    Object.assign(p,{x:-3,z:-3})
    Object.assign(mate,{x:3,z:-3})
    Object.assign(guard,{x:.4,z:-3})
    perform(g,p,'pass')
    const f=g.ball.flight
    assert.equal(f.passType,'bounce')
    const a={x:-2.52,y:1.31,z:-3},b={x:2.52,y:1.21,z:-3}
    const y=u=>passBall(f,a,b,u).y
    assert.equal(y(0),a.y)
    assert.equal(y(1),b.y)
    assert.ok(y(.56)>y(.57)&&y(.58)>y(.57))
    assert.ok(Math.abs(y(.57)-.144)<1e-6)
    g.time+=releaseTime(f)+.57*(f.duration-releaseTime(f))
    const at=ballPosition(g)
    assert.ok(Math.abs(at.y-y(.57))<1e-7)
    Object.assign(guard,{x:at.x,z:at.z-offset})
    perform(g,guard,'skill')
    assert.equal(g.ball.owner,offset<.76?guard.slot:-1)
  }
})

test('a human cut earns a return pass on an open lane without taking control of another human',()=>{
  const {g,p,mate,guard,wing,tick}=setup()
  Object.assign(p,{id:'',simple:false,x:-3,z:-2,receivedAt:2.51,touch:{kind:'pass',from:1}})
  Object.assign(mate,{x:1,z:-5.9,vz:-2.8,dz:-1})
  Object.assign(guard,{x:-4,z:-5.2})
  Object.assign(wing,{x:4.5,z:-4.8})
  coach(g)
  assert.equal(g.ball.flight.passType,'lead')
  assert.equal(g.ball.flight.to,mate.slot)
  tick(16)
  assert.ok(perform(g,mate,'shoot',100))
  assert.equal(g.ball.flight.play,'cut')
  assert.equal(g.ball.flight.assist,p.slot)
  const other=setup()
  assert.equal(perform(other.g,other.mate,'pass'),false)
  assert.equal(other.g.ball.owner,0)
})

test('flank misses touch the iron before a mirrored carom, longer shots carry further',()=>{
  const landings=[]
  for(const side of [-1,1])for(const z of [-6.6,-1.1]){
    const {g,p,tick}=setup()
    Object.assign(p,{x:side*1.18,z})
    perform(g,p,'shoot',43)
    const f=g.ball.flight
    assert.equal(f.points,0)
    assert.ok(Math.abs(Math.hypot(f.tx,f.tz-RIM_Z)-.31)<1e-8)
    assert.ok(Math.abs(f.ty-3.05-.144-.023)<1e-7)
    tick(Math.ceil(f.duration/.025))
    const board=g.ball.flight
    assert.equal(board.kind,'rebound')
    assert.deepEqual(reboundPosition(board,board.start),{x:f.tx,z:f.tz,y:f.ty})
    assert.ok(reboundPosition(board,board.start+.14).y>board.y+.12)
    assert.equal(Math.sign(board.tx),-side)
    landings.push(board.tx)
  }
  assert.ok(landings[1]>landings[0])
  assert.equal(landings[1],-landings[3])
})

test('a shaded drive becomes a high floater while a clear lane still permits a dunk',()=>{
  for(const blocked of [false,true]){
    const {g,p,guard}=setup()
    Object.assign(p,{x:.06,z:-6.15,sprint:true,vz:-3.5})
    Object.assign(guard,{x:blocked?.05:3,z:-7.17,brace:true})
    assert.ok(perform(g,p,'shoot',100))
    const f=g.ball.flight
    if(!blocked){assert.equal(f.kind,'dunk');continue}
    assert.equal(f.kind,'layup')
    assert.equal(f.play,'floater')
    assert.ok(releaseTime(f)<releaseTime({kind:'layup'}))
    const ball=layupBall(f,{x:.05,y:2.64,z:-6.81},.53)
    assert.ok(ball.y>3.6&&ball.z>RIM_Z)
    assert.equal(f.points,2)
  }
})

test('tip-ins continue the original jump, a later putback lands before the next take-off',t=>{
  t.mock.method(Math,'random',()=>0)
  for(const late of [false,true]){
    const {g,p,tick}=setup()
    Object.assign(p,{x:-1.03,z:-7.68})
    g.ball.owner=-1
    rimBounce(g,{from:1,tx:-.31,tz:RIM_Z})
    assert.ok(perform(g,p,'jump'))
    tick(late?20:15)
    assert.equal(g.ball.owner,p.slot)
    const height=jumpArc((g.time-p.started)/(p.until-p.started))*.8
    assert.ok(perform(g,p,'shoot',1,true))
    const f=g.ball.flight
    assert.equal(f.play,'putback')
    assert.equal(!!f.tip,!late)
    assert.ok(Math.abs(finishMotion('layup',0,f).jump-height)<1e-8)
    if(late){
      assert.ok(f.settle>0)
      assert.ok(finishMotion('layup',f.settle/f.duration,f).jump<1e-8)
    }else assert.ok(releaseTime(f)<.16)
    tick(32)
    assert.deepEqual(g.score,[2,0])
  }
})

test('CPU teammates can take an offensive rebound in flight using the same jump as the player',t=>{
  t.mock.method(Math,'random',()=>0)
  const {g,mate,tick}=setup()
  Object.assign(mate,{x:-1.03,z:-7.68,id:'',simple:false})
  g.ball.owner=-1
  rimBounce(g,{from:0,tx:-.31,tz:RIM_Z})
  for(let n=0;n<24&&g.ball.owner===-1;n++){
    if(n%2===0)coach(g)
    tick(1)
  }
  assert.equal(g.ball.owner,mate.slot)
  assert.equal(mate.pose,'rebound')
  assert.equal(mate.touch.kind,'board')
  assert.equal(g.clearTeam,null)
})

test('E follows the intended shoulder and Q can make space even on the centre line',()=>{
  for(const side of [-1,1]){
    const {g,p,tick}=setup()
    Object.assign(p,{x:0,z:HALF_LIMIT,dx:side})
    assert.ok(perform(g,p,'wrap'))
    assert.equal(p.pose,side===1?'cross':'wrap')
    tick(21)
    assert.ok(p.x*side>.72)
    const old=p.x
    assert.ok(perform(g,p,'step'))
    tick(19)
    assert.ok((p.x-old)*side>1.15)
    assert.ok(p.z<=HALF_LIMIT)
    p.energy=1
    assert.equal(perform(g,p,'pump'),false)
  }
})

test('a pass meets a moving cutter on a straight lead and still settles at the hands',()=>{
  const {g,p,mate}=setup()
  Object.assign(mate,{x:2,z:-3.7,vx:-1,vz:-3})
  perform(g,p,'pass')
  const f=g.ball.flight
  const start={x:p.x,y:1.31,z:p.z}
  const at=u=>({x:mate.x+mate.vx*u*(f.duration-f.windup),y:1.21,z:mate.z+mate.vz*u*(f.duration-f.windup)})
  assert.equal(f.cut,true)
  const halfway=passBall(f,start,at(.5),.5)
  for(const axis of ['x','z']){
    assert.ok(Math.abs(halfway[axis]-(start[axis]+at(1)[axis])/2)<1e-8)
    assert.ok(Math.abs(passBall(f,start,at(1),1)[axis]-at(1)[axis])<1e-8)
  }
})

test('a pass consumes the possession clock, but a buzzer-beater can still score',()=>{
  for(const cmd of ['pass','shoot']){
    const {g,p,tick}=setup()
    g.clock=.075
    perform(g,p,cmd,100)
    tick(3)
    if(cmd==='pass'){
      assert.equal(g.ball.flight,null)
      assert.equal(g.ball.owner,2)
      assert.equal(g.clock,24)
      assert.match(g.notice,/超时/)
      tick(17)
      assert.equal(g.ball.owner,2)
    }else{
      assert.equal(g.ball.flight.kind,'shot')
      tick(44)
      assert.deepEqual(g.score,[3,0])
    }
  }
})

test('late pass interception cancels the old deadline and cannot complete a second time',()=>{
  const {g,p,mate,guard,tick}=setup()
  Object.assign(p,{x:-2.5,z:-4})
  Object.assign(mate,{x:2.5,z:-4})
  Object.assign(guard,{x:0,z:-6.3})
  g.clock=.175
  assert.ok(perform(g,p,'pass'))
  tick(6)
  assert.ok(Math.abs(g.clock-.025)<1e-8)
  const ball=ballPosition(g)
  Object.assign(guard,{x:ball.x,z:ball.z-.38})
  assert.ok(perform(g,guard,'skill'))
  assert.match(g.notice,/拦截/)
  assert.equal(g.ball.owner,guard.slot)
  assert.equal(g.ball.flight,null)
  assert.equal(g.clock,24)
  assert.equal(g.clearTeam,guard.team)
  assert.equal(guard.touch,null)
  tick(20)
  assert.equal(g.ball.owner,guard.slot)
  assert.equal(mate.receivedAt,undefined)
  assert.ok(Math.abs(g.clock-23.5)<1e-8)
})

test('receiving on the last tick times out, one tick earlier leaves time to shoot',()=>{
  for(const remaining of [0,1]){
    const {g,p,mate,tick}=setup()
    perform(g,p,'pass')
    const ticks=Math.ceil(g.ball.flight.duration/.025)
    g.clock=(ticks+remaining)*.025
    tick(ticks)
    assert.equal(g.ball.flight,null)
    if(!remaining){
      assert.equal(g.ball.owner,2)
      assert.equal(g.clock,24)
      assert.match(g.notice,/超时/)
    }else{
      assert.equal(g.ball.owner,mate.slot)
      assert.ok(Math.abs(g.clock-.025)<1e-8)
      assert.ok(perform(g,mate,'shoot',100))
      tick(45)
      assert.equal(g.score[0],3)
    }
  }
})
