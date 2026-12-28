// Loaded as an async initializer by Playwright. The probe instruments the
// test page only. All cameras, seat routes, projection and fans are real.
async () => {
  const T=await import('/vendor/three.js')
  const {initScene}=await import('/scene.js')
  const {roomForCapacity}=await import('/venue-layout.mjs')
  const stage=document.querySelector('#stage'),screen=document.querySelector('#screen')
  const poster=new Image()
  poster.src='/assets/poster.jpg'
  await poster.decode()
  screen.style.backgroundImage='url("'+poster.src+'")'

  // Preserve the last draw for readPixels while the production loop is idle.
  const get=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(type,options){
    const opts=type.startsWith('webgl')?{...options,preserveDrawingBuffer:true}:options
    return get.call(this,type,opts)
  }
  let draws=0,camera,aperture,gl,info
  const update=T.Scene.prototype.updateMatrixWorld
  T.Scene.prototype.updateMatrixWorld=function(...args){
    if(!aperture){
      aperture=this.children.find(c=>c.isMesh&&c.material.opacity===0&&c.material.blending===T.NoBlending)
      if(aperture){
        const old=this.onAfterRender
        this.onAfterRender=function(renderer,scene,cam,...args){
          draws++
          camera=cam
          gl=renderer.getContext()
          info={calls:renderer.info.render.calls,triangles:renderer.info.render.triangles}
          return old?.call(this,renderer,scene,cam,...args)
        }
        T.Scene.prototype.updateMatrixWorld=update
      }
    }
    return update.apply(this,args)
  }
  const api=initScene(stage,screen)
  HTMLCanvasElement.prototype.getContext=get
  const frame=()=>new Promise(r=>requestAnimationFrame(r))
  const settle=async()=>{for(let i=0;i<4;i++)await frame()}
  api.catEnabled(false)
  api.enableFans(true)
  api.setVisible(true)
  await settle()
  window.closeScene=()=>api.dispose()
  // Sample the fully composited CSS and WebGL screenshot too. A clear
  // aperture alone cannot distinguish a working poster from a black screen.
  const sample=document.createElement('canvas')
  const ctx=sample.getContext('2d',{willReadFrequently:true})
  let pixels
  window.checkComposite=async(encoded)=>{
    const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0))
    const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}))
    sample.width=image.width;sample.height=image.height
    ctx.drawImage(image,0,0)
    image.close()
    const rgb=ctx.getImageData(0,0,sample.width,sample.height).data
    let sum=0,bright=0,max=0
    for(const [x,y] of pixels){
      const i=4*(x+y*sample.width)
      const light=(rgb[i]*.2126+rgb[i+1]*.7152+rgb[i+2]*.0722)
      sum+=light;max=Math.max(max,light)
      if(light>=32)bright++
    }
    const mean=sum/pixels.length
    return {mean:Math.round(mean*10)/10,peak:Math.round(max),bright,
      black:!Number.isFinite(mean)||mean<16||max<55||bright<pixels.length*.15}
  }
  window.measure=async({cap,theme,key,mode})=>{
    const room=roomForCapacity(cap)
    const seat=key.startsWith('seat')?room.seats[Number(key.slice(4))]:null
    const same=seat&&api.state().seatedSeat===seat.label&&stage.dataset.venueTheme===theme
    if(!same&&api.state().seatedSeat)api.reset()
    api.setVenue(theme,cap)
    api.setLobby(key==='lobby')
    api.setThirdPerson(mode==='third')
    if(seat&&!same){
      let timeout
      try{
        const deadline=new Promise((_,reject)=>{
          timeout=setTimeout(()=>reject(Error('Seat route timed out')),15000)
        })
        if(!await Promise.race([api.goToSeat(seat.index),deadline])||api.state().seatedSeat!==seat.label)
          throw Error('Seat route did not arrive at '+seat.label)
      }finally{clearTimeout(timeout)}
    }
    const before=draws
    api.refreshNames()
    await settle()
    if(!camera||!aperture||draws===before||!info.calls)throw Error('Missing WebGL frame')
    if((mode==='third')!==api.thirdPerson())throw Error('Perspective did not change')
    const count=draws
    await settle()
    if(gl.isContextLost())throw Error('WebGL context lost')
    const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight
    if(!w||!h||w!==innerWidth||h!==innerHeight)throw Error('Unexpected viewport '+w+' × '+h)
    const data=new Uint8Array(w*h*4)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)
    if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL readback failed')
    if(!data[3]&&!data[4*w-1]&&!data[data.length-1])throw Error('Blank framebuffer')
    let points=0,covered=0,offscreen=0,borderAdjusted=0
    let visibleBox=[Infinity,Infinity,-Infinity,-Infinity]
    const blocked=[],probe=new T.Vector3()
    const project=(u,v)=>probe.set(u,v,0).applyMatrix4(aperture.matrixWorld).project(camera)
    const corners=[]
    let margin=Infinity
    for(const u of [-.5,.5])for(const v of [-.5,.5]){
      const p=project(u,v),x=(1+p.x)*w/2,y=(1-p.y)*h/2
      if(!Number.isFinite(x+y+p.z)||Math.abs(p.z)>1)throw Error('Invalid screen projection')
      corners.push([x,y])
      margin=Math.min(margin,x,w-x,y,h-y)
    }
    const outline=[corners[0],corners[1],corners[3],corners[2]]
    const edges=outline.map(([x,y],i)=>{
      const [endX,endY]=outline[(i+1)%4]
      const nx=y-endY,ny=endX-x
      return {x,y,nx,ny,radius:(Math.abs(nx)+Math.abs(ny))/2}
    })
    pixels=[]
    for(let i=0;i<33;i++)for(let j=0;j<19;j++){
      const p=project((i/32-.5)*.86,(j/18-.5)*.86)
      const x=Math.floor((1+p.x)*w/2),y=Math.floor((1-p.y)*h/2)
      if(x>=0&&x<w&&y>=0&&y<h)pixels.push([x,y])
    }
    for(let i=0;i<=64;i++)for(let j=0;j<=36;j++){
      // Inset by about one percent on each edge to avoid multisample and
      // CSS subpixel edge blending. Node tests also trace the exact corners.
      const p=project((i/64-.5)*.98,(j/36-.5)*.978)
      const x=Math.floor((1+p.x)*w/2),y=Math.floor((1+p.y)*h/2)
      visibleBox=[Math.min(visibleBox[0],x),Math.min(visibleBox[1],h-y),Math.max(visibleBox[2],x),Math.max(visibleBox[3],h-y)]
      if(!Number.isFinite(x+y+p.z)||x<0||x>=w||y<0||y>=h||Math.abs(p.z)>1){offscreen++;continue}
      points++
      // On a tiny projected screen the sampled pixel can straddle the
      // aperture. Move that pixel one step inside along the face normal,
      // based only on the projected geometry, before reading any alpha.
      let sx=x,sy=h-1-y
      for(const e of edges){
        if((sx+.5-e.x)*e.nx+(sy+.5-e.y)*e.ny>=e.radius)continue
        if(Math.abs(e.nx)>Math.abs(e.ny))sx+=Math.sign(e.nx)
        else sy+=Math.sign(e.ny)
      }
      if(sx!==x||sy!==h-1-y)borderAdjusted++
      if(sx<0||sx>=w||sy<0||sy>=h||data[((h-1-sy)*w+sx)*4+3]>34){
        covered++
        if(blocked.length<6)blocked.push([i,j])
      }
    }
    const bounds=screen.getBoundingClientRect()
    const screenBox=[bounds.left,bounds.top,bounds.right,bounds.bottom].map(Math.round)
    // Fail if the canvas is transparent but the CSS media element is absent.
    const aligned=screen.isConnected&&bounds.width>0&&bounds.height>0&&
      visibleBox.every((px,i)=>Math.abs(px-screenBox[i])<.038*Math.max(bounds.width,bounds.height)+3)
    return {cap,theme,key,mode,seat:api.state().seatedSeat??null,w,h,...info,points,covered,offscreen,blocked,
      corners:corners.map(p=>p.map(n=>+n.toFixed(3))),margin:+margin.toFixed(3),borderAdjusted,
      eye:camera.position.toArray(),fov:+camera.fov.toFixed(4),
      visibleBox,screenBox,aligned,fans:api.supporterCount(),idle:draws-count}
  }
}
