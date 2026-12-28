import {releaseTime} from './hoops-air.mjs'
import {goalDepth} from './court-net.mjs'

// Short, unpitched court effects. One mono buffer per material per session.
// The pitch sweep is the pressure transient of the ball. The ring modes
// decay independently, and the net and glove use filtered noise.
const lengths={floor:.16,rim:.235,dunk:.26,swish:.185,kick:.135,save:.149,net:.235}
const levels={floor:.072,rim:.108,dunk:.145,swish:.1,kick:.116,save:.108,net:.121}
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
function sample(ctx,kind){
  const rate=ctx.sampleRate
  const buffer=ctx.createBuffer(1,Math.ceil(rate*lengths[kind]),rate)
  const data=buffer.getChannelData(0),tau=2*Math.PI
  let seed=81729,low=0,high=0,peak=.01
  for(let i=0;i<data.length;i++){
    const t=i/rate
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const n=seed/2147483648-1
    low+=.052*(n-low)
    high+=.52*(n-high)
    const crack=high-low
    let v=0
    if(kind==='floor'||kind==='dunk'||kind==='kick'||kind==='save'){
      const shoe=kind==='kick',soft=kind==='save'
      const body=Math.sin(tau*((shoe?86:101)*t+.92*(1-Math.exp(-117*t))))
      v=body*Math.exp(-(soft?62:36)*t)*(soft?.35:.75)
      v+=(low*2.9+crack*(shoe?1.1:.55))*Math.exp(-(soft?55:125)*t)
      if(soft)v+=crack*Math.exp(-Math.abs(t-.021)*82)
    }
    if(kind==='rim'||kind==='dunk'){
      const metal=.42*Math.sin(tau*472*t)+.25*Math.sin(tau*821*t)+.12*Math.sin(tau*1461*t)
      v+=(kind==='rim'?1:.62)*(metal*Math.exp(-21*t)+crack*1.48*Math.exp(-102*t))
    }
    if(kind==='swish'||kind==='net'||kind==='dunk'){
      const age=t-(kind==='dunk'?.059:0)
      if(age>0){
        const net=kind==='net'
        const sweep=(1-Math.exp(-age*138))*Math.exp(-age*(net?17:24))
        const rustle=crack+.42*(n-high)+low*(net?2.7:.8)
        v+=rustle*sweep*(.92+.17*Math.sin(193*age)+.23*Math.sin(413*age))
        if(net)v+=low*2.6*Math.exp(-Math.abs(age-.041)*65)
      }
    }
    data[i]=v*Math.min(1,t*1600,(data.length-i-1)/(rate*.012))
    peak=Math.max(peak,Math.abs(data[i]))
  }
  for(let i=0;i<data.length;i++)data[i]/=peak
  return buffer
}

// The shot crosses the line before it reaches the sloping back net.
function netDelay(f){
  const speed=clamp(Math.abs(f.tz-f.z)/(f.duration-(f.contact||0)),4.8,15)
  if(!Number.isFinite(speed))return .09
  const x=(f.tx||0)/2.5
  const roof=2.35-.055*(1-x*x)
  let delay=.88/speed
  for(let i=0;i<3;i++){
    const y=Math.max(.18,(f.ty??1)-4.9*delay*delay)
    delay=(goalDepth(x,y/roof)-.194)/speed
  }
  return delay
}

