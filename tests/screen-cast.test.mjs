import {test} from 'node:test'
import assert from 'node:assert/strict'
import {screenCast} from '../dist/screen-cast.js'

const tick=()=>new Promise(done=>setImmediate(done))
const guest={id:'guest'},host={id:'owner'},cast={key:'one',owner:host.id}
const people=[guest,host]
function track(kind){
 return Object.assign(new EventTarget(),{kind,stops:0,stop(){this.stops++}})
}

function setup(t){
 const peers=[],sent=[],states=[],notices=[]
 const oldPeer=globalThis.RTCPeerConnection,oldStream=globalThis.MediaStream
 class Stream{
  tracks=[]
  addTrack(item){this.tracks.push(item)}
  getTracks(){return this.tracks}
 }
 class Peer{
  iceGatheringState='complete'
  tracks=[]
  closed=false
  constructor(){peers.push(this)}
  addTrack(item){this.tracks.push(item);return {track:item}}
  async createOffer(){return {type:'offer'}}
  async createAnswer(){return {type:'answer'}}
  async setRemoteDescription(d){this.remoteDescription=d}
  async setLocalDescription(d){this.localDescription={toJSON:()=>d}}
  close(){this.closed=true}
 }
 globalThis.RTCPeerConnection=Peer
 globalThis.MediaStream=Stream
 const media={
  onCapture(fn){this.capture=fn},
  remote(s){states.push(s||'loading')},
  endRemote(){states.push('restored')}
 }
 const api=screenCast(media,async message=>{sent.push(message);return true},msg=>notices.push(msg))
 t.after(()=>{
  api.clear()
  if(oldPeer===undefined)delete globalThis.RTCPeerConnection
  else globalThis.RTCPeerConnection=oldPeer
  if(oldStream===undefined)delete globalThis.MediaStream
  else globalThis.MediaStream=oldStream
 })
 const receive=(c=cast)=>{
  api.sync(c,guest.id,people)
  api.signal({from:host,key:c.key,sdp:{type:'offer'}})
  const pc=peers.at(-1),audio=track('audio'),video=track('video')
  pc.ontrack({track:audio})
  pc.ontrack({track:video})
  return {pc,audio,video}
 }
 return {peers,sent,states,notices,media,api,receive,Peer}
}

test('stopping a cast closes incoming audio and video and resumes the previous player once',async t=>{
 const {api,receive,states,sent}=setup(t)
 const {pc,audio,video}=receive()
 assert.deepEqual(states.at(-1).getTracks(),[audio,video])
 api.sync(null,guest.id,people)
 api.clear()
 await tick()
 assert.ok(pc.closed)
 assert.equal(audio.stops,1)
 assert.equal(video.stops,1)
 assert.equal(states.at(-1),'restored')
 assert.equal(states.filter(x=>x==='restored').length,1)
 assert.deepEqual(sent,[],'do not send an answer after teardown')
})

test('a replacement cast ignores late events without briefly reopening the previous source',async t=>{
 const {api,receive,states,sent,notices}=setup(t)
 const first=receive()
 const delayed=first.pc.ontrack
 const next=receive({...cast,key:'two'})
 delayed({track:track('video')})
 first.video.dispatchEvent(new Event('ended'))
 await tick()
 assert.equal(first.video.stops,1)
 assert.equal(first.audio.stops,1)
 assert.deepEqual(sent.map(x=>x.key),['two'])
 assert.equal(states.includes('restored'),false)
 assert.deepEqual(states.at(-1).getTracks(),[next.audio,next.video])
 assert.equal(notices.length,0)
 next.video.dispatchEvent(new Event('ended'))
 assert.ok(next.pc.closed)
 assert.equal(next.audio.stops,1)
 assert.equal(states.at(-1),'restored')
 assert.equal(notices.length,1)
 api.clear()
})

test('tearing down while ICE is gathering immediately cancels stale signaling',async t=>{
 const {api,receive,sent,states,notices}=setup(t)
 const {pc}=receive()
 pc.iceGatheringState='gathering'
 await tick()
 assert.equal(typeof pc.onicegatheringstatechange,'function')
 pc.connectionState='failed'
 pc.onconnectionstatechange()
 await tick()
 assert.ok(pc.closed)
 assert.equal(pc.onicegatheringstatechange,null)
 assert.equal(states.at(-1),'restored')
 assert.equal(notices.length,1)
 assert.deepEqual(sent,[])
 api.clear()
})

test('changing tabs or removing one viewer does not stop the shared sender tracks',async t=>{
 const {api,media,peers,sent}=setup(t)
 const first=track('video'),next=track('video')
 media.capture({getTracks:()=>[first]})
 api.sync(cast,host.id,[...people,{id:'guest2'}])
 await tick()
 api.sync(cast,host.id,people)
 assert.equal(peers[1].closed,true)
 assert.equal(peers[0].closed,false)
 assert.equal(first.stops,0)
 media.capture({getTracks:()=>[next]})
 assert.ok(peers[0].closed)
 api.sync({...cast,key:'two'},host.id,people)
 await tick()
 assert.deepEqual(peers[2].tracks,[next])
 media.capture(null)
 assert.ok(peers[2].closed)
 assert.equal(next.stops,0)
 assert.deepEqual(sent.filter(x=>x.kind==='cast').map(x=>x.on),[true,true,false])
})
