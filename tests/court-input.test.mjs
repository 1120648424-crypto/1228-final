// court-input.test.mjs

import{test}from'node:test'
import assert from'node:assert/strict'
import{attachControls}from'../dist/court-input.js'

function setup(){
const listeners={}
globalThis.document={addEventListener(t,fn,opts){(listeners[t]??=[]).push(fn);const signal=opts.signal;signal.addEventListener('abort',()=>{this.removeEventListener(t,fn)})},removeEventListener(t,fn){const a=listeners[t];if(a){const i=a.indexOf(fn);if(i>=0)a.splice(i,1)}}}
globalThis.window={addEventListener(t,fn){(listeners['w:'+t]??=[]).push(fn)}}
globalThis.performance={now:()=>Date.now()}
let rafCb=null
globalThis.requestAnimationFrame=cb=>{rafCb=cb;return 1}
globalThis.cancelAnimationFrame=()=>{}
const styleObj={setProperty(){}}
const gaugeEl={hidden:true,style:styleObj,dataset:{}}
const stickEl={addEventListener(){},querySelector:()=>null,getBoundingClientRect:()=>({left:0,top:0,width:70,height:70}),setPointerCapture(){}}
const btns=['shoot','pass','skill','dash','jump'].map(m=>Object.assign(new EventTarget(),{dataset:{move:m},textContent:'',setPointerCapture(){}}))
const keysEl={textContent:''}
const dialog={querySelector(sel){if(sel==='#courtGauge')return gaugeEl;if(sel==='#courtStick')return stickEl;return null},querySelectorAll(sel){if(sel==='button[data-move]')return btns;return[]}}
function key(k,type='keydown'){for(const fn of(listeners[type]||[]))fn({key:k,repeat:false,preventDefault(){}})}
return{dialog,key,listeners,btns,gaugeEl,getRaf:()=>rafCb}
}

import {createCourt} from '../dist/court-world.mjs'
function makeGame(sport='basketball') {
  const g=createCourt(sport)
  g.players[0].id='me'
  return g
}

test('w sends dz negative for blue team',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m))
s.key('w')
const inp=sent.filter(m=>m.cmd==='input')
assert.ok(inp.length>0)
assert.ok(inp.some(m=>m.dz<0),'w should produce negative dz for team 0')}
finally{detach&&detach()}
})

test('shift sprint is string 1',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m))
s.key('shift')
s.key('w')
const inp=sent.filter(m=>m.cmd==='input')
assert.ok(inp.some(m=>m.sprint==='1'),'shift should set sprint to string 1')}
finally{detach&&detach()}
})

test('q sends skill command',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m))
s.key('q')
assert.ok(sent.some(m=>m.cmd==='skill'),'q should emit skill')}
finally{detach&&detach()}
})

test('e sends pass command',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m))
s.key('e')
assert.ok(sent.some(m=>m.cmd==='pass'),'e should emit pass')}
finally{detach&&detach()}
})

test('c sends dash command',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m))
s.key('c')
assert.ok(sent.some(m=>m.cmd==='dash'),'c should emit dash')}
finally{detach&&detach()}
})

test('touch buttons send correct commands',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m.cmd))
const fire=(el,type)=>el.dispatchEvent(Object.assign(new Event(type),{pointerId:1}))
fire(s.btns[0],'pointerdown')
for(const i of[1,2,3]){fire(s.btns[i],'pointerdown');fire(s.btns[i],'pointerup')}
assert.ok(sent.includes('pass'),'pass sent')
assert.ok(sent.includes('skill'),'skill sent')
assert.ok(sent.includes('dash'),'dash sent')
assert.ok(!sent.includes('shoot'),'no shoot yet')
fire(s.btns[0],'pointerup')
assert.ok(sent.includes('shoot'),'shoot sent')}
finally{detach&&detach()}
})

test('shoot charge and release does not misfire on other keys',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'football','me',()=>makeGame('football'),m=>sent.push(m))
// Press space to start charging (ball owner is slot 0 = me)
s.key(' ')
// While charging, press other keys - should not emit shoot
const beforeCount=sent.filter(m=>m.cmd==='shoot').length
s.key('w')
s.key('a')
const afterOther=sent.filter(m=>m.cmd==='shoot').length
assert.equal(afterOther,beforeCount,'other keys during charge should not emit shoot')
// Release space to fire shoot
s.key(' ','keyup')
const shootMsgs=sent.filter(m=>m.cmd==='shoot')
assert.ok(shootMsgs.length>0,'releasing space should emit shoot')}
finally{detach&&detach()}
})

