import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from '../dist/vendor/three.js'
import {followFootball} from '../dist/football-camera.js'

for(const team of [0,1])for(const role of ['keeper','field']){
  test('football camera keeps '+role+' visible throughout long passes for team '+team,()=>{
    for(const aspect of [16/9,1.3,.52]){
      const camera=new PerspectiveCamera(aspect<1?65:50,aspect,.5,200)
      const rig={},s=team?-1:1
      const x=role==='keeper'?1.4:4.8,z=(role==='keeper'?9.25:6.25)*s
      const point=(x,y,z)=>new Vector3(x,y,z).project(camera)
      for(let i=0;i<160;i++){
        const t=Math.min(1,i/48,(159-i)/48)
        const bx=x-(x+3.7)*t,bz=z-(z+9*s)*t
        followFootball(camera,rig,{team,role},x,z,bx,bz,1/60)
        camera.updateMatrixWorld(true)
        const feet=point(x,0,z)
        assert.ok(feet.y>-.75&&feet.y<.93&&Math.abs(feet.x)<.96,'player at '+feet.toArray())
        assert.ok(point(x+s*.15,0,z).x>feet.x,'right arrow points to screen right')
        if(i===88){
          const ball=point(bx,.2,bz)
          assert.ok(Math.abs(ball.y)<1&&Math.abs(ball.x)<1,'far ball at '+ball.toArray())
        }
      }
    }
  })
}
