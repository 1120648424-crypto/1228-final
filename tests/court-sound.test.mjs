import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createCourtSound} from '../dist/court-sound.js'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'

function setup(t,options={}){
  const original={window:globalThis.window,document:globalThis.document}
  const button=new EventTarget(),doc=new EventTarget()
  button.getAttribute=name=>name==='aria-pressed'?String(!!button.muted):null
  doc.getElementById=id=>id==='mute'?button:null
  doc.hidden=false
  const contexts=[],sources=[],buffers=[]
  class Audio {
    constructor(){
      if(options.blocked)throw Error('Audio denied')
      this.sampleRate=48000;this.destination={}
      this.closed=0;this.state=options.suspended?'suspended':'running'
      contexts.push(this)
    }
    createBuffer(channels,n,rate){
      assert.equal(channels,1);assert.equal(rate,this.sampleRate)
      const pcm=new Float32Array(n)
      const buffer={getChannelData:()=>pcm,duration:n/rate}
      buffers.push(buffer)
      return buffer
    }
    createBufferSource(){
      return {playbackRate:{value:1},connect(node){this.gain=node},
        disconnect(){this.disconnected=true},start(){sources.push(this)},stop(){this.stopped=true}}
    }
    createGain(){return {gain:{value:0},connect(){},disconnect(){this.disconnected=true}}}
    resume(){return Promise.reject(Error('Browser suspended audio'))}
    close(){this.closed++;this.state='closed';return Promise.resolve()}
  }
  globalThis.window=options.absent?{}:{AudioContext:Audio}
  globalThis.document=doc
  const sound=createCourtSound()
  t.after(()=>{
    sound.dispose()
    for(const [key,value] of Object.entries(original)){
      if(value===undefined)delete globalThis[key]
      else globalThis[key]=value
    }
  })
  const players=[{slot:0,id:'a',x:0,z:0,team:0,role:'field'},
    {slot:1,id:'b',x:0,z:8,team:1,role:'keeper'}]
  const g={players,time:0,sport:options.sport??'basketball',ball:{owner:0,flight:null}}
  const step=(time,me=players[0])=>{g.time=time;sound.update(g,me)}
  return {sound,g,step,button,doc,contexts,sources,buffers}
}

function checkPcm(buffers){
  const durations=new Set()
  for(const b of buffers){
    durations.add(b.duration)
    const data=b.getChannelData(0)
    assert.ok(b.duration>.07&&b.duration<.3)
    assert.ok(Math.abs(data[0])<1e-7&&Math.abs(data.at(-1))<1e-7)
    let peak=0,sum=0
    for(const v of data){
      assert.ok(Number.isFinite(v));peak=Math.max(peak,Math.abs(v));sum+=v*v
    }
    assert.ok(peak>.93&&peak<=1.00001)
    assert.ok(Math.sqrt(sum/data.length)>.03)
  }
  assert.equal(durations.size,buffers.length)
}

test('floor, bounce pass, missed rim, dunk and swish use real contact, not shot launch',t=>{
  const {g,step,sound,sources,buffers}=setup(t)
  sound.start()
  const p=g.players[0]
  p.beat=.96;step(0)
  p.beat=1.03;step(.05)
  const count=n=>assert.equal(sources.length,n)
  count(1)
  p.beat=1.9;step(.42)
  p.beat=2.02;p.vx=4;step(.48,'a')
  count(2)
  assert.ok(sources[1].gain.gain.value>sources[0].gain.gain.value)
  assert.equal(sources[1].buffer,sources[0].buffer)
  p.gather=true;p.beat=2.98;step(.56)
  p.beat=3.01;step(.60);count(2)
  g.ball.owner=-1
  const fl=g.ball.flight={kind:'pass',passType:'bounce',from:0,start:1,windup:.08,duration:.38}
  step(1.24);count(2)
  step(1.26);count(3)
  assert.equal(sources[2].buffer,sources[0].buffer)
  Object.assign(fl,{kind:'shot',passType:null,start:2,duration:.72,points:0})
  step(2.69);count(3)
  Object.assign(fl,{kind:'rebound',start:2.72,lift:3.62})
  step(2.74);count(4)
  for(let i=0;i<16;i++)sound.update(structuredClone(g),'a')
  count(4)
  g.ball.flight={kind:'dunk',points:2,start:3,duration:.87,from:0}
  step(3.52);count(4)
  step(3.56);count(5)
  g.finish=g.ball.flight;g.ball.flight=null
  step(3.89);count(5)
  g.finish={kind:'shot',points:3,from:0,start:4,duration:.85}
  step(4.87);step(4.88);count(6)
  assert.equal(buffers.length,4)
  checkPcm(buffers)
  assert.ok(sources[0].stopped)
})

