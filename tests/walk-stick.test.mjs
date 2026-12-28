import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mountWalkStick} from '../dist/walk-stick.js'

test('walking stick ignores other fingers and clears the captured direction on every exit',t=>{
 const pad=Object.assign(new EventTarget(),{
  lastElementChild:{style:{}},offsetWidth:100,
  setAttribute(){},removeAttribute(){},remove(){},
  getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),
  setPointerCapture(id){this.captured=id},
  hasPointerCapture(id){return this.captured===id},
  releasePointerCapture(){this.captured=null}
 })
 const orientation=new EventTarget()
 let resized,allowed=true,stops=0
 const env={
  window:new EventTarget(),
  document:Object.assign(new EventTarget(),{createElement:()=>pad}),
  matchMedia:()=>orientation,
  ResizeObserver:class{constructor(cb){resized=cb}observe(){}disconnect(){}}
 }
 for(const key of Object.keys(env)){
  const old=Object.getOwnPropertyDescriptor(globalThis,key)
  t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  globalThis[key]=env[key]
 }
 const stick=mountWalkStick({prepend(){}},()=>allowed,null,()=>stops++)
 function point(event,id=1,x=90,y=10){
  pad.dispatchEvent(Object.assign(new Event(event),{pointerId:id,button:0,clientX:x,clientY:y}))
 }
 function start(){
  point('pointerdown')
  assert.ok(stick.active)
  assert.ok(stick.side>0&&stick.forward>0)
  assert.ok(Math.hypot(stick.forward,stick.side)<=1)
  point('pointerup',2)
  assert.ok(stick.active)
 }
 for(const release of [
  ()=>point('pointerup'),()=>point('lostpointercapture'),()=>point('pointercancel'),
  ()=>window.dispatchEvent(new Event('blur')),()=>window.dispatchEvent(new Event('pagehide')),
  ()=>document.dispatchEvent(new Event('visibilitychange')),()=>orientation.dispatchEvent(new Event('change')),
  ()=>{pad.offsetWidth=0;resized();pad.offsetWidth=100},
  ()=>{allowed=false;point('pointermove');allowed=true},
  ()=>stick.reset(),()=>stick.dispose()
 ]){
  const before=stops
  start()
  point('pointermove',1,5,90)
  assert.ok(stick.side<0&&stick.forward<0)
  release()
  point('pointermove')
  point('pointerup')
  assert.equal(stops,before+1)
  assert.deepEqual([stick.active,stick.side,stick.forward,pad.captured],[false,0,0,null])
 }
 point('pointerdown')
 assert.equal(stick.active,false)
})