// Each call sees a snapshot in seconds. The game and its nested flight
// object may be reused in place, or cloned anew at every network tick.
export function createCourtSound(){
  const cache=new Map(),voices=new Set()
  let context,button,started=false,observer
  let previous=-Infinity,sport,last={},owner=-1,beat,shot,quiet=true
  const silent=()=>!globalThis.document||document.hidden||button?.getAttribute('aria-pressed')==='true'
  function stop(){
    for(const release of voices)release()
    quiet=true
  }
  function sync(){
    if(!started)return
    if(silent()){stop();return}
    try{
      const host=globalThis.window??globalThis
      const Audio=host.AudioContext||host.webkitAudioContext
      if(!Audio)return
      if(!context)context=new Audio({latencyHint:'interactive'})
      if(context.state==='suspended')context.resume()?.catch(()=>{})
    }catch{ /* The match is playable even when a browser blocks audio. */ }
  }
  function start(){
    if(!started){
      started=true
      button=globalThis.document?.getElementById('mute')
      button?.addEventListener('click',sync)
      globalThis.document?.addEventListener('visibilitychange',sync)
      if(button&&globalThis.MutationObserver){
        observer=new MutationObserver(sync)
        observer.observe(button,{attributes:true,attributeFilter:['aria-pressed']})
      }
    }
    sync()
  }
  function play(kind,force){
    let source,gain
    function release(){
      if(!voices.delete(release))return
      if(source){
        source.onended=null
        try{source.stop()}catch{}
        source.disconnect()
      }
      gain?.disconnect()
    }
    try{
      if(voices.size>=5)voices.values().next().value()
      if(!cache.has(kind))cache.set(kind,sample(context,kind))
      voices.add(release)
      source=context.createBufferSource()
      source.buffer=cache.get(kind)
      gain=context.createGain()
      gain.gain.value=levels[kind]*clamp(force,.08,1.1)
      source.playbackRate.value=.958+.082*force
      source.connect(gain)
      gain.connect(context.destination)
      source.onended=release
      source.start()
    }catch{release()}
  }
  function update(g,me){
    if(!started||!g?.ball||!Number.isFinite(g.time))return
    const now=g.time
    if(g.sport!==sport||now<.15&&previous>now+.5){
      previous=-Infinity;sport=g.sport;last={};owner=-1;shot=beat=undefined
    }
    if(now<previous)return
    const muted=silent()||!context||context.state!=='running'
    if(muted&&!quiet)stop()
    const audible=!muted&&(!quiet||previous===-Infinity)
    quiet=muted
    const players=g.players||[]
    const self=typeof me==='object'?me:typeof me==='number'?players[me]:players.find(p=>p.id===me)
    const local=slot=>{
      const other=players[slot]
      if(!other||!self||slot===self.slot)return 1
      const gap=Math.hypot(self.x-other.x,self.z-other.z)
      return Number.isFinite(gap)?Math.max(.43,1/(1+.068*gap)):.72
    }
    function emit(kind,at,force){
      if(!Number.isFinite(at)||at>now+1e-6||at<=(last[kind]??-Infinity)+.095)return
      last[kind]=at
      // Consume events even if muted. Never replay a queue after tab resume.
      if(audible&&now-at<.18)play(kind,force)
    }
    const hoops=sport==='basketball',fl=g.ball.flight,finish=g.finish
    const carrier=players[g.ball.owner]
    if(hoops){
      if(fl?.kind==='rebound')emit('rim',fl.start,(.8+.32*((fl.lift??3.3)-3.28))*local(fl.from))
      if(fl?.passType==='bounce'){
        const wind=releaseTime(fl)
        emit('floor',fl.start+wind+(fl.duration-wind)*.57,.91*local(fl.from))
      }
      const f=finish||fl
      if(f?.points>0){
        if(f.kind==='dunk'){
          // Rim compression starts just before the net takes the ball.
          emit('dunk',f.start+releaseTime(f)+.021,local(f.from))
        }else if(finish)emit('swish',f.start+f.duration,(f.points===3?1.09:.94)*local(f.from))
      }
    }else if(sport==='football'){
      if(fl&&!fl.loose&&!fl.overLine&&(fl.kind==='kick'||fl.kind==='pass'&&!(fl.y>.6)&&players[fl.from]?.role!=='keeper')){
        const at=fl.start+(fl.contact??(fl.kind==='kick'?.17:.115))
        const power=fl.kind==='kick'?.56+clamp(fl.power??75,0,100)*.0047:.56
        emit('kick',at,power*local(fl.from))
        if(fl.kind==='kick'){shot??={};shot.at=at;shot.from=fl.from;shot.power=power}
      }
      if(shot&&fl?.kind!=='kick'){
        if(!finish&&!fl&&!g.reset&&carrier?.role==='keeper'&&carrier.team!==players[shot.from]?.team){
          const received=carrier.receivedAt??now
          if(received>=shot.at)emit('save',received,shot.power*local(g.ball.owner))
        }
        shot=undefined
      }
      // Both frames are metal. Play the existing short rim impact once
      // at the physical collision, even if a network snapshot is repeated.
      if(finish?.kind==='kick'&&finish.frame&&!finish.points){
        emit('rim',finish.frame.at,(.68+(finish.power??75)*.003)*local(finish.from))
      }
      if(finish?.kind==='kick'&&finish.points>0){
        emit('net',finish.start+finish.duration+netDelay(finish),(.69+(finish.power??75)*.003)*local(finish.from))
      }
    }
    // Motion phases wrap at floor or boot contact. A catch, gather, or
    // restart resets the phase, and is not itself an impact.
    const dribble=carrier&&!fl&&!finish&&!(g.reset>0)&&!carrier.gather&&
      carrier.role!=='keeper'&&!(now-carrier.receivedAt<.215)
    if(dribble&&hoops&&(['cross','wrap'].includes(carrier.pose)||now-carrier.switchAt<.32)){
      const move=carrier.pose==='cross'||carrier.pose==='wrap'
      const at=move?carrier.started+.44*(carrier.until-carrier.started):carrier.switchAt+.14
      emit('floor',at,.91*local(g.ball.owner))
      beat=undefined
    }else if(dribble&&Number.isFinite(carrier.beat)&&!['pump','hesi','rebound','block'].includes(carrier.pose)){
      const phase=carrier.beat%1
      if(owner===g.ball.owner&&beat>.55&&phase<.42&&now-previous<.24&&now>previous){
        const pace=clamp(Math.hypot(carrier.vx||0,carrier.vz||0)/5,0,1)
        if(hoops)emit('floor',now,(.6+.37*pace)*local(g.ball.owner))
        else if(sport==='football'&&pace>.14)emit('kick',now,(.18+.15*pace)*local(g.ball.owner))
      }
      beat=phase
    }else beat=undefined
    owner=g.ball.owner
    previous=now
  }
  function dispose(){
    started=false
    globalThis.document?.removeEventListener('visibilitychange',sync)
    button?.removeEventListener('click',sync)
    observer?.disconnect()
    observer=button=undefined
    stop()
    cache.clear()
    try{context?.close()?.catch(()=>{})}catch{}
    context=undefined
    sport=shot=beat=undefined
    owner=-1;previous=-Infinity;last={}
  }
  return {start,update,dispose}
}
