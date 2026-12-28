import { printMatchShirt } from './court-shirt.js'
import { bindMatchKit } from './court-skin.js'
import { geometry } from './blender-kit.js'
import sports from './blender/sports.mjs'
import {overheadNames} from './nameplates.js';
import {followFootball} from './football-camera.js'
import {replayCamera} from './replay-camera.js'
import {poseCodec} from './pose-track.js'
import {RIM_Z} from './hoops-half.mjs'
import {releaseTime,passBall,reboundPosition,layupBall,dunkBall,finishTravel,jumperArc} from './hoops-air.mjs'
import {follow,meterPosition} from './hoops-camera.js'
import {athlete, animateAthlete} from './hoops-athlete.js';
import * as T from './vendor/three.js';
import { supporter } from './supporter.js';
import { buildStadium } from './court-stadium.js';
import { ballPosition } from './court-world.mjs';
import {animateFootball} from './football-athlete.js'
import {footballBall} from './football-motion.mjs'

import {playingSurface} from './playing-surface.js'

export function createCourtView(canvas, sport, Renderer, options = {}) {
  const settings={canvas,antialias:true,alpha:false,powerPreference:'high-performance'}
  const renderer=Renderer ? new Renderer(settings) : playingSurface(canvas)
  let poses=null
  renderer.setPixelRatio(options.pixelRatio||Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.shadowMap.enabled = !options.smooth;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene()
  // Each renderer attaches disposal listeners to geometries and materials.
  // Share a private copy within this match so closing the court leaves no
  // renderer attached to a persistent Blender, avatar or sprite resource.
  const localCopies = new Map()
  function localCopy(resource){
    if(!localCopies.has(resource))localCopies.set(resource,resource.clone())
    return localCopies.get(resource)
  }
  const names=overheadNames({
    add(sprite){
      sprite.geometry=localCopy(sprite.geometry)
      scene.add(sprite)
    }
  })
  scene.background = new T.Color(0x0a0a2e);
  scene.fog = new T.Fog(0x0a0a2e, 40, 120);

  // Use the same packing as Three's directional shadows. Owning the pass
  // lets us release its shader programs when a new renderer takes this canvas.
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  const updateArc=buildStadium(scene, sport)
  scene.traverse(obj=>{
    if(obj.isMesh)obj.customDepthMaterial=depth
    if(!obj.geometry?.userData.blender)return
    obj.geometry=localCopy(obj.geometry)
    if(obj.isInstancedMesh)obj.material=localCopy(obj.material)
  })

  /* ── lights ── */
  const ambLight = new T.AmbientLight(0xffffff, 0.5);
  scene.add(ambLight);
  const dirLight = new T.DirectionalLight(0xffffff, 1.0);
  dirLight.position.set(8, 20, 5);
  dirLight.castShadow = true;
  const shadowResolution=options.pixelRatio&&options.pixelRatio<1 ? 1024 : 2048
  dirLight.shadow.mapSize.set(shadowResolution,shadowResolution);
  dirLight.shadow.normalBias=.013;
  dirLight.shadow.bias=-.00008;
  dirLight.shadow.camera.left = -15;
  dirLight.shadow.camera.right = 15;
  dirLight.shadow.camera.top = 15;
  dirLight.shadow.camera.bottom = -15;
  scene.add(dirLight);

  /* ── camera ── */
  const camera = new T.PerspectiveCamera(50, 2, 0.5, 200);
  
  let camInit = false;

  /* ── constants ── */
  const isBB = sport === 'basketball';


  const protectedAreas=[{at:new T.Vector3(),radius:isBB?.15:.18}]
  if(isBB)protectedAreas.push({at:new T.Vector3(0,3.05,RIM_Z),radius:.34})
  /* ── ring under player ── */
  function makeRing(team) {
    const geo = new T.RingGeometry(.405, .458, 48);
    const col = team === 0 ? 0x39f3ff : 0xff8844;
    const mat = new T.MeshBasicMaterial({ color: col, side: T.DoubleSide, transparent: true, opacity: 0.7 });
    const mesh = new T.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.02;
    return { mesh, geo, mat };
  }

  /* ── ball geometry (shared) ── */
  let ballMesh = null;
  let ballShadowMesh = null;
  const shadowMap = new T.CanvasTexture(document.createElement('canvas'))
  const shade = shadowMap.image
  shade.width=shade.height=64
  const ctx=shade.getContext('2d'),fade=ctx.createRadialGradient(32,32,0,32,32,32)
  fade.addColorStop(0,'#091022ef');fade.addColorStop(.5,'#08132778');fade.addColorStop(1,'#09102200')
  ctx.fillStyle=fade;ctx.fillRect(0,0,64,64)
  shadowMap.colorSpace = T.SRGBColorSpace
  const shadowPlane = new T.PlaneGeometry(1,1).rotateX(-Math.PI/2)
  const shadow = new T.MeshBasicMaterial({map:shadowMap,transparent:true,opacity:.58,depthWrite:false})
  const footShadows = new T.InstancedMesh(shadowPlane,shadow,isBB?8:12)
  footShadows.frustumCulled=false
  footShadows.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(footShadows)
  const foot = new T.Object3D(), forward = new T.Vector3()
  function plantShadow(entry, i) {
    const rig = entry.model.userData.sportRig
    const legs = isBB ? rig.limbs : rig.legs
    for (let s=0;s<2;s++){
      const shoe = legs[s].shoe ?? legs[s].ankle
      shoe.updateWorldMatrix(true,false)
      foot.position.setFromMatrixPosition(shoe.matrixWorld)
      forward.setFromMatrixColumn(shoe.matrixWorld,2)
      const weight = 1-T.MathUtils.smoothstep(foot.position.y,.09,.57)
      foot.position.y=.008
      foot.rotation.y=Math.atan2(forward.x,forward.z)
      foot.translateZ(.045)
      foot.scale.set(.40*weight,1,.55*weight)
      foot.updateMatrix()
      footShadows.setMatrixAt(2*i+s,foot.matrix)
    }
  }

  function matchBall() {
    const shape=localCopy(geometry(sports, isBB ? 'hoopsBall' : 'matchBall'))
    const leather=new T.MeshStandardMaterial({vertexColors:true,roughness:isBB?.64:.48})
    const ball=new T.Mesh(shape,leather)
    ball.name=isBB?'basketball':'football'
    ball.scale.setScalar(isBB?.144:.18)
    if(isBB) {
      // The winding channels are part of the Blender mesh. Keep a single
      // fine equator inlay readable against the parquet on small screens.
      const equator=Array.from({length:48},(_,i)=>{
        const t=i*Math.PI/24
        return new T.Vector3(.996*Math.sin(t),0,.996*Math.cos(t))
      })
      ball.add(new T.LineLoop(new T.BufferGeometry().setFromPoints(equator),
                              new T.LineBasicMaterial({color:0x2d1722})))
    }
    return ball
  }

  /* ── per-slot cache ── */
  const slotCache = []; // { model, ring, targetX, targetZ, targetRotY, curX, curZ, curRotY, init }

  function ensureSlot(slot, p, selfId) {
    if (slotCache[slot]) return slotCache[slot];
    const uniform=p.id&&p.id===selfId?(options.uniform||0):0
    const model = isBB ? athlete(p,uniform) : supporter(slot);
    model.traverse(obj=>{
      if (obj.isMesh) obj.castShadow=!obj.material.transparent
      if (obj.name==='contact-shadow') obj.visible=false
    })
    model.userData.onFloor = true;

    let repaint=model.userData.reprint
    if(!isBB) {
      const jerseyColor=p.role==='keeper'
        ? (p.team?'#0ac492':'#ffe327')
        : (p.team?'#ff7928':'#236df2')
      model.userData.setAppearance({
        team: '自由配色', jerseyColor, gender: 'male',
        tone:['wheat','peach','cocoa','peach','cocoa','wheat'][slot],
        hair:['short','spiky','buzz','buzz','short','spiky'][slot],
        hairColor:['#201524','#754226','#20131a','#171d2f','#150f12','#422730'][slot],
        style: 'fan',uniform
      })
      repaint=printMatchShirt(model,p,uniform)
      // The printed shirt keeps its own draw call. Its source geometry
      // belongs to the avatar editor.
      model.traverseVisible(obj=>{
        if(obj.isMesh && obj.material?.map)obj.geometry=localCopy(obj.geometry)
      })
    }

    const ring = makeRing(p.team);
    scene.add(ring.mesh);

    scene.add(model);

    const entry = {
      model, ring, repaint,
      targetX: p.x || 0, targetZ: p.z || 0,
      targetRotY: 0,
      curX: p.x || 0, curZ: p.z || 0, curRotY: 0,
      init: false,
      prevDist: 0
    };
    slotCache[slot] = entry;
    return entry;
  }

  /* ── smooth helpers ── */
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ── ball state ── */
  let ballCurX = 0, ballCurY = 0.23, ballCurZ = 0;
  let ballInit = false;
  let ballRotX = 0, ballRotZ = 0;

  /* ── resize ── */
  function doResize() {
    const w = canvas.clientWidth || canvas.width;
    const h = canvas.clientHeight || canvas.height;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // adjust FOV for portrait vs landscape
    if (camera.aspect < 1) {
      camera.fov = 65;
      camera.position.y = Math.max(camera.position.y, 16);
    } else {
      camera.fov = 50;
    }
    camera.updateProjectionMatrix();
  }

  /* ── init ball mesh ── */
  function initBall() {
    if (ballMesh) return;
    ballMesh = matchBall();
    scene.add(ballMesh);
    ballShadowMesh = new T.Mesh(shadowPlane,shadow.clone());
    scene.add(ballShadowMesh);
  }

let lastW = 0, lastH = 0
let followRig={}, release=null, releaseArc=0, previousFlight=null, renderTime=-1
let lastSnapshot=-1, lastViewer=-1, wasLinedUp=false
function hoopsBall(g,now){
  const fl=g.ball.flight
  if(g.finish){
    const f=g.finish, age=now-f.start-f.duration
    if(f.kind==='dunk')return dunkBall(f,null,1+Math.max(0,age)/(f.duration-releaseTime(f)))
    return new T.Vector3(f.tx,Math.max(.145,3.05-age*4.6-4*age*age),f.tz)
  }
  if(!fl){
    previousFlight=null
    const entry=slotCache[g.ball.owner],owner=g.players[g.ball.owner]
    if(owner&&entry&&ballInit&&['block','rebound'].includes(owner.pose)&&now-owner.receivedAt<.118){
      if(entry.caughtAt!==owner.receivedAt){
        entry.caughtAt=owner.receivedAt
        const at=owner.catchPoint
        entry.caughtFrom=at?new T.Vector3(at.x,at.y,at.z):new T.Vector3(ballCurX,ballCurY,ballCurZ)
      }
      const t=Math.max(0,(now-owner.receivedAt)/.118)
      return entry.caughtFrom.clone().lerp(entry.held,t*(2-t))
    }
    return entry?.held || ballPosition(g)
  }
  const e=slotCache[fl.from],elapsed=now-fl.start
  if(fl.kind==='rebound')return reboundPosition(fl,now)
  const start=releaseTime(fl)
  if(previousFlight!==fl.start){
    previousFlight=fl.start
    release=null
  }
  if(elapsed<start)return e.held
  if(!release){
    release=e.held.clone()
    if(fl.kind==='shot')releaseArc=jumperArc(fl,release)
  }
  const u=Math.min(1,Math.max(0,(elapsed-start)/(fl.duration-start)))
  if(fl.kind==='pass')return passBall(fl,release,slotCache[fl.to].held,u)
  if(fl.kind==='layup')return layupBall(fl,release,u)
  if(fl.kind==='dunk')return dunkBall(fl,release,u)
  const arc=fl.kind==='shot'?releaseArc:.09
  const goal=new T.Vector3(fl.tx,fl.ty??3.05,fl.tz)
  const pos=release.clone().lerp(goal,u)
  pos.y+=4*u*(1-u)*arc
  return pos
}
function render(g, selfId, dt, gauge=null, replay=null) {
  // Reposition the whole lineup and the follow camera on the same frame.
  // A player who moved only a few centimetres is part of the reset too.
  const selfTeam=selfId ? g.players.find(p=>p.id===selfId) : undefined
  const viewer=selfTeam?.slot??-1
  const linedUp=g.reset>0&&!g.finish
  const resetView=(replay?.seek||!camInit||g.time<lastSnapshot||viewer!==lastViewer||(linedUp&&!wasLinedUp))
  if(resetView){
    camInit=false
    followRig={}
    renderTime=g.time
    if(replay){ballInit=false;release=null;previousFlight=null;ballRotX=ballRotZ=0}
  }
  lastSnapshot=g.time
  lastViewer=viewer
  wasLinedUp=linedUp
  // A short prediction horizon avoids a 20 Hz staircase on running players.
  if(!resetView)renderTime=Math.max(g.time,Math.min(g.time+.048,renderTime+dt))
  if(replay)renderTime=replay.t/1000
  const now=renderTime
  const ahead=Math.min(.046,Math.max(0,now-g.time))
  const cw = canvas.clientWidth || 1, ch = canvas.clientHeight || 1;
  if (cw !== lastW || ch !== lastH) { lastW = cw; lastH = ch; doResize(); }

  initBall();
  const drawn=!!(replay?.motion&&poses)
  const restoreView=drawn&&poses.apply(replay.motion)

  let selfX = 0, selfZ = 0, hasSelf = false;

  for (let i = 0; i < g.players.length; i++) {
    const p = g.players[i];
    const e = ensureSlot(p.slot, p, selfId);
    if(drawn){
      e.curX=e.model.position.x;e.curZ=e.model.position.z
      e.curRotY=e.model.rotation.y
      e.ring.mesh.visible=false
      plantShadow(e,i)
      if(p.id===selfId){hasSelf=true;selfX=e.curX;selfZ=e.curZ}
      continue
    }
    const snap=(resetView||!e.init||e.lastId!==p.id)

    e.lastId=p.id
    const printName=isBB&&!p.id?'':(p.name||'')
    if(e.repaint && e.printedName!==printName) {
      e.repaint(printName)
      e.printedName=printName
    }
    const ox = e.curX, oz = e.curZ;
    if (!e.init||snap) { e.curX = p.x; e.curZ = p.z; e.init = true; }
    else{
      const smooth=1-Math.exp(-(p.id===selfId?43:30)*dt)
      const lead=g.reset>0||p.bodyLoad>.32 ? 0 : ahead
      const fl=g.ball.flight
      let nextX=p.x+p.vx*lead,nextZ=p.z+p.vz*lead
      if((fl?.kind==='layup'||fl?.kind==='dunk')&&fl.from===p.slot&&g.reset<=0){
        const travel=finishTravel(fl,(now-fl.start)/fl.duration)
        const delta=travel-(fl.travel||0)
        nextX-=fl.x*delta
        nextZ+=(fl.tz-fl.z)*delta
      }
      e.curX=lerp(e.curX,nextX,smooth)
      e.curZ=lerp(e.curZ,nextZ,smooth)
    }

    if(replay){
      const next=replay.next?.players[i],mix=replay.mix
      e.curX=next?lerp(p.x,next.x,mix):p.x
      e.curZ=next?lerp(p.z,next.z,mix):p.z
    }
    const dist = snap?0:Math.hypot(e.curX - ox, e.curZ - oz);
    if(isBB){
      const owner=g.players[g.ball.owner]
      const isGuarding=owner&&owner.team!==p.team&&!g.finish&&p.pose!=='shot'
      let ax=-p.x,az=RIM_Z-p.z
      const speed=Math.hypot(p.vx,p.vz)
      // A shuffle or a collision can move the feet without turning the torso.
      const running=T.MathUtils.smoothstep(speed,.72,2.38)*
        (1-T.MathUtils.smoothstep(p.bodyLoad||0,.16,.52))
      if(isGuarding){
        let gap=Math.max(.1,Math.hypot(owner.x-p.x,owner.z-p.z))
        ax=(owner.x-p.x)/gap
        az=(owner.z-p.z)/gap
        // A weak-side defender opens up to see the nearby cutter and the ball.
        const wing=!p.id&&g.players.find(q=>q.team===owner.team&&q!==owner)
        if(wing){
          const near=Math.max(.1,Math.hypot(wing.x-p.x,wing.z-p.z))
          const focus=.78*T.MathUtils.smoothstep(gap-near,.45,2.2)
          ax=lerp(ax,(wing.x-p.x)/near,focus)
          az=lerp(az,(wing.z-p.z)/near,focus)
          gap=lerp(gap,near,focus)
        }
        const chase=T.MathUtils.smoothstep(gap,2.35,4.35)*running
        ax=lerp(ax,p.vx/Math.max(.1,speed),chase)
        az=lerp(az,p.vz/Math.max(.1,speed),chase)
      }
      else if(g.ball.flight?.kind==='pass'&&g.ball.flight.to===p.slot){ax=g.ball.flight.x-p.x;az=g.ball.flight.z-p.z}
      else if(p.pose==='pass'&&g.ball.flight?.to>=0){ax=g.ball.flight.tx-p.x;az=g.ball.flight.tz-p.z}
      else if((p.pose==='block'||p.pose==='rebound')&&owner!==p){
        ax=ballCurX-p.x;az=ballCurZ-p.z
      }
      else if(owner===p && p.brace && p.pose==='idle'){
        ax+=p.vx*.11
      }
      else if(owner!==p && running>0 && p.pose==='idle'){
        const distance=Math.max(.1,Math.hypot(ax,az))
        ax=lerp(ax/distance,p.vx/speed,running)
        az=lerp(az/distance,p.vz/speed,running)
      }else if(owner===p&&p.pose==='idle'&&!p.gather){
        const distance=Math.max(.1,Math.hypot(ax,az))
        const blend=Math.min(1,speed/2.5)
        ax=ax/distance+p.vx*.195*blend
        az=az/distance+p.vz*.085*blend
      }
      const yaw=Math.hypot(ax,az)<.22 ? (snap?Math.PI:e.curRotY) : Math.atan2(ax,az)
      if(snap){
        e.curRotY=yaw
        e.yawRate=0
        const rig=e.model.userData.sportRig
        rig.lastYaw=yaw
        rig.twist=0
      }else{
        const diff=yaw-e.curRotY
        const error=Math.atan2(Math.sin(diff),Math.cos(diff))
        const airborne=p.pose==='block'||p.pose==='rebound'
        const limit=airborne?6:10
        const rate=Math.max(-limit,Math.min(limit,error*(airborne?8:13)))
        e.yawRate=lerp(e.yawRate,rate,1-Math.exp(-24*dt))
        const step=e.yawRate*dt
        if(Math.abs(error)<1e-6||step*error>=error*error){
          e.curRotY+=error
          e.yawRate=0
        }else e.curRotY+=step
      }
      e.model.position.set(e.curX,0,e.curZ)
      e.model.rotation.set(0,e.curRotY,0)
      e.held=animateAthlete(e.model,p,g,now,dt,dist)
    }else{
      const angle=Math.atan2(p.faceX??0,p.faceZ??(p.team?1:-1))
      const diff=angle-e.curRotY
      const fl=g.ball.flight
      const contact=fl?.from===p.slot&&now>=fl.start+fl.contact-.022
      const rate=fl?.from===p.slot?64:32
      e.curRotY+=Math.atan2(Math.sin(diff),Math.cos(diff))*(snap||contact?1:1-Math.exp(-rate*dt))
      e.model.position.set(e.curX,0,e.curZ)
      e.model.rotation.set(0,e.curRotY,0)
      animateFootball(e.model,p,g,now,dt,dist)
    }
    // Football adds boots and goalkeeper gloves during its first pose.
    if (!e.skin){
      e.skin=bindMatchKit(e.model,isBB)
      e.model.traverseVisible(o=>{if(o.isMesh)o.customDepthMaterial=depth})
    }
    plantShadow(e,i)
    const isSelf = p.id === selfId && selfId !== '';
    e.ring.mesh.visible = isSelf&&!replay;
    if (isSelf) e.ring.mesh.position.set(e.model.position.x, .025, e.model.position.z);
    if(p.id&&!replay){
      const chars=Array.from(p.name||'')
      const max=cw<520?5:cw<850?8:12
      const name=chars.length>max?chars.slice(0,max-1).join('')+'…':p.name
      names.add(e.model,name,isSelf,p.team?'#ff984b':'#69b1ff')
    }
    if (isSelf) { hasSelf = true; selfX = e.curX; selfZ = e.curZ; }
  }

  footShadows.instanceMatrix.needsUpdate=true
  // ball
  const bp = drawn?ballMesh.position:isBB ? hoopsBall(g,now) : footballBall(g,now)
  if(isBB)ballRotX+=dt*(g.ball.flight?12:4)
  else if(ballInit&&!resetView){
    const spin=(g.ball.flight?.kind==='kick'?.38:1)/.18
    ballRotX+=(bp.z-ballCurZ)*spin
    ballRotZ-=(bp.x-ballCurX)*spin
  }
  ballCurX=bp.x;ballCurY=bp.y;ballCurZ=bp.z;ballInit=true
  ballMesh.position.set(bp.x,bp.y,bp.z)
  if(!drawn)ballMesh.rotation.set(ballRotX,0,ballRotZ)
  if (ballShadowMesh) {
    ballShadowMesh.position.set(ballMesh.position.x, 0.01, ballMesh.position.z);
    const height = Math.max(0,ballCurY-(isBB?.144:.18))
    const sc = (isBB?.42:.54)*(1+Math.min(1,height*.45))
    ballShadowMesh.material.opacity=.82/(1+height*2)
    ballShadowMesh.scale.set(sc,1,sc);
  }

  // camera
  const camDir=!isBB&&(replay?.close?replay.clip.side:selfTeam?.team)===1?-1:1
  if(replay?.close){
    replayCamera(camera,followRig,replay.clip,bp,dt)
    camInit=true
  }else if(restoreView){
    camera.updateMatrixWorld(true)
    camInit=true
  }else if(isBB && hasSelf){
    // Use the holder centre, never the bouncing ball, to drive the follow camera.
    const holder=slotCache[g.ball.owner]
    const bx=holder&&!g.finish?holder.curX:ballCurX
    const bz=holder&&!g.finish?holder.curZ:ballCurZ
    follow(camera,followRig,selfTeam,selfX,selfZ,bx,bz,g,dt,false,0,ch,ballCurY)
    meterPosition(camera,gauge,selfX,selfZ,cw,ch,followRig,slotCache)

    camInit=true
  }else{
    // Track the runner, not each alternating touch. Open out progressively
    // on long passes without changing the direction of play.
    const holder=g.finish?null:slotCache[g.ball.owner]
    const bx=holder?.curX??ballCurX,bz=holder?.curZ??ballCurZ
    const x=hasSelf?selfX:bx,z=hasSelf?selfZ:bz
    followFootball(camera,followRig,selfTeam,x,z,bx,bz,dt,g)
    camInit=true
  }
  for (const {side,items} of scene.userData.nearPosts || []) {
    const near=side===camDir
    for(const obj of items) {
      const net=obj.isLineSegments
      obj.material.transparent=near||!!net
      obj.material.opacity=near?(net?.048:.12):(net?.59:1)
      obj.material.depthWrite=!obj.material.transparent
      obj.castShadow=!near&&!net
    }
  }

  if(!replay&&options.motion&&(g.reset<=0||g.finish?.points>0)){
    poses??=poseCodec(slotCache,ballMesh,camera)
    options.motion(now*1000,poses.capture,!!g.finish)
  }
  scene.userData.scoreRibbon(g,now)
  scene.userData.frameStands(camera,camDir)
  updateArc?.(g,now)
  scene.userData.updateNets?.(g,now)
  protectedAreas[0].at.copy(ballMesh.position)
  names.draw(camera,canvas.clientHeight||canvas.height,protectedAreas);
  renderer.render(scene, camera);
}

function dispose() {
  names.clear();
  for (let i = 0; i < slotCache.length; i++) {
    const e = slotCache[i];
    if (!e) continue;
    e.skin?.skeleton.dispose()
    if(isBB)e.model.traverse(o=>{
      if(o.isMesh){o.geometry.dispose();o.material.map?.dispose();o.material.dispose()}
    })
    else {
      // Custom football strips, their printed back and the combined body
      // belong to this view. Shared supporter kit resources stay cached.
      e.skin?.geometry.dispose()
      e.skin?.material.dispose()
      e.model.traverse(o=>{if(o.material?.map)o.material.dispose()})
    }
    scene.remove(e.model);
    scene.remove(e.ring.mesh);
    e.ring.mesh.geometry.dispose();
    e.ring.mesh.material.dispose();
  }
  slotCache.length = 0;

  const disposed = new Set()
  function release(item) {
    if(!item || disposed.has(item)) return
    disposed.add(item)
    item.dispose()
  }
  scene.traverse(obj => {
    if(obj.isInstancedMesh) release(obj)
    release(obj.geometry)
    const materials=Array.isArray(obj.material)?obj.material:[obj.material]
    for(const m of materials){
      if(m){
        release(m.map)
        release(m)
      }
    }
  })
  // Names and players have already been removed from the scene above.
  for(const item of localCopies.values())release(item)
  localCopies.clear()
  depth.dispose()
  dirLight.shadow.dispose()
  renderer.resetState?.()
  if(Renderer)renderer.dispose()
  else{
    renderer.renderLists.dispose()
    renderer.info.reset()
    renderer.setDrawingBufferSize(1,1,1)
  }
  poses=null
}

// HUD coordinates are CSS pixels, using the same camera and smoothed poses
// that were just rendered. Sampling never mutates a snapshot or adds a draw call.
const point=new T.Vector3()
function project(x,y,z) {
  point.set(x,y,z).project(camera)
  if(!Number.isFinite(point.x+point.y+point.z)||Math.abs(point.z)>1)return null
  return {x:(point.x+1)*lastW/2,y:(1-point.y)*lastH/2,w:lastW,h:lastH}
}
function feet(slot) {
  const actor=slotCache[slot]
  return actor?project(actor.curX,.03,actor.curZ):null
}
function refresh({pixelRatio,smooth}){
  if(pixelRatio)renderer.setPixelRatio(pixelRatio)
  renderer.shadowMap.enabled=!smooth
  lastW=lastH=0
}
return { render, dispose, project, feet, refresh };
}