test('detach cleans up listeners',()=>{
const s=setup(),sent=[]
let detach=null
try{detach=attachControls(s.dialog,'basketball','me',()=>makeGame(),m=>sent.push(m))
detach()
const countBefore=sent.length
s.key('ArrowUp')
assert.equal(sent.length,countBefore,'no events after detach')}
finally{detach&&detach()}
})

function hoops(t) {
  const s=setup(),g=makeGame(),sent=[]
  let now=1000
  globalThis.performance.now=()=>now
  const detach=attachControls(s.dialog,'basketball','me',()=>g,m=>sent.push(m))
  t.after(detach)
  return {...s,g,sent,passTime(ms){now+=ms;s.getRaf()?.()}}
}

test('only arrows move the basketball player, S passes without changing direction',t=>{
  const {key,sent}=hoops(t)
  for(const k of [...'wrcviuhjkol',' ','='])key(k)
  assert.equal(sent.length,0)
  key('ArrowUp')
  key('s')
  assert.deepEqual(sent.map(m=>[m.cmd,m.dx,m.dz]),[['input',0,-1],['pass',0,-1]])
  assert.ok(sent.every(m=>m.controls==='arrows'&&m.sprint==='0'))
  key('ArrowLeft')
  assert.deepEqual([sent.at(-1).dx,sent.at(-1).dz],[-.7071,-.7071])
  key('ArrowUp','keyup')
  assert.equal(sent.at(-1).dx,-1)
  key('ArrowLeft','keyup')
  assert.equal(sent.at(-1).dx,0)
})

test('orange sees forward and right in camera space on a non-Latin keyboard',t=>{
  const {listeners,sent,g}=hoops(t)
  g.players[0].id=''
  g.players[2].id='me'
  g.ball.owner=2
  for(const code of ['ArrowUp','ArrowRight','KeyS'])
    listeners.keydown[0]({key:'Process',code,preventDefault(){}})
  const m=sent.at(-1)
  assert.deepEqual([m.dx,m.dz,m.cmd,m.owner],[.7071,-.7071,'pass',2])
})

test('D fills at the top and releases exactly once even while held',t=>{
  const {key,sent,passTime,gaugeEl,listeners}=hoops(t)
  key('D')
  assert.equal(sent.at(-1).gather,'1')
  passTime(100)
  assert.equal(gaugeEl.hidden,true)
  key('ArrowUp')
  key('ArrowUp','keyup')
  passTime(670)
  listeners.keydown[0]({code:'KeyD',repeat:true,preventDefault(){}})
  assert.equal(gaugeEl.hidden,false)
  assert.equal(gaugeEl.dataset.green,'false')
  assert.ok(sent.every(m=>m.cmd==='input'))
  passTime(180)
  assert.equal(gaugeEl.dataset.green,'true')
  assert.equal(sent.at(-1).cmd,'shoot')
  passTime(600)
  key('D','keyup')
  key('D','keyup')
  const shots=sent.filter(m=>m.cmd==='shoot')
  assert.equal(shots.length,1)
  assert.deepEqual([shots[0].power,shots[0].dx,shots[0].dz,shots[0].quick],[100,0,0,undefined])
  assert.equal(gaugeEl.dataset.green,'true')
})

test('tap D selects a quick shot and a short hold outside the green zone stays manual',t=>{
  const {key,sent,passTime}=hoops(t)
  key('d')
  passTime(75)
  key('d','keyup')
  assert.deepEqual([sent.at(-1).cmd,sent.at(-1).quick],['shoot','1'])
  key('d')
  passTime(330)
  key('d','keyup')
  assert.deepEqual([sent.at(-1).cmd,sent.at(-1).power,sent.at(-1).quick],['shoot',34,undefined])
})

test('S, losing possession and focus loss cancel a pending shot',t=>{
  const {key,sent,g,listeners,passTime,gaugeEl}=hoops(t)
  key('d')
  passTime(400)
  key('s')
  key('d','keyup')
  assert.equal(sent.at(-1).cmd,'pass')
  assert.equal(gaugeEl.hidden,true)
  key('d')
  g.ball.owner=3
  passTime(700)
  g.ball.owner=0
  key('d','keyup')
  key('ArrowDown')
  key('d')
  listeners['w:blur'][0]()
  key('d','keyup')
  assert.equal(sent.at(-1).cancel,'1')
  assert.equal(sent.at(-1).dz,0)
  assert.equal(sent.filter(m=>m.cmd==='shoot').length,0)
})

