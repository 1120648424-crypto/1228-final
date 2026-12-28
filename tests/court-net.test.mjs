import test from 'node:test'
import assert from 'node:assert/strict'
import {Line3,Vector3} from '../dist/vendor/three.js'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {createCourtView} from '../dist/court-view.js'
import {perform} from '../dist/court-skills.mjs'
import {footballBall} from '../dist/football-motion.mjs'

function court(t,sport){
  const {window,document,Image}=globalThis
  t.after(()=>Object.assign(globalThis,{window,document,Image}))
  const ctx=new Proxy({measureText:()=>({width:60}),
    createLinearGradient:()=>({addColorStop(){}}),
    createRadialGradient:()=>({addColorStop(){}})
  },{get:(o,k)=>o[k]??(()=>{})})
  globalThis.window={devicePixelRatio:1}
  globalThis.document={createElement:()=>({getContext:()=>ctx,style:{}})}
  globalThis.Image=class{}
  let scene
  class Capture{
    shadowMap={}
    setSize(){}
    setPixelRatio(){}
    render(s){scene=s}
    dispose(){}
  }
  const view=createCourtView({clientWidth:1280,clientHeight:800},sport,Capture)
  t.after(()=>view.dispose())
  const g=createCourt(sport)
  g.players[0].id='home'
  view.render(g,'home',.01)
  return {g,scene,view}
}

// Find the closest point on each actual cord, not only on the knots.
function clearance(net,ball){
  const point=new Vector3().copy(ball).sub(net.position)
  const {index,attributes:{position}}=net.geometry
  const line=new Line3(),closest=new Vector3()
  let best=Infinity
  for(let i=0;i<index.count;i+=2){
    line.start.fromBufferAttribute(position,index.getX(i))
    line.end.fromBufferAttribute(position,index.getX(i+1))
    line.closestPointToPoint(point,true,closest)
    best=Math.min(best,point.distanceToSquared(closest))
  }
  return Math.sqrt(best)
}

for(const kind of ['dunk','layup','shot'])test(kind+' pulls the net down on the ball clock and settles before restart',t=>{
  const {g,scene,view}=court(t,'basketball')
  const net=scene.getObjectByName('basketball-net'),rim=scene.userData.hoop
  const ball=scene.getObjectByName('basketball')
  const pos=net.geometry.attributes.position,home=pos.array.slice()
  assert.equal(pos.count,84)
  assert.equal(net.geometry.index.count,280)
  const p=g.players[0]
  Object.assign(p,{x:-1.25,z:kind==='shot'?-.65:-6.71,vz:kind==='dunk'?-3:0,sprint:kind==='dunk',simple:true})
  assert.ok(perform(g,p,'shoot',100))
  const f=g.ball.flight
  assert.equal(f.kind,kind)
  let low=0,high=0,tilt=0,minGap=Infinity
  for(let i=0;i<Math.ceil((f.duration+.59)*100);i++){
    advanceCourt(g,.01)
    view.render(g,'home',.01)
    if(g.time<.48)assert.equal(pos.version,0)
    if(kind!=='dunk'&&!g.finish)assert.equal(pos.version,0)
    if(g.time>(kind==='dunk'?.53:f.duration-.09)){
      minGap=Math.min(minGap,clearance(net,ball.position))
    }
    const drop=home[211]-pos.getY(70)
    low=Math.max(low,drop);high=Math.min(high,drop)
    const pitch=rim.rotation.x-Math.PI/2
    if(pitch>0&&kind==='dunk'&&!g.finish)tilt=Math.max(tilt,pitch)
    assert.ok(Math.abs(rim.position.y+.31*Math.sin(pitch)-3.05)<1e-8)
    if(kind!=='dunk')assert.equal(pitch,0)
  }
  if(kind==='dunk')assert.ok(tilt>.115)
  assert.ok(low>(kind==='dunk'?.16:.125)&&high<-.032)
  assert.ok(minGap>=.144)
  assert.equal(rim.rotation.x,Math.PI/2)
  assert.deepEqual(pos.array,home)
  assert.ok(g.score[0]>0)
  const version=pos.version
  for(let i=0;i<30;i++)scene.userData.updateNets(g,g.time+i*.01)
  assert.equal(pos.version,version)
})

