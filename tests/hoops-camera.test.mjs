import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from '../dist/vendor/three.js'
import {follow} from '../dist/hoops-camera.js'
import {createCourt} from '../dist/court-world.mjs'
import {RIM_Z} from '../dist/hoops-half.mjs'

const sizes=[[320,740],[390,844],[430,908],[612,820],[650,360],[844,390],[1280,720],[1440,900]]

test('portrait opening keeps the outlet visible with a readable home player',()=>{
  for(const [w,h] of sizes.filter(([w,h])=>w<h)){
    const g=createCourt('basketball'),[me,mate]=g.players
    const camera=new PerspectiveCamera(65,w/h,.5,200)
    follow(camera,{},me,me.x,me.z,me.x,me.z,g,1/60,false,0,h,1.1)
    const head=new Vector3(me.x,1.88,me.z).project(camera)
    const foot=new Vector3(me.x,0,me.z).project(camera)
    const outlet=new Vector3(mate.x,1.88,mate.z).project(camera)
    assert.ok((head.y-foot.y)*h/2>w*.18)
    assert.ok(Math.abs(outlet.x)<.88)
  }
})

test('cross-court passes and high arcs stay on screen at both edges of the half court',()=>{
  // Exercise all court corners, near and far wings, and the transition to
  // a high shot. Follow the same camera for 120 frames in each scenario.
  for(const [w,h] of sizes){
    const g=createCourt('basketball'),[me,mate]=g.players
    const camera=new PerspectiveCamera(w<h?65:50,w/h,.5,200)
    const point=new Vector3()
    const visible=(x,y,z,top)=>{
      point.set(x,y,z).project(camera)
      return Math.abs(point.x)<.90&&point.y<top&&point.y>-.74
    }
    for(const x of [-5.6,-3.8,0,5.6])for(const z of [-9.2,-5.8,-.46]){
      for(const wing of [-5.45,1,5.45])for(const depth of [-.6,-7.8]){
        if(Math.hypot(wing-x,depth-z)<1)continue
        const rig={}
        Object.assign(me,{x,z})
        Object.assign(mate,{x:wing,z:depth})
        for(let i=0;i<120;i++){
          const pass=Math.max(0,Math.min(1,(i-12)/19))
          const shot=Math.max(0,Math.min(1,(i-53)/45))
          const bx=(x+(wing-x)*pass)*(1-shot)
          const bz=(z+(depth-z)*pass)*(1-shot)+RIM_Z*shot
          const by=shot>0?2.55+.5*shot+6.8*shot*(1-shot):1.2
          g.time=i/60
          g.ball.owner=i<8?0:i>30&&i<42?1:-1
          g.ball.flight=g.ball.owner>=0?null:i<31?
            {kind:'pass',to:1,from:0,tx:wing,tz:depth,start:8/60,duration:23/60}:
            {kind:'shot',from:1,start:42/60,duration:56/60}
          follow(camera,rig,me,x,z,bx,bz,g,1/60,false,0,h,by)
          assert.ok(visible(bx,by,bz,h<=415?.61:.81),'ball')
          assert.ok(visible(0,3.86,RIM_Z,.90),'basket')
          assert.ok(visible(x,0,z,.90)&&visible(x,2.68,z,.90),'player')
        }
      }
    }
  }
})