test('F steals only against the other team, including passes, and never moves backward',t=>{
  const {key,sent,g}=hoops(t)
  const tap=k=>{key(k);key(k,'keyup')}
  tap('f')
  g.ball.owner=1
  tap('f')
  g.ball.owner=2
  tap('d');tap('s')
  assert.equal(sent.length,0)
  tap('f')
  g.ball.owner=-1
  g.ball.flight={kind:'pass',from:3}
  tap('f')
  g.ball.flight.from=0
  tap('f')
  assert.deepEqual(sent.map(m=>[m.cmd,m.owner,m.dx,m.dz]),[['skill',2,0,0],['skill',-1,0,0]])
})

test('touch exposes jump and cancels a lost pointer',t=>{
  const {btns,sent,passTime}=hoops(t)
  assert.equal(btns[3].hidden,true)
  assert.equal(btns[4].hidden,false)
  const fire=type=>btns[0].dispatchEvent(Object.assign(new Event(type),{pointerId:8}))
  fire('pointerdown');passTime(650);fire('pointercancel');fire('pointerup')
  assert.equal(sent.at(-1).cancel,'1')
  fire('pointerdown');passTime(950);fire('pointerup')
  assert.deepEqual(sent.filter(m=>m.cmd==='shoot').map(m=>m.power),[100])
})

test('both Shift keys accelerate, neither moves a stationary player, blur resets sprint',t=>{
  const {listeners,sent,key}=hoops(t)
  const press=(code,type='keydown')=>listeners[type][0]({code,key:'Shift',preventDefault(){}})
  press('ShiftLeft')
  assert.deepEqual([sent.at(-1).dx,sent.at(-1).dz,sent.at(-1).sprint],[0,0,'1'])
  key('ArrowRight')
  press('ShiftRight')
  press('ShiftLeft','keyup')
  assert.deepEqual([sent.at(-1).dx,sent.at(-1).sprint],[1,'1'])
  press('ShiftRight','keyup')
  assert.deepEqual([sent.at(-1).dx,sent.at(-1).sprint],[1,'0'])
  key('Shift')
  listeners['w:blur'][0]()
  assert.deepEqual([sent.at(-1).dx,sent.at(-1).sprint],[0,'0'])
})

test('A is distinct from D, does not interrupt a gather, and has no key repeat',t=>{
  const {key,g,sent,passTime}=hoops(t)
  key('d')
  key('a');key('a','keyup')
  passTime(950)
  key('d','keyup')
  assert.equal(sent.at(-1).power,100)
  g.ball.owner=2
  key('a');key('a');key('a','keyup')
  assert.deepEqual(sent.map(m=>m.cmd),['input','shoot','jump'])
  assert.equal(sent.at(-1).owner,2)
  g.ball.owner=-1
  g.ball.flight={kind:'rebound',from:0}
  key('a')
  assert.deepEqual([sent.at(-1).cmd,sent.at(-1).owner],['jump',-1])
})

test('D cannot charge before clearing, and must be pressed anew after clearing',t=>{
  const {g,key,sent,passTime,gaugeEl}=hoops(t)
  g.clearTeam=0
  key('d')
  passTime(1150)
  assert.equal(gaugeEl.hidden,true)
  g.clearTeam=null
  key('d','keyup')
  assert.equal(sent.length,0)
  key('d')
  passTime(950)
  key('d','keyup')
  assert.deepEqual(sent.map(m=>m.cmd),['input','shoot'])
  assert.equal(sent.at(-1).power,100)
})


test('football aims without running, releases just once at full power, mirrors orange controls',()=>{
  for(const side of [0,1]){
    const s=setup(),sent=[],g=makeGame('football')
    g.players[0].id=''
    g.ball.owner=side*3
    g.players[g.ball.owner].id='me'
    let t=0
    globalThis.performance.now=()=>t
    const detach=attachControls(s.dialog,'football','me',()=>g,m=>sent.push(m))
    try{
      s.key(' ')
      s.key('arrowright')
      assert.equal(Math.abs(sent.at(-1).dx),0)
      t=880
      s.getRaf()()
      s.key(' ','keyup')
      const kicks=sent.filter(m=>m.cmd==='shoot')
      assert.equal(kicks.length,1)
      assert.equal(kicks[0].power,100)
      assert.equal(kicks[0].dx,side?-1:1)
      assert.equal(kicks[0].owner,side*3)
    }finally{detach()}
  }
})

