// Only the top-level, local fixture is instrumented. The production room,
// media source, WebGL context, animation clock and video decoder run unchanged.
(()=>{
  'use strict'
  if(location.protocol==='about:')return
  localStorage.setItem('stand.reel.mode.v1','local')
  const send=(event,row={})=>webkit.messageHandlers.standTest.postMessage(JSON.stringify({event,...row}))
  const wait=ms=>send('delay',{ms})
  const by=id=>document.getElementById(id), q=selector=>document.querySelector(selector)
  const video=()=>q('#screen video[data-film="stand"]')
  const inLobby=()=>q('#home:not([hidden]):not([data-entry]):not([data-travel]) #tunePlatform')?.offsetWidth>0
  const seat=()=>by('walkToggle')?.dataset.seat||''
  const focus=()=>document.body.classList.contains('watch-focus')
  const assert=(condition,label)=>{if(!condition)throw Error(label)}
  const errors=[]
  let draws=0,lost=0,firstFrame=null,reopened=false
  // File URLs include inline media. Separate time to a visible ticket and
  // time to an actionable ticket from native video decoder warmup.
  const launch={}
  function measureEntry(){
    const t=Math.round(performance.now()),b=by('enterStand')
    if(b?.offsetWidth){
      launch.ticketLayoutMs??=t
      if(!b.disabled&&!by('soloLoad')){
        const r=b.getBoundingClientRect()
        if(b.contains(document.elementFromPoint(r.left+r.width*.5,r.top+r.height*.5))){
          launch.ticketReadyMs=t
          return
        }
      }
    }
    if(t<30000)requestAnimationFrame(measureEntry)
  }
  requestAnimationFrame(measureEntry)
  addEventListener('DOMContentLoaded',()=>{launch.domMs=Math.round(performance.now())},{once:true})
  const clipped=value=>String(value).replace(/(?:file|blob|https?):\S+/g,'[resource]').slice(0,140)
  addEventListener('error',e=>errors.push(clipped(e.message||e.target?.tagName||'unknown')),true)
  addEventListener('unhandledrejection',e=>errors.push(clipped(e.reason)))
  addEventListener('webglcontextlost',()=>lost++,true)
  addEventListener('loadeddata',e=>{
    if(e.target.matches?.('#screen video[data-film="stand"]')&&!firstFrame)
      firstFrame={time:e.target.currentTime,loadedMs:Math.round(performance.now()),width:e.target.videoWidth,height:e.target.videoHeight}
  },true)
  if(window.WebGL2RenderingContext)for(const name of ['drawElements','drawArrays','drawArraysInstanced','drawElementsInstanced']){
    const proto=WebGL2RenderingContext.prototype,fn=proto[name]
    proto[name]=function(...args){
      if(this.canvas?.parentElement?.id==='stage')draws++
      return fn.apply(this,args)
    }
  }
  async function until(callback,label,max=9000){
    const start=performance.now()
    while(!callback()){
      if(performance.now()-start>max)throw Error(label)
      await wait(65)
    }
  }
  function click(button){
    const target=typeof button==='string'?by(button):button
    assert(target&&!target.disabled,'Control unavailable '+(target?.id||button))
    target.click()
  }
  const info=()=>{
    const v=video()
    return {ms:Math.round(performance.now()),seat:seat(),status:by('seatStatus')?.textContent,
      viewport:[innerWidth,innerHeight],reopened,
      theme:by('stage')?.dataset.venueTheme,view:by('stage')?.dataset.perspective,
      watch:focus(),time:v?.currentTime,playing:v&&!v.paused,ready:v?.readyState,
      frames:v?.getVideoPlaybackQuality?.().totalVideoFrames,draws,lost,hidden:document.hidden}
  }
  const stats=colours=>{
    const luma=colours.map(([r,g,b])=>.2126*r+.7152*g+.0722*b)
    const mean=luma.reduce((a,b)=>a+b,0)/luma.length
    const deviation=Math.sqrt(luma.reduce((a,b)=>a+(b-mean)**2,0)/luma.length)
    return {mean:+mean.toFixed(1),deviation:+deviation.toFixed(1),peak:Math.round(Math.max(...luma))}
  }
  const issues=[]
  function borderPoints(){
    if(focus()||!seat())return []
    // Measure the four real sloping edges, not the axis-aligned video box.
    const el=by('screen'),style=getComputedStyle(el),m=new DOMMatrix(style.transform)
    const [ox,oy]=style.transformOrigin.split(' ').map(parseFloat)
    const rect=q('.screen-camera').getBoundingClientRect()
    const samples=[]
    for(let i=0;i<30;i++){
      const f=.025+.95*i/29
      for(const [s,t] of [[f,.02],[f,.98],[.02,f],[.98,f]]){
        const p=m.transformPoint(new DOMPoint(s*el.offsetWidth-ox,t*el.offsetHeight-oy))
        samples.push([(rect.left+ox+p.x/p.w)/innerWidth,(rect.top+oy+p.y/p.w)/innerHeight])
      }
    }
    return samples
  }
  async function shot(name,opening=false){
    await wait(350)
    const v=video(),r=v.getBoundingClientRect()
    assert(v.muted,'Replay should be muted')
    assert(v.videoWidth&&v.readyState>=2&&r.width>150&&r.height>80,'Missing video surface '+name)
    const cv=document.createElement('canvas')
    cv.width=160;cv.height=90
    const ctx=cv.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(v,0,0,160,90)
    const rgb=ctx.getImageData(0,0,160,90).data
    const real=[],samples=[]
    const left=Math.max(0,r.left),top=Math.max(0,r.top)
    const width=Math.min(innerWidth,r.right)-left,height=Math.min(innerHeight,r.bottom)-top
    for(let i=1;i<=21;i++)for(let j=1;j<=13;j++){
      // In the opening the sides of the original video are cropped away.
      // Compare samples strictly inside the visible part of the frame.
      const u=opening?(left+(.10+.8*i/22)*width-r.left)/r.width:.10+.8*i/22
      const t=opening?(top+(.12+.62*j/14)*height-r.top)/r.height:.10+.8*j/14
      const offset=4*(Math.floor(t*90)*160+Math.floor(u*160))
      real.push([rgb[offset],rgb[offset+1],rgb[offset+2]])
      samples.push([(r.left+u*r.width)/innerWidth,(r.top+t*r.height)/innerHeight])
    }
    const n=samples.length
    for(const side of [.08,.92])for(let i=0;i<50;i++)samples.push([side,.17+.66*i/49])
    const edgeStart=samples.length
    samples.push(...borderPoints())
    const seen=await send('snapshot',{name,points:samples.map(p=>p.map(x=>+x.toFixed(6)))})
    assert(seen.length===samples.length,'Sample count mismatch '+name)
    const media=stats(real),screen=stats(seen.slice(0,n)),sides=stats(seen.slice(n,edgeStart))
    const edge=seen.slice(edgeStart)
    const gaps=edge.filter(([r,g,b])=>Math.abs(r-11)<=1&&Math.abs(g-15)<=1&&Math.abs(b-27)<=1).length
    const box=[r.left,r.top,r.width,r.height].map(Math.round)
    if(media.mean<15||media.peak<60)issues.push(name+' decoder')
    if(screen.mean<23||screen.peak<60||screen.deviation<8)issues.push(name+' screen')
    if(!focus()&&(sides.mean<8||sides.deviation<4))issues.push(name+' stage')
    if(gaps>=4)issues.push(name+' uncovered edges')
    await send('capture',{name,...info(),box,media,screen,sides,borderSamples:edge.length,gaps})
  }
  async function progress(name){
    await until(()=>video()?.readyState>=2,'No first frame')
    const v=video(),t=v.currentTime
    await until(()=>video()===v&&!v.paused&&v.currentTime-t>.35,'Playback stalled '+name)
    await send('progress',{name,...info(),start:t})
  }
  function checkControls(){
    const rows={}
    assert(q('#home[data-entry]')&&by('standOpening').hasAttribute('data-moving'),'No decoded opening')
    assert(q('#home .landing').inert&&q('#home .foyer').inert&&by('stage').inert,'Lobby accepts input before entry')
    assert(!inLobby()&&!q('#screen iframe'),'Lobby content leaked into opening')
    for(const name of ['enterStand','entryAudio','entryPlay']){
      const btn=by(name),r=btn.getBoundingClientRect()
      const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
      assert(!btn.disabled&&r.width>=42&&r.height>=42&&r.left>=0&&r.top>=0&&
        r.right<=innerWidth&&r.bottom<=innerHeight&&btn.contains(hit),'Cannot activate '+name)
      rows[name]=[r.left,r.top,r.width,r.height].map(Math.round)
    }
    const r=video().getBoundingClientRect()
    assert(r.left<=1&&r.right>=innerWidth-1&&r.top<=1&&r.bottom>=innerHeight*.6,'Opening underfills viewport')
    return rows
  }
  async function admit(){
    const v=video(),motion=matchMedia('(prefers-reduced-motion: reduce)').matches
    await until(()=>q('#home[data-entry] #enterStand:enabled')?.offsetWidth>0,'Opening unavailable')
    assert(v.muted&&v.dataset.lobby==='true'&&v.dataset.reelPhase==='opening','Unexpected opening player')
    if(motion){
      assert(v.paused,'Opening autoplay in reduced motion')
      click('entryPlay')
    }
    await progress('initial')
    await until(()=>launch.ticketReadyMs!=null,'Ticket never became actionable')
    const paint=performance.getEntriesByName('first-contentful-paint')[0]
    if(paint)launch.firstPaintMs=Math.round(paint.startTime)
    await send('firstFrame',{firstFrame,launch,...info()})
    assert(firstFrame?.width===1920&&firstFrame.height===1080&&!document.body.classList.contains('stand-flat'),'Missing 3D opening')
    const level=v.volume
    if(!reopened){
      await until(()=>by('standOpening').hasAttribute('data-moving'),'Poster did not yield to movie')
      await send('opening',{...info(),controls:checkControls()})
      click('entryPlay')
      await until(()=>v.paused&&by('entryPlay').hasAttribute('data-paused'),'Opening pause failed')
      const pausedAt=v.currentTime
      await shot('opening',true)
      await send('resize',{portrait:true})
      await until(()=>innerWidth===390&&innerHeight===844&&video().getBoundingClientRect().width<1200,'Opening portrait resize failed')
      await send('opening-portrait',{...info(),controls:checkControls()})
      await shot('opening-portrait',true)
      assert(Math.abs(v.currentTime-pausedAt)<.08&&video()===v,'Resize changed the paused film')
      await send('resize',{portrait:false})
      await until(()=>innerWidth===1280&&innerHeight===800,'Opening landscape resize failed')
      // Test the real opted-in audio path at an inaudible level. Leave the
      // system volume untouched, including on a failing run.
      v.volume=.000001
      assert(v.volume>0&&v.volume<.00001,'Cannot suppress test audio')
      click('entryAudio')
      await until(()=>!v.paused&&!v.muted&&by('entryAudio').getAttribute('aria-pressed')==='true','Sound opt-in failed')
      await progress('opening-with-sound')
      click('entryAudio')
      assert(!v.paused&&v.muted&&by('entryAudio').getAttribute('aria-pressed')==='false','Sound toggle failed')
      click('entryAudio')
      assert(!v.muted,'Sound opt-in failed on second click')
    }
    const start=v.currentTime,volume=v.volume,initial=v.getBoundingClientRect().width
    const widths=[]
    const sample=()=>{
      if(!by('home').hasAttribute('data-travel'))return
      widths.push(v.getBoundingClientRect().width)
      requestAnimationFrame(sample)
    }
    click('enterStand')
    sample()
    if(reopened)await shot('arrival',true)
    await until(()=>inLobby()&&v.getBoundingClientRect().width<initial*.8,'Cannot enter the lobby')
    const final=v.getBoundingClientRect().width
    const partial=widths.filter(x=>x>final+2&&x<initial-2).length
    assert(motion||partial>0,'No camera move to the seats')
    assert(video()===v&&v.currentTime>=start-.1&&v.muted&&v.volume===volume,'Entry lost the film clock or audio state')
    assert(!by('stage').inert&&!q('#home .landing').inert&&!q('#home .foyer').inert,'Lobby still locked')
    v.volume=level
    await send('admitted',{...info(),start,muted:v.muted,motionReduced:motion,initial,final,partial})
    await until(()=>draws>0,'No scene draw',3000)
  }
  async function repeatOpening(){
    const v=video(),level=v.volume
    click('homeMore')
    await until(()=>by('showOpening').offsetWidth>0,'Cannot find the repeat opening control')
    click('showOpening')
    await until(()=>q('#home[data-entry]')&&v.dataset.reelPhase==='opening'&&v.readyState>=2&&!v.seeking,'Cannot replay the opening')
    assert(video()===v&&v.muted&&v.currentTime<2,'Opening did not restart muted on the same surface')
    await progress('opening-repeated')
    await send('replay',{...info(),controls:checkControls()})
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){
      click('enterStand')
      await until(inLobby,'Cannot leave repeated opening')
      return
    }
    // An interruption in the middle of the camera move must still restore
    // the audio level and unlock the lobby, even without another animation frame.
    v.volume=.000001
    const quiet=v.volume
    assert(quiet>0&&quiet<.00001,'Cannot suppress repeat test audio')
    click('entryAudio')
    click('enterStand')
    await until(()=>v.volume<quiet&&by('home').hasAttribute('data-travel'),'Missing fade during entry')
    await send('present',{visible:false})
    await until(()=>document.hidden&&inLobby()&&v.paused,'Interrupted move did not settle')
    assert(v.muted&&v.volume===quiet,'Interrupted entry leaked audio or lost the previous level')
    await send('present',{visible:true})
    await until(()=>!document.hidden&&inLobby()&&!v.paused,'Cannot resume after interrupted entry')
    assert(v.muted&&v.volume===quiet&&video()===v,'Resumed the wrong film state')
    v.volume=level
    await send('interrupted',{...info(),muted:v.muted})
  }
  async function seated(label,capacity=16){
    // The old labels may remain for one task while the room is rejoining.
    // Require the new seat map and the same confirmed seat for 250 ms.
    let last='',since=0
    await until(()=>{
      const s=seat()
      if(!by('home').hidden||!s||(label&&label!==s)||!by('seatStatus').textContent.includes('已入座')||
          document.querySelectorAll('#seatMapRows button[data-seat]').length!==capacity||
          q('#seatMapRows button[data-state="mine"]')?.dataset.seat!==s||
          by('watchNow').disabled||by('viewToggle').disabled){
        last=''
        return false
      }
      if(last!==s){last=s;since=performance.now()}
      return performance.now()-since>=250
    },'Cannot sit '+(label||''),18000)
    assert(!lost&&draws>0,'Missing WebGL')
  }
  async function main(){
    reopened=await send('state')
    await send('start',{width:innerWidth,height:innerHeight,hidden:document.hidden,visibility:document.visibilityState,
      file:location.protocol==='file:',hasWebGL2:!!window.WebGL2RenderingContext,reopened})
    await until(()=>video()&&!by('soloLoad'),'Missing replay',18000)
    await admit()
    if(reopened){
      await shot('reopened')
      if(errors.length||issues.length)throw Error('Reopened page or snapshot check failed')
      return send('finished',{...info()})
    }
    await shot('lobby')
    // Exercise both browser states on the very same decoder, without
    // changing application code, the clock or WebGL draw calls.
    const originalPlayer=video()
    await send('present',{visible:false})
    await until(()=>document.hidden,'WebKit did not background the page',3500)
    await wait(170)
    const pausedDraws=draws
    await wait(440)
    assert(pausedDraws===draws,'Drawing continued in background')
    await send('background',{...info()})
    await send('present',{visible:true})
    await until(()=>!document.hidden&&draws>pausedDraws,'Rendering did not resume',7000)
    assert(originalPlayer===video(),'Visibility replaced the player')
    await send('resume',{...info()})
    click('heroToggle')
    await until(()=>video().paused,'Pause failed')
    const time=video().currentTime
    await wait(320)
    assert(Math.abs(video().currentTime-time)<.08,'Pause drift')
    click('heroToggle')
    await progress('resumed')
    click('sitStart')
    await seated()
    await shot('seated')
    const previous=seat()
    click('openSeatMap')
    await until(()=>by('seatMap').open,'Seat map unavailable')
    const target=q('#seatMapRows button[data-seat="B03"][data-state="available"]')||
      q('#seatMapRows button[data-state="available"]')
    assert(target&&target.dataset.seat!==previous,'No free seat')
    click(target)
    await seated(target.dataset.seat)
    await shot('changed')
    await send('resize',{portrait:true})
    await until(()=>innerWidth===390&&innerHeight===844,'Portrait resize failed')
    await progress('portrait')
    await shot('portrait')
    await send('resize',{portrait:false})
    await until(()=>innerWidth===1280&&innerHeight===800,'Landscape resize failed')
    await shot('landscape')
    const third=by('viewToggle').getAttribute('aria-pressed')
    click('viewToggle')
    await until(()=>by('viewToggle').getAttribute('aria-pressed')!==third,'Perspective stuck')
    await shot('perspective')
    const player=video(),fixed=seat()
    click('watchNow')
    await until(focus,'Focus unavailable')
    await progress('focus')
    await shot('focus')
    click('watchBack')
    await until(()=>!focus(),'Cannot exit focus')
    assert(video()===player&&seat()===fixed,'Lost seat or player on returning from focus')
    await shot('restored')
    click('exitArena')
    await until(inLobby,'Cannot return to lobby')
    await repeatOpening()
    click(q('button[data-hall="football"]'))
    click(q('button[data-capacity="6"]'))
    await until(()=>by('stage').dataset.venueTheme==='football'&&q('button[data-capacity="6"]').getAttribute('aria-pressed')==='true','Hall switch failed')
    await progress('new-hall')
    await shot('football')
    click('sitStart')
    await seated(null,6)
    assert(document.querySelectorAll('#seatMapRows button[data-seat]').length===6,'Wrong hall size')
    await progress('reentered')
    await shot('reentered')
    assert(seat()&&by('stage').dataset.venueTheme==='football','Lost new seat')
    assert(!lost&&draws>20,'WebGL lost')
    if(errors.length||issues.length)throw Error('Page or snapshot check failed')
    click('exitArena')
    await until(inLobby,'Cannot return for reload')
    await send('reopen')
  }
  addEventListener('DOMContentLoaded',()=>main().catch(async error=>{
    await send('failed',{reason:clipped(error),...info(),issues,errors:errors.slice(0,6),loader:clipped(by('soloLoad')?.textContent)})
  }),{once:true})
})()
