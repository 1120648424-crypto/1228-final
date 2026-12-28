import * as T from './vendor/three.js'
import {avatarOptions} from './avatar-options.mjs'
import {groundShadow} from './avatar-kit.js'
import {fabric,makeBody} from './avatar-body.js'
import {makeHead} from './avatar-head.js'
import {matchFabric} from './kit-art.js'

// The football solver and the cage use the same anatomical landmarks.
// The visible pieces can be bound to them in one pass by bindMatchKit.
export function supporter(index=0){
  const slot=Number.isInteger(index)&&index>=0&&index<6?index:0
  const model=new T.Group()
  groundShadow(model)
  const skin=fabric('#e6ae8d')
  const body=makeBody(model,skin)
  const face=makeHead(body.torso,skin)
  const paint=matchFabric(body.top.material)
  const rig={torso:body.torso,arms:body.arms,legs:body.legs,head:face.head}
  Object.defineProperty(model.userData,'sportRig',{value:rig})
  let gear,corner=false
  function dress(){
    body.dress(gear,corner)
    face.style(gear,corner)
    paint(gear.jerseyColor,gear.number,corner,gear.uniform)
  }
  function setAppearance(value){
    gear=avatarOptions(value,slot)
    model.userData.uniform=gear.uniform
    dress()
  }
  function equipCorner(){
    if(corner)return
    corner=true
    dress()
  }
  function animate(){
    model.position.set(0,0,0)
    model.rotation.set(0,0,0)
    body.body.position.set(0,.69,0)
    body.torso.position.set(0,gear.female?.249:.261,0)
    for(const obj of [body.body,body.torso,face.head])obj.rotation.set(0,0,0)
    for(const {hip,knee,ankle} of body.legs){
      for(const obj of [hip,knee,ankle])obj.rotation.set(0,0,0)
    }
    for(const {shoulder,elbow,side} of body.arms){
      shoulder.rotation.set(0,0,side*.157,'ZXY')
      elbow.rotation.set(-.17,0,0)
    }
  }
  Object.assign(model.userData,{setAppearance,equipCorner,animate,
    headPoint:out=>face.head.getWorldPosition(out),
    handPoint:out=>body.arms[1].elbow.localToWorld(out.set(0,-.233,0))})
  setAppearance({})
  animate()
  return model
}
