import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {resolveBodies,coverage} from '../dist/hoops-contact.mjs'
import {courtAction} from '../court-session.mjs'
import {coach} from '../dist/court-cpu.mjs'
import {follow} from '../dist/hoops-camera.js'
import {PerspectiveCamera,Vector3} from '../dist/vendor/three.js'

test('braced player holds the lane, tangent velocity survives a collision',()=>{
  function impact(brace){
    const g=createCourt('basketball'),a=g.players[0],b=g.players[2]
    Object.assign(a,{x:0,z:-4.32,vx:1.4,vz:-4})
    Object.assign(b,{x:0,z:-5,brace})
    resolveBodies(g,.025)
    assert.equal(a.vx,1.4)
    assert.ok(a.bodyLoad>.6&&b.bodyLoad>.6)
    assert.ok(a.z-b.z>=.769)
    return b.vz
  }
  assert.ok(Math.abs(impact(true))<Math.abs(impact(false)))
})

test('a close approach brakes normal speed without moving the defender or trapping a sidestep',()=>{
  for(const side of [-1,1]){
    const g=createCourt('basketball'),[runner,,guard]=g.players
    Object.assign(runner,{x:0,z:-4.10,vx:side*2,vz:-4})
    Object.assign(guard,{x:0,z:-5,brace:true,pad:.09})
    resolveBodies(g,.025)
    assert.ok(runner.vz>-4 && runner.vz<-2.7)
    assert.equal(runner.vx,side*2)
    assert.equal(guard.vz,0)
    assert.equal(runner.bodyImpact,0)
    assert.ok(runner.bodySlide*side>0)
    // Now reverse out of the lane. Never pull the two bodies back together.
    runner.vz=2
    resolveBodies(g,.025)
    assert.equal(runner.vz,2)
    assert.equal(guard.vz,0)
  }
})

test('a planted shoulder on the baseline resists a direct drive just like a central stop',()=>{
  function baseline(brace){
    const g=createCourt('basketball'),[a,,b]=g.players
    Object.assign(a,{x:2.72,z:-8.3,vx:-4,vz:1.3})
    Object.assign(b,{x:2,z:-8.3,brace})
    resolveBodies(g,.025)
    assert.equal(a.vz,1.3)
    assert.equal(b.vz,0)
    assert.ok(a.bodyImpact>.8 && a.bodyImpact===b.bodyImpact)
    assert.ok(a.vx-b.vx>0 && a.vx-b.vx<.5,'only a small separating impulse')
    return Math.abs(b.vx)
  }
  assert.ok(baseline(true)<baseline(false)*.65)
})

test('the CPU holds the middle through one impact and a diagonal cut frees either shoulder',()=>{
  for(const dir of [-1,0,1]){
    const g=createCourt('basketball'),[a,,b]=g.players
    g.time=3
    Object.assign(a,{id:'me',simple:true,x:0,z:-1,vz:-4.6,dz:-1,sprint:true,runTime:.8})
    Object.assign(b,{x:0,z:-3})
    let impact=0,slide=0
    for(let i=0;i<64;i++){
      if(i===24)a.dx=dir
      // Isolate body defence from the CPU's random steal attempts.
      a.receivedAt=g.time
      if(i%2===0)coach(g)
      advanceCourt(g,.025)
      assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>.82)
      impact=Math.max(impact,a.bodyImpact)
      slide=Math.max(slide,a.bodySlide*dir)
      if(i===23){
        assert.ok(impact>.4 && a.bodyImpact===0)
        assert.ok(Math.abs(a.vz)<.25)
      }
    }
    if(!dir){
      assert.ok(Math.abs(b.z+3)<.5 && Math.abs(a.x)<.05)
      assert.ok(a.bodyLoad>.2 && a.bodyImpact===0)
    }else{
      assert.ok(slide>.35 && a.x*dir>2.3)
      assert.ok(a.z<b.z && a.bodyLoad<.05)
    }
  }
})

test('a four-player pileup at each corner separates on the first tick',()=>{
  for(const x of [-5.83,5.83])for(const z of [-9.73,-.18]){
    const g=createCourt('basketball')
    for(const p of g.players)Object.assign(p,{x,z,brace:true,dx:Math.sign(x),dz:z<-5?-1:1})
    for(let tick=0;tick<32;tick++){
      advanceCourt(g,.025)
      for(const p of g.players){
        assert.ok(Math.abs(p.x)<=5.83 && p.z>=-9.73 && p.z<=-.18)
        for(const q of g.players)if(q.slot>p.slot){
          const gap=p.team===q.team?.65:.77+Math.max(p.pad,q.pad)
          assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>gap-.002)
        }
      }
    }
  }
})

