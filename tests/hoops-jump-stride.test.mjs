import test from 'node:test'
import assert from 'node:assert/strict'
import {createCourt,advanceCourt} from '../dist/court-world.mjs'
import {perform} from '../dist/court-skills.mjs'
import {athlete,animateAthlete} from '../dist/hoops-athlete.js'

test('a sprint into a block or rebound preserves both shoe paths across takeoff and landing',t=>{
  const {window,document}=globalThis
  t.after(()=>Object.assign(globalThis,{window,document}))
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop(){}}),
    createRadialGradient:()=>({addColorStop(){}}),
    measureText:()=>({width:60})
  },{get:(obj,key)=>obj[key]??(()=>{})})
  globalThis.window={devicePixelRatio:1}
  globalThis.document={createElement:()=>({getContext:()=>ctx,style:{}})}

  for(const kind of ['block','rebound'])for(let k=0;k<8;k++){
    const g=createCourt('basketball')
    const p=g.players[2]
    Object.assign(p,{simple:true,id:'p',dx:0,dz:-1,sprint:true,x:-4,z:-.7})
    const model=athlete(p),r=model.userData.sportRig
    model.rotation.y=Math.PI
    let last=null,maxStep=0,peak=0
    // 40 Hz simulation, 20 Hz network snapshots, 100 Hz display.
    function step(){
      advanceCourt(g,.025)
      advanceCourt(g,.025)
      for(let n=0;n<5;n++){
        const x=p.x+p.vx*n*.01,z=p.z+p.vz*n*.01
        const distance=Math.hypot(x-model.position.x,z-model.position.z)
        model.position.set(x,0,z)
        animateAthlete(model,p,g,g.time+.01*n,.01,distance)
        const feet=r.limbs.map(l=>l.shoe.position.clone())
        if(last&&p.started){
          for(const [i,foot] of feet.entries()){
            maxStep=Math.max(maxStep,last[i].distanceTo(foot))
            peak=Math.max(peak,foot.y)
          }
        }
        last=feet
      }
    }
    for(let t=0;t<11+k;t++)step()
    if(kind==='rebound')perform(g,g.players[0],'shoot',15)
    assert.ok(perform(g,p,'jump'))
    assert.equal(p.pose,kind)
    for(let t=0;t<18;t++)step()
    assert.ok(peak>.85,'both jumps must retain their full height')
    assert.ok(maxStep<.112,kind+' exceeded one frame of shoe travel at stride '+k+': '+maxStep)
  }
})
