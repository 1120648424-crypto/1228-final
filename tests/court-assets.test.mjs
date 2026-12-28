import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {geometry} from '../dist/blender-kit.js'
import sports from '../dist/blender/sports.mjs'
import {bindMatchKit} from '../dist/court-skin.js'
import {supporter} from '../dist/supporter.js'
import {athlete,animateAthlete} from '../dist/hoops-athlete.js'
import {animateFootball} from '../dist/football-athlete.js'
import {createCourtView} from '../dist/court-view.js'
import {createCourt} from '../dist/court-world.mjs'

function surfaces(t){
  const {window,document,Image}=globalThis
  t.after(()=>Object.assign(globalThis,{window,document,Image}))
  const ctx=new Proxy({
    measureText:()=>({width:56}),
    createLinearGradient:()=>({addColorStop(){}}),
    createRadialGradient:()=>({addColorStop(){}})
  },{get:(target,k)=>target[k]??(()=>{})})
  globalThis.window={devicePixelRatio:1}
  globalThis.Image=class{}
  globalThis.document={createElement:()=>({style:{},getContext:()=>ctx})}
}

for(const name of ['matchBall','hoopsBall']){
  test(name+' is a closed, outward-facing unit shell, including the seams',()=>{
    const g=geometry(sports,name)
    const vertex=i=>new T.Vector3().fromBufferAttribute(g.attributes.position,g.index.getX(i))
    const edges=new Map()
    // Vertices are split at material boundaries. The geometric endpoints,
    // including those on either side of a coloured inlay, must still agree.
    for(let i=0;i<g.index.count;i+=3){
      const a=vertex(i),b=vertex(i+1),c=vertex(i+2)
      assert.ok(b.clone().sub(a).cross(c.clone().sub(a)).dot(a)>0)
      for(const [u,v] of [[a,b],[b,c],[c,a]]){
        assert.ok(u.length()>.98 && u.length()<1.0001)
        const key=[u.toArray().join(','),v.toArray().join(',')].sort().join('|')
        edges.set(key,(edges.get(key)||0)+1)
      }
    }
    assert.ok(edges.size>0)
    for(const count of edges.values())assert.equal(count,2)
  })
}

for(const sport of ['basketball','football']){
  const hoops=sport==='basketball'
  test(sport+' shoe vertices track the original ankle through a second pose',t=>{
    surfaces(t)
    const g=createCourt(sport),p=g.players[hoops?0:2]
    const model=hoops?athlete(p):supporter(p.slot)
    model.userData.setAppearance?.({team:'自由配色',style:'fan'})
    const animate=hoops?animateAthlete:animateFootball
    model.position.set(p.x,0,p.z)
    animate(model,p,g,0,.016,0)
    const rig=model.userData.sportRig
    const ankle=hoops?rig.limbs[0].shoe:rig.legs[0].ankle
    const shoe=ankle.children[0]
    const skin=bindMatchKit(model,hoops,true)
    assert.equal(shoe.visible,false)
    const source=()=>new T.Vector3().fromBufferAttribute(shoe.geometry.attributes.position,3)
      .applyMatrix4(shoe.matrixWorld)
    const v=new T.Vector3()
    const at=i=>skin.applyBoneTransform(i,v.fromBufferAttribute(skin.geometry.attributes.position,i))
      .applyMatrix4(skin.matrixWorld)
    const start=source()
    let closest=Infinity,marker
    for(let i=0;i<skin.geometry.attributes.position.count;i++){
      const d=at(i).distanceTo(start)
      if(d<closest){closest=d;marker=i}
    }
    assert.ok(closest<1e-5)
    model.position.x+=.8
    model.rotation.y+=.78
    g.time=.2
    Object.assign(p,{vx:2.1,pose:hoops?'block':'dive',started:0,until:.55})
    animate(model,p,g,g.time,.016,.04)
    model.updateMatrixWorld(true)
    assert.ok(source().distanceTo(start)>.3)
    assert.ok(at(marker).distanceTo(source())<1e-5)
    skin.userData.restore()
    skin.userData.restore()
    assert.equal(shoe.visible,true)
    assert.equal(skin.parent,null)
    assert.ok(skin.skeleton.bones.every(b=>!b.parent))
  })

  test(sport+' uses one bound body per player and restores every visible seat after a pan',t=>{
    surfaces(t)
    let scene,camera
    class Capture {
      shadowMap={}
      setPixelRatio(){}
      setSize(){}
      render(s,c){scene=s;camera=c;s.updateMatrixWorld(true)}
      dispose(){}
    }
    const view=createCourtView({clientWidth:1440,clientHeight:900},sport,Capture)
    t.after(()=>view.dispose())
    const g=createCourt(sport)
    g.players[0].id='home'
    view.render(g,'home',.016)
    let players=0,meshes=0,triangles=0
    scene.traverseVisible(o=>{
      if(o.isSkinnedMesh)players++
      if(!o.isMesh)return
      meshes++
      triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)*(o.count??1)/3
    })
    assert.equal(players,g.players.length)
    // Upper bounds include all off-screen meshes, and exclude the shadow pass.
    assert.ok(meshes<90 && triangles<160000,JSON.stringify({meshes,triangles}))
    function fans(){
      const list=[]
      scene.traverseVisible(o=>{
        if(!o.isInstancedMesh || !o.name.startsWith('fan'))return
        for(let i=0;i<o.count;i++){
          const matrix=new T.Matrix4(),tint=new T.Color()
          o.getMatrixAt(i,matrix)
          o.getColorAt(i,tint)
          list.push([o.name,...matrix.elements,...tint.toArray()].join(','))
        }
      })
      return list.sort()
    }
    const home=fans()
    const gallery=[]
    scene.traverse(o=>{
      if(o.isInstancedMesh&&o.name.startsWith('fan'))gallery.push(o)
    })
    assert.equal(gallery.length,5,'one shared draw per crowd pose and kit')
    assert.ok(home.length>30)
    assert.equal(new Set(home).size,home.length)
    const uploads=()=>gallery.map(o=>[o.instanceMatrix.version,o.instanceColor.version])
    const initial=uploads()
    for(let i=0;i<10;i++)scene.userData.frameStands(camera,1)
    assert.deepEqual(uploads(),initial)
    const reverse=camera.clone()
    reverse.position.z*=-1
    reverse.lookAt(0,1,4)
    scene.userData.frameStands(reverse,-1)
    assert.notDeepEqual(fans(),home)
    // Walk along both touchlines and change aspect ratio. A seat outside
    // today's frustum must retain its original transform and shirt colour.
    for(const aspect of [.41,.74,1.7,2.1]){
      reverse.aspect=aspect
      reverse.updateProjectionMatrix()
      for(const x of [-5,-2,0,2,5]){
        reverse.position.set(x,5,8)
        reverse.lookAt(x,1,-6)
        scene.userData.frameStands(reverse,1)
        const visible=fans()
        assert.equal(new Set(visible).size,visible.length)
        assert.ok(visible.length>35)
      }
    }
    scene.userData.frameStands(camera,1)
    assert.deepEqual(fans(),home)
  })
}