test('shoe impact, keeper catch and goal net are distinct; loose balls, hand throws and misses stay quiet',t=>{
  const {g,step,sound,sources,buffers}=setup(t,{sport:'football'})
  const count=n=>assert.equal(sources.length,n)
  sound.start()
  g.ball.owner=-1
  const pass=g.ball.flight={kind:'pass',from:0,start:1,contact:.115}
  step(1.11);count(0)
  step(1.12);step(1.13);count(1)
  pass.loose=true;pass.start=1.4;step(1.52)
  g.ball.flight={kind:'pass',y:1.1,from:1,start:2,contact:.115}
  step(2.13);count(1)
  const kick=g.ball.flight={kind:'kick',power:94,points:1,start:3,contact:.17,from:0,duration:.83}
  step(3.17);count(2)
  assert.ok(sources[1].gain.gain.value>sources[0].gain.gain.value)
  g.ball.flight=null;g.ball.owner=1;g.players[1].receivedAt=3.72
  step(3.72,1);step(3.73,1);count(3)
  g.ball.owner=-1;g.ball.flight={...kick,start:4,points:0}
  step(4.18)
  g.finish=g.ball.flight;g.ball.flight=null;g.ball.owner=1;g.reset=.75
  step(4.84);step(4.95);count(4)
  g.reset=0;g.finish=null;g.ball.owner=-1
  g.ball.flight={...kick,start:5,z:0,tz:-9.5,tx:.3,ty:1.2}
  step(5.19);count(5)
  g.finish=g.ball.flight;g.ball.flight=null;g.reset=1.7
  step(5.83);count(5)
  step(5.91);step(5.94);count(6)
  assert.equal(buffers.length,3)
  checkPcm(buffers)
})

test('no playback before consent, while muted, or while hidden; dispose releases voices and allows another game',t=>{
  const {sound,g,step,button,doc,contexts,sources}=setup(t)
  const ring=at=>{g.ball.flight={kind:'rebound',from:0,start:at};step(at)}
  ring(.5)
  button.muted=true;sound.start();ring(1)
  assert.equal(contexts.length,0)
  button.muted=false;button.dispatchEvent(new Event('click'))
  step(1.02);assert.equal(sources.length,0)
  ring(2);assert.equal(sources.length,1)
  button.muted=true;button.dispatchEvent(new Event('click'))
  assert.ok(sources[0].stopped&&sources[0].disconnected&&sources[0].gain.disconnected)
  ring(3)
  button.muted=false;button.dispatchEvent(new Event('click'))
  step(3.08);ring(4)
  doc.hidden=true;doc.dispatchEvent(new Event('visibilitychange'))
  assert.ok(sources[1].stopped);ring(5)
  doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'))
  step(5.03);step(5.09)
  assert.equal(sources.length,2)
  ring(6)
  sources.at(-1).onended()
  assert.ok(sources.at(-1).disconnected)
  sound.dispose();sound.dispose()
  doc.dispatchEvent(new Event('visibilitychange'))
  button.dispatchEvent(new Event('click'))
  ring(7)
  assert.equal(contexts.length,1)
  assert.equal(contexts[0].closed,1)
  sound.start();sound.start();ring(1)
  assert.equal(contexts.length,2);assert.equal(sources.length,4)
  sound.dispose()
  assert.equal(contexts[1].closed,1)
  assert.ok(sources.every(s=>s.disconnected&&s.gain.disconnected))
})

for(const reason of ['absent','blocked','suspended'])test('optional audio is safe when '+reason,t=>{
  const {sound,g,step,sources}=setup(t,{[reason]:true})
  sound.start()
  g.ball.flight={kind:'rebound',start:2}
  step(2)
  assert.equal(sources.length,0)
})


test('live 20 Hz court snapshots yield one effect per contact and score, even with repeated HUD frames',t=>{
  const {sound,sources}=setup(t)
  const shoot=(sport,power,pose,expectedScore,contacts)=>{
    const g=createCourt(sport),p=g.players[0]
    Object.assign(p,pose,{id:'self'})
    const first=sources.length
    sound.start()
    sound.update(g,'self')
    assert.ok(perform(g,p,'shoot',power))
    const fl=g.ball.flight
    const end=fl.duration+.23
    while(g.time<end){
      advanceCourt(g,.05)
      const snapshot=structuredClone(g)
      for(let frame=0;frame<3;frame++)sound.update(snapshot,'self')
      if(g.time<(fl.contact??(fl.kind==='dunk'?.45:fl.duration))){
        assert.equal(sources.length,first)
      }
    }
    assert.equal(g.score[0],expectedScore)
    assert.equal(sources.length-first,contacts,g.notice)
    sound.dispose()
    return sources.slice(first).map(s=>s.buffer.duration)
  }
  const [swish]=shoot('basketball',100,{},3,1)
  const [rim]=shoot('basketball',50,{},0,1)
  const [dunk]=shoot('basketball',100,{x:0,z:-6.4,sprint:true},2,1)
  const [kick,save]=shoot('football',100,{dx:0},0,2)
  const [strike,net]=shoot('football',100,{dx:.95},1,2)
  const [miss]=shoot('football',14,{dx:0},0,1)
  assert.equal(strike,kick)
  assert.equal(miss,kick)
  assert.equal(new Set([swish,rim,dunk]).size,3)
  assert.equal(new Set([kick,save,net]).size,3)
})