test('E fakes on the spot, crosses with horizontal input, and Q steps back on offence only',t=>{
  const {key,sent,g}=hoops(t)
  const tap=k=>{key(k);key(k,'keyup')}
  tap('e')
  key('ArrowLeft');tap('e')
  key('ArrowLeft','keyup');tap('q')
  g.ball.owner=1;tap('q');tap('e')
  g.ball.owner=2;tap('q');tap('e')
  assert.deepEqual(sent.filter(m=>m.cmd!=='input').map(m=>[m.cmd,m.dx,m.owner]),
    [['pump',0,0],['wrap',-1,0],['step',0,0]])
})

test('a fake cancels a held shot and touch buttons select the same moves',t=>{
  const {key,sent,btns,passTime}=hoops(t)
  key('d');passTime(500);key('e');key('d','keyup')
  assert.ok(sent.some(m=>m.cancel==='1'))
  assert.equal(sent.at(-1).cmd,'pump')
  const tap=i=>{for(const type of ['pointerdown','pointerup'])btns[i].dispatchEvent(Object.assign(new Event(type),{pointerId:2}))}
  key('ArrowRight');tap(2);tap(4)
  passTime(1200)
  assert.deepEqual(sent.filter(m=>m.cmd!=='input').map(m=>m.cmd),['pump','wrap','step'])
})

test('football drag follows camera on both teams and a second finger cannot release the shot',t=>{
  for(const side of [0,1]){
    const s=setup(),sent=[],g=makeGame('football')
    let now=10
    globalThis.performance.now=()=>now
    g.players[0].id=''
    const p=g.players[g.ball.owner=side*3]
    p.id='me'
    const detach=attachControls(s.dialog,'football','me',()=>g,m=>sent.push(m))
    t.after(detach)
    const fire=(type,x,id=1)=>s.btns[0].dispatchEvent(Object.assign(new Event(type),{pointerId:id,clientX:x}))
    fire('pointerdown',125)
    fire('pointermove',161)
    fire('pointerdown',32,2);fire('pointerup',32,2)
    now+=600
    s.getRaf()()
    const aim=detach.intent(p)
    assert.equal(aim.charging,true)
    assert.equal(aim.touch,true)
    assert.ok((side?-1:1)*aim.dx>.5)
    fire('pointerup',161)
    const shots=sent.filter(m=>m.cmd==='shoot')
    assert.equal(shots.length,1)
    assert.equal(shots[0].dx,+aim.dx.toFixed(4))
    assert.equal(detach.intent(p).dx,side?-0:0)
    detach()
  }
})

test('losing pointer capture or hiding the page cannot leave a charge or a held key',t=>{
  const {key,btns,g,sent,passTime,listeners}=hoops(t)
  const fire=type=>btns[0].dispatchEvent(Object.assign(new Event(type),{pointerId:5}))
  fire('pointerdown');passTime(510);fire('lostpointercapture');fire('pointerup')
  assert.equal(sent.at(-1).cancel,'1')
  key('ArrowLeft');key('d')
  document.hidden=true
  listeners.visibilitychange[0]()
  passTime(1000);key('d','keyup')
  assert.equal(sent.at(-1).dx,0)
  assert.equal(sent.at(-1).cancel,'1')
  assert.equal(sent.filter(m=>m.cmd==='shoot').length,0)
})

test('an idle match sends a bounded stop, while motion keeps the server heartbeat alive',t=>{
  const s=setup(),sent=[],g=makeGame()
  let time=0,fn,period
  globalThis.performance.now=()=>time
  t.mock.method(globalThis,'setInterval',(callback,ms)=>{fn=callback;period=ms;return 1})
  t.mock.method(globalThis,'clearInterval',()=>{})
  const detach=attachControls(s.dialog,'basketball','me',()=>g,m=>sent.push({...m,time}))
  t.after(detach)
  function forSeconds(n){for(let k=0;k*period<n*1000;k++){time+=period;fn()}}
  forSeconds(10)
  assert.equal(sent.length,2)
  s.key('ArrowUp')
  forSeconds(2)
  s.key('ArrowUp','keyup')
  forSeconds(10)
  const moves=sent.filter(m=>m.dz<0)
  assert.ok(moves.length>12)
  assert.ok(moves.slice(1).every((m,i)=>m.time-moves[i].time<180))
  assert.equal(sent.length-moves.length,4)
  assert.equal(sent.at(-1).dz,0)
})