test('coincident bodies and corner contacts stay in bounds, even on flight ticks',()=>{
  const g=createCourt('basketball')
  perform(g,g.players[0],'shoot',70)
  for(const p of g.players)Object.assign(p,{x:5.83,z:-.18,dx:1,dz:1})
  for(let j=0;j<10;j++)advanceCourt(g,.025)
  for(const p of g.players){
    assert.ok(Math.abs(p.x)<=5.83&&Math.abs(p.z)<=9.73)
    for(const q of g.players)if(q!==p)
      assert.ok(Math.hypot(p.x-q.x,p.z-q.z)>.59)
  }
})

test('protecting a dribble denies the far hand, but cannot force a dunk through the chest',()=>{
  const g=createCourt('basketball'),p=g.players[0],q=g.players[2]
  Object.assign(p,{x:0,z:-6.7,brace:true})
  Object.assign(q,{x:0,z:-7.65,brace:true})
  perform(g,q,'skill')
  assert.equal(g.ball.owner,p.slot)
  assert.ok(coverage(g,p).lane>.78)
  perform(g,p,'finish')
  assert.equal(g.ball.flight.kind,'layup')
  assert.doesNotMatch(g.notice,/偏早/)
})

test('wrap changes hands, same-side fake keeps the ball, no stamina spam',()=>{
  const g=createCourt('basketball'),p=g.players[0]
  p.dx=1
  perform(g,p,'skill')
  assert.equal(p.hand,p.fromHand)
  for(let i=0;i<20;i++)advanceCourt(g,.025)
  assert.ok(perform(g,p,'wrap'))
  assert.equal(p.hand,-p.fromHand)
  for(let i=0;i<22;i++)advanceCourt(g,.025)
  p.energy=0
  assert.equal(perform(g,p,'skill'),false)
  assert.equal(perform(g,p,'wrap'),false)
})

test('the live session buffers aim, ignores duplicates and does not turn an old shot into a block',async()=>{
  const frames=[]
  const member={player:{id:'player1',name:'guard'},response:{write(s){
    frames.push(JSON.parse(s.split('data: ')[1]).court)
  }}}
  const room={members:new Map([[1,member]])}
  const send=(cmd,fields={})=>courtAction(room,member,new URLSearchParams({sport:'basketball',cmd,dx:0,dz:0,...fields}))
  // Parallel test runs can starve the session's 20 Hz timer for hundreds of
  // milliseconds, which makes INPUT_TIMEOUT drop a queued action. Ping input
  // while waiting so the queue survives, and tell a slow machine apart from
  // a dead frame stream: fail on a 2.5 s frame stall, not on a fixed budget.
  let inputSeq=3
  const wait=async(check)=>{
    const start=Date.now()
    let seen=frames.length,moving=start,pinged=start
    for(;;){
      if(frames.some(check))return
      const now=Date.now()
      if(now-start>15000)assert.fail('no expected frame within 15s')
      if(frames.length!==seen){seen=frames.length;moving=now}
      if(now-moving>2500)assert.fail('frame stream stalled')
      if(now-pinged>200){pinged=now;send('input',{n:++inputSeq})}
      await new Promise(r=>setTimeout(r,15))
    }
  }
  try{
    assert.equal(send('join',{team:0,role:'field'}),204)
    assert.equal(send('skill',{n:1,owner:0}),204)
    await wait(g=>g.time>=.1)
    assert.equal(send('dash',{n:2,dx:1,owner:0}),204)
    send('input',{n:++inputSeq})
    await wait(g=>g.players[0].pose==='dash')
    const a=frames.at(-1).players[0]
    assert.equal(a.cutX,1)
    assert.equal(a.dx,0)
    assert.equal(send('dash',{n:2,dx:-1,owner:0}),204)
    await wait(g=>g.time>.75)
    send('pass',{n:4,owner:0})
    await wait(g=>g.ball.owner===1)
    send('shoot',{n:5,owner:0,power:70})
    const t=frames.at(-1).time
    await wait(g=>g.time>t+.1)
    assert.notEqual(frames.at(-1).players[0].pose,'block')
    assert.equal(frames.at(-1).ball.owner,1)
  }finally{send('leave')}
})

test('both teams, baseline, corners, zoom and portrait keep the player and attacking rim in frame',()=>{
  for(const aspect of [16/9,1.25,.56])for(const team of [0,1])for(const zoom of [-3,0,3]){
    const g=createCourt('basketball'),p=g.players[team*2]
    g.ball.owner=p.slot
    const camera=new PerspectiveCamera(aspect<1?65:50,aspect,.5,200)
    for(const x of [-5.8,0,5.8])for(const z of [-9.6,-4.4,-.2]){
      const rig={}
      p.x=x;p.z=z
      follow(camera,rig,p,x,z,x,z,g,.016,false,zoom)
      for(const pos of [[x,0,z],[x,2,z],[0,3.86,-8.3]]){
        const v=new Vector3(...pos).project(camera)
        assert.ok(Math.abs(v.x)<.9&&Math.abs(v.y)<.91&&Math.abs(v.z)<1)
      }
    }
  }
})
