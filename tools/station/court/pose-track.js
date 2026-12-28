import {Quaternion} from './vendor/three.js'

// Capture the transforms that were actually drawn, after the IK, foot plants,
// goalkeeper dives and ball release have been solved. This avoids replaying
// an animation state machine backwards when the user drags the timeline.
export function poseCodec(slots,ball,camera){
 const actors=new Set([ball])
 for(const {model,skin} of slots){
   actors.add(model)
   for(const bone of skin.skeleton.bones){
     for(let node=bone.parent;node&&node!==model;node=node.parent)actors.add(node)
   }
 }
 const nodes=[...actors,camera]
 const end=nodes.length*10
 function capture(){
   const pose=new Float32Array(end+1)
   for(let i=0;i<nodes.length;i++){
     const node=nodes[i],at=i*10
     node.position.toArray(pose,at)
     node.quaternion.toArray(pose,at+3)
     node.scale.toArray(pose,at+7)
   }
   pose[end]=camera.aspect
   return pose
 }
 const rotation=new Quaternion()
 function apply({a,b,mix:alpha}){
   const one=a.pose,two=b?.pose||one
   if(one.length!==end+1||two.length!==end+1)return false
   const value=i=>one[i]+(two[i]-one[i])*alpha
   const sameWindow=Math.abs(camera.aspect-one[end])<.005
   for(let i=0;i<nodes.length-(sameWindow?0:1);i++){
     const node=nodes[i],at=i*10
     node.position.set(value(at),value(at+1),value(at+2))
     node.scale.set(value(at+7),value(at+8),value(at+9))
     node.quaternion.fromArray(one,at+3).normalize()
     if(alpha>0)node.quaternion.slerp(rotation.fromArray(two,at+3).normalize(),alpha)
   }
   return sameWindow
 }
 return {capture,apply}
}
