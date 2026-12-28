import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {initMedia} from '../dist/media.js'
import {monitorCapture} from '../dist/stream-state.mjs'

// A minimal DOM with explicit events keeps the permission and media callbacks
// independently controllable. These tests never start a browser or a capture.
class Element extends EventTarget {
  constructor(tag='div'){
    super()
    this.tagName=tag.toUpperCase()
    this.dataset={}
    this.classList={toggle(){}}
    this.paused=true
    this.children=[]
  }
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  removeAttribute(key){delete this[key]}
  matches(selector){return selector==='.'+this.className}
  setAttribute(key,value){this[key]=value}
  querySelector(){return this.child??=new Element()}
  remove(){}
  add(){}
  load(){}
  play(){this.paused=false;return Promise.resolve()}
  pause(){this.paused=true}
}
function fixture(t){
  const elements=new Map(),videos=[]
  const byId=id=>{
    if(!elements.has(id))elements.set(id,new Element())
    return elements.get(id)
  }
  const devices={getDisplayMedia(){}}
  const globals={
    document:{body:new Element(),getElementById:byId,createTextNode:text=>text,
      createElement(tag){const item=new Element(tag);if(tag==='video')videos.push(item);return item}},
    window:new Element(),Option:Element,navigator:{mediaDevices:devices}
  }
  t.after(()=>media.stop())
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>old?Object.defineProperty(globalThis,key,old):delete globalThis[key])
  }
  const screen=new Element(),media=initMedia(screen,new Element())

  const picker=()=>{
    const d=Promise.withResolvers()
    devices.getDisplayMedia=()=>d.promise
    return d
  }
  return {media,screen,videos,picker,byId}
}
function capture(){
  const track=Object.assign(new EventTarget(),{
    readyState:'live',getSettings:()=>({displaySurface:'browser'}),
    stop(){this.readyState='ended'}
  })
  return {track,getVideoTracks:()=>[track],getAudioTracks:()=>[{}],getTracks:()=>[track]}
}

test('cancelled capture picker leaves an in-flight video switch intact',async t=>{
  const {media,screen,videos,picker}=fixture(t)
  media.openRoom('huya','660000')
  media.openRoom('video','https://example.test/match.mp4')
  const request=picker(),pick=media.cast()
  request.reject(new DOMException('cancelled','AbortError'))
  await pick
  videos[0].dispatchEvent(new Event('canplay'))
  assert.equal(screen.children[0],videos[0])
  assert.equal(videos[0].paused,false)
})

test('a superseded capture grant releases its tracks without replacing a new player',async t=>{
  const {media,screen,picker}=fixture(t)
  const request=picker(),pick=media.cast(),stream=capture()
  media.openRoom('huya','660000')
  const current=screen.children[0]
  request.resolve(stream)
  await pick
  assert.equal(stream.track.readyState,'ended')
  assert.equal(screen.children[0],current)
})

test('a fresh capture wins over late video events and restores the room when it ends',async t=>{
  const {media,screen,videos,picker,byId}=fixture(t)
  media.openRoom('huya','660000')
  const url=screen.children[0].src
  media.watchShared({kind:'video',host:'example.test',id:'https://example.test/m.mp4'},'movie')
  const request=picker(),pick=media.cast(),stream=capture()
  request.resolve(stream)
  await pick
  videos[0].dispatchEvent(new Event('canplay'))
  videos[0].dispatchEvent(new Event('error'))
  assert.equal(screen.children[0].srcObject,stream)
  assert.equal(byId('endMirror').hidden,false)
  stream.track.dispatchEvent(new Event('ended'))
  assert.equal(screen.children[0].src,url)
  assert.equal(byId('endMirror').hidden,true)
})

test('capture requires a fresh decoded frame after a midstream stall',async()=>{
  const video=new Element('video'),life=new AbortController(),states=[]
  video.paused=false
  let decode
  video.requestVideoFrameCallback=fn=>{decode=fn;return 1}
  monitorCapture(video,life.signal,phase=>states.push(phase),10)
  decode()
  video.dispatchEvent(new Event('waiting'))
  video.dispatchEvent(new Event('playing'))
  assert.equal(states.at(-1),'waiting')
  await wait(25)
  assert.equal(states.at(-1),'stalled')
  decode()
  assert.equal(states.at(-1),'live')
  life.abort()
})
