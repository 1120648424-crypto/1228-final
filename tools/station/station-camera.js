// Original two-angle choreography from the 看台 in-house broadcast.
import * as T from './vendor/three.js'
import {replayCamera} from './replay-camera.js'

export function stationCamera(camera, modelScope, ball, isBB, dt, score){
  const shot = window.station
  const t = Math.max(0, Math.min(1,(performance.now()-window.take.zero)/shot.duration))
  if(shot.alt){
    camera.fov=isBB?45:43
    camera.updateProjectionMatrix()
    replayCamera(camera,modelScope, {kind:isBB?'basketball':'football',side:0,shot:{x:shot.key==='dunk'?-1:1}},ball,dt)
  }else{
    const b=ball
    const progress=t*t*(3-2*t)
    const subject = modelScope.focus ??= new T.Vector3().copy(b)
    subject.lerp(b,1-Math.exp(-dt*11))
    if(isBB&&shot.key==='dunk'){
      camera.position.set(-5.8+progress*1.25,3.15-t*1.12,1.2-4.3*progress)
      camera.lookAt(subject.x*.68,1.55+1.18*progress,subject.z*.72-2.38)
      camera.fov=42+progress*4
    }else if(isBB){
      camera.position.set(6.42,5.12-t,1.85+progress*.7)
      camera.lookAt(subject.x*.65,Math.min(3,1.2+subject.y*.49),subject.z*.6-3.4)
      camera.fov=48-t*3
    }else{
      camera.position.set(-6.55,4.55-t,4.9-8.85*progress)
      camera.lookAt(subject.x*.7,.8,subject.z*.72-2.25)
      camera.fov=46-t*4.8
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
  }
  if(window.stationScore)window.stationScore.textContent=score.join('   :   ')
}
