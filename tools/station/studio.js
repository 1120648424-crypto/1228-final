// Capture harness adapted from 看台竞技场 tools/movie/capture.py and court-ui.js.
// Only the local playback takes run here. The original engine owns every score.
import {createCourtView} from './court-view.js'
import {courtAction} from './court-session.mjs'
import {attachControls} from './court-input.js'
import {createCourtSound} from './court-sound.js'
import {matchClock} from './match-clock.mjs'

function observe(){
  // Capture only sounds actually triggered by this game. Every effect is a
  // mono WebAudio sample sent through one gain node. No system audio capture.
  const library=[],events=[],buffers=new WeakMap(),levels=new WeakMap()
  window.take={library,events,zero:0}
  const source=AudioBufferSourceNode.prototype,connect=source.connect,start=source.start
  source.connect=function(target,...rest){
    if(target instanceof GainNode)levels.set(this,target)
    return connect.call(this,target,...rest)
  }
  source.start=function(...args){
    const stamp=performance.now()-window.take.zero
    const result=start.apply(this,args),buffer=this.buffer
    if(!buffer||buffer.numberOfChannels!==1)return result
    if(!buffers.has(buffer)){
      const raw=new Uint8Array(new Float32Array(buffer.getChannelData(0)).buffer)
      let s=''
      for(let i=0;i<raw.length;i+=16384)s+=String.fromCharCode(...raw.subarray(i,i+16384))
      buffers.set(buffer,library.length)
      library.push({rate:buffer.sampleRate,data:btoa(s)})
    }
    events.push({ms:stamp,id:buffers.get(buffer),rate:this.playbackRate.value,
      gain:levels.get(this)?.gain.value??1})
    return result
  }
}

export function start({sport, seed}){
  observe()
  const dialog=document.getElementById('liveCourt')
  const canvas=document.getElementById('courtCanvas')
  const gauge=document.getElementById('courtGauge')
  const selfId='local-1'
  const member={
    player:{id:selfId,name:'新秀'},
    send:(_type,data)=>{window.world=data.court}
  }
  const room={
    members:new Map([[selfId,member]]),
    now:()=>matchClock.now(),
    isPaused:()=>matchClock.paused
  }
  const action=fields=>courtAction(room,member,new URLSearchParams({sport,...fields}))
  Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const sound=createCourtSound()
  sound.start()
  if(action({cmd:'join',team:0,role:'field'})!==204)throw Error('Cannot join studio match')
  const view=createCourtView(canvas,sport)
  const detach=attachControls(dialog,sport,selfId,()=>window.world,async fields=>action(fields))
  canvas.focus({preventScroll:true})
  window.station={key:'',duration:1,alt:false}
  let lastTime=performance.now(),raf
  function tick(now){
    const dt=Math.max(0,now-lastTime)/1000
    lastTime=now
    view.render(window.world,selfId,Math.min(dt,.08),gauge)
    sound.update(window.world,selfId)
    raf=requestAnimationFrame(tick)
  }
  raf=requestAnimationFrame(tick)
  window.finish=()=>{
    cancelAnimationFrame(raf)
    detach()
    action({cmd:'leave'})
    sound.dispose()
    view.dispose()
  }
}

export function slate(shot){
  window.station=shot
  window.take.zero=performance.now()
  const box=document.getElementById('broadcast')
  if(shot.alt){
    box.innerHTML='<i>2nd CAM</i><b></b>'
    box.querySelector('b').textContent=shot.title
  }else{
    box.innerHTML='<span>海岸</span><strong>0   :   0</strong><span>日曜</span>'
    window.stationScore=box.querySelector('strong')
  }
}

export function state(){
  const g=window.world
  return {score:g.score,ball:g.ball.owner,play:g.ball.flight?.kind,call:g.notice,actor:g.players[0].pose}
}
