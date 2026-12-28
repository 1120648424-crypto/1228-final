import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createVenueRoom} from '../dist/venue-room.js'

function setup(t){
  const states=[],events=[],sources=[]
  const previous=globalThis.EventSource
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(globalThis,'fetch',async()=>({ok:true,headers:new Headers({'X-Venue-Rooms':'1'})}))
  globalThis.EventSource=class extends EventTarget {
    static CLOSED=2
    constructor(url){super();this.url=url.href;sources.push(this)}
    close(){this.readyState=2}
    fail(state=2){this.readyState=state;this.onerror()}
    emit(type,data={}){this.dispatchEvent(new MessageEvent(type,{data:JSON.stringify(data)}))}
  }
  const client=createVenueRoom({update:s=>states.push(s.status),receive:type=>events.push(type)})
  t.after(()=>{
    client.leave()
    if(previous)globalThis.EventSource=previous
    else delete globalThis.EventSource
  })
  return {client,states,events,sources,enter:()=>client.join({theme:'esports',capacity:6,scope:'default'})}
}

test('a closed SSE stream reconnects on the same session without accepting stale events',async t=>{
  const {enter,sources,events,states}=setup(t)
  await enter()
  const first=sources[0]
  first.emit('room',{selfId:'a'})
  first.fail()
  t.mock.timers.tick(1100)
  assert.equal(sources.length,2)
  assert.equal(sources[1].url,first.url)
  sources[1].emit('room',{selfId:'b'})
  first.emit('move',{id:'a'})
  first.emit('full')
  sources[1].emit('move',{id:'a'})
  assert.deepEqual(events,['move'])
  assert.deepEqual(states,['connecting','joined','connecting','joined'])
})
test('native retries stay on one stream, leaving cancels a pending terminal retry',async t=>{
  const {enter,sources,states,client}=setup(t)
  await enter()
  sources[0].emit('room',{selfId:'a'})
  sources[0].fail(0)
  t.mock.timers.tick(3500)
  assert.equal(sources.length,1)
  sources[0].emit('room',{selfId:'b'})
  sources[0].fail()
  client.leave()
  t.mock.timers.tick(20000)
  assert.equal(sources.length,1)
  assert.equal(states.at(-1),'connecting')
})
test('a stalled room handshake stops hanging and exposes the built-in retry path',async t=>{
  const {enter,sources,states}=setup(t)
  await enter()
  t.mock.timers.tick(20000)
  assert.equal(states.at(-1),'local')
  assert.equal(sources[0].readyState,2)
  sources[0].emit('room',{selfId:'a'})
  assert.equal(states.at(-1),'local')
})

test('repeated terminal errors stop at two retries and a full room does not reconnect',async t=>{
  const {enter,sources,states}=setup(t)
  await enter()
  for(let n=0;n<3;n++){
    sources[n].fail()
    t.mock.timers.tick(1100)
  }
  assert.equal(sources.length,3)
  assert.equal(states.at(-1),'local')
  await enter()
  sources[3].emit('full')
  sources[3].fail()
  t.mock.timers.tick(20000)
  assert.equal(sources.length,4)
  assert.equal(states.at(-1),'full')
})