for(const slot of [0,3])test('a scored shot moves only its own goal, with clearance and pinned edges, slot '+slot,t=>{
  const {scene}=court(t,'football')
  const ends=scene.children.filter(o=>o.name==='football-net')
  const [net,opposite]=slot?ends.reverse():ends
  const pos=net.geometry.attributes.position,home=pos.array.slice()
  assert.equal(pos.count,1040)
  assert.equal(net.geometry.index.count,3914)
  const side=slot?1:-1
  for(const [power,dx,z] of [[100,1,6.5],[82,-.18,8.7],[65,-1,5.8]]){
    const g=createCourt('football'),p=g.players[slot],keeper=g.players[slot?2:5]
    g.ball.owner=slot
    Object.assign(p,{x:1.93*Math.sign(dx),dx,z:z*side})
    keeper.x=dx>0?-2.35:2.35
    assert.ok(perform(g,p,'shoot',power))
    const before=pos.version
    for(let i=0;i<70&&!g.finish;i++){
      advanceCourt(g,.025)
      scene.userData.updateNets(g,g.time)
      assert.equal(pos.version,before)
    }
    const f=g.finish
    assert.equal(f.points,1)
    const stored=JSON.stringify(g)
    let peak=0,back=0,place=0,minGap=Infinity
    const vertex=new Vector3()
    for(let j=0;j<=130;j++){
      const now=f.start+f.duration+j*.005
      scene.userData.updateNets(g,now)
      const version=pos.version
      scene.userData.updateNets(g,now)
      assert.equal(pos.version,version)
      assert.equal(opposite.geometry.attributes.position.version,0)
      minGap=Math.min(minGap,clearance(net,footballBall(g,now)))
      for(let i=0;i<pos.count;i++){
        const offset=side*(pos.getZ(i)-home[i*3+2])
        if(offset>peak){peak=offset;place=pos.getX(i)}
        back=Math.min(back,offset)
        if(i>=578||pos.getY(i)===0||Math.abs(pos.getX(i))===2.5)assert.ok(offset===0)
        else assert.ok(net.geometry.boundingSphere.containsPoint(vertex.fromBufferAttribute(pos,i)))
      }
    }
    assert.ok(Math.abs(place-f.tx)<.24)
    assert.ok(peak>.08&&back<-.002)
    assert.ok(minGap>=.18,'minimum distance to a strand was '+minGap)
    assert.deepEqual(pos.array,home)
    assert.equal(JSON.stringify(g),stored)
    scene.userData.updateNets({ball:{}},g.time+1)
  }
})

test('a miss, a saved shot and idle frames do not touch the net buffers',t=>{
  const {scene}=court(t,'football')
  const nets=scene.children.filter(q=>q.name==='football-net')
  for(const miss of [true,false]){
    const g=createCourt('football')
    Object.assign(g.players[0],{x:0,z:-6.8,dx:miss?1:0})
    assert.ok(perform(g,g.players[0],'shoot',miss?20:100))
    for(let i=0;i<115;i++){
      advanceCourt(g,.025)
      scene.userData.updateNets(g,g.time)
    }
    assert.deepEqual(g.score,[0,0])
    assert.equal(g.ball.owner,5)
  }
  for(const net of nets)assert.equal(net.geometry.attributes.position.version,0)
})

test('a missed dunk and the ensuing rebound leave the untouched basket still',t=>{
  const {g,scene,view}=court(t,'basketball')
  const p=g.players[0]
  Object.assign(p,{x:1.05,z:-6.75,vz:-3,sprint:true,simple:true})
  assert.ok(perform(g,p,'shoot',25))
  assert.equal(g.ball.flight.kind,'dunk')
  assert.equal(g.ball.flight.points,0)
  const pos=scene.getObjectByName('basketball-net').geometry.attributes.position
  for(let i=0;i<65;i++){
    advanceCourt(g,.025)
    view.render(g,'home',.025)
    assert.equal(pos.version,0)
    assert.equal(scene.userData.hoop.rotation.x,Math.PI/2)
  }
  assert.deepEqual(g.score,[0,0])
})
