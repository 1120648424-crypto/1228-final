import {uniformStyle} from './avatar-options.mjs'
import {uniformWeave} from './kit-art.js'
import * as T from './vendor/three.js'

// Place the number, crest and name on the actual curved shirt in one draw
// call. Front is u=.5. The centre of the back wraps through the UV seam.
export function printMatchShirt(model,p,style=0){
  const variant=uniformStyle(style)
  const {torso}=model.userData.sportRig
  const shirt=torso.children.find(o=>o.material?.map && !o.material.transparent)
  if(!shirt)return
  // These two private supporter decals are superseded by this match print.
  // Disposing the back decal also releases the old per-viewer fabric texture.
  for(const print of [...torso.children]){
    if(!print.material?.map || !print.material.polygonOffset)continue
    print.removeFromParent()
    print.material.dispose()
  }
  const cv=document.createElement('canvas')
  cv.width=1024;cv.height=512
  const c=cv.getContext('2d')
  const map=new T.CanvasTexture(cv)
  map.colorSpace=T.SRGBColorSpace
  map.wrapS=T.RepeatWrapping
  map.anisotropy=4
  shirt.material.map=map
  shirt.material.addEventListener('dispose',()=>map.dispose())
  const keeper=p.role==='keeper'
  const colour=keeper?(p.team?'#12cc92':'#ffe327'):(p.team?'#ff7c24':'#2574fa')
  const deep=keeper?(p.team?'#006a62':'#d99014'):(p.team?'#b53218':'#092f8b')
  const edge=variant?.edge??(keeper?'#101d34':(p.team?'#ffce71':'#64eeff'))
  const ink=keeper?'#0a2139':'#fffdfa'
  const field=c.createLinearGradient(0,100,0,370)
  field.addColorStop(0,colour)
  field.addColorStop(1,deep)
  const number=String(p.slot+1)
  function stamp(u){
    c.save()
    c.translate(u,148)
    c.transform(1,0,-.30,1,0,0)
    c.fillStyle=ink
    for(let i=-1;i<=1;i++)c.fillRect(i*14-4,-13,9,24)
    c.restore()
  }
  return function repaint(player){
    c.fillStyle=field
    c.fillRect(0,0,1024,512)
    c.fillStyle='#ffffff14'
    for(let u=0;u<1024;u+=32)c.fillRect(u,0,18,512)
    // Sleeve inserts and split chevrons at the shoulders.
    for(const u of [256,768]){
      c.fillStyle=deep
      c.fillRect(u-80,0,160,512)
      for(const side of [-1,1]){
        c.lineWidth=22
        c.strokeStyle=edge
        c.beginPath()
        c.moveTo(u+side*188,50)
        c.lineTo(u+side*87,154)
        c.lineTo(u+side*36,388)
        c.stroke()
        c.lineWidth=6
        c.strokeStyle=ink
        c.stroke()
      }
    }
    uniformWeave(c,variant,[0,512,1024])
    stamp(432)
    c.fillStyle=edge
    c.beginPath()
    c.moveTo(566,130);c.lineTo(614,130)
    c.lineTo(611,161);c.lineTo(590,174);c.lineTo(570,161)
    c.fill()
    c.textAlign='center'
    c.font='900 23px Arial'
    c.fillStyle=keeper?'#fffdfa':'#092543'
    c.fillText(p.team?'S':'T',590,159)
    c.fillStyle=ink
    c.font='900 59px Arial'
    c.fillText(p.team?'SOLAR':'TIDAL',512,227,208)
    c.font='900 73px Arial'
    c.fillText(number,512,296)
    for(const u of [0,1024]){
      c.font='900 41px Arial, sans-serif'
      c.fillText(String(player||'').trim().slice(0,8),u,160,221)
      c.font='900 148px Arial'
      c.strokeStyle=keeper?'#ffffff57':'#0b1c46aa'
      c.lineWidth=9
      c.strokeText(number,u,290)
      c.fillText(number,u,290)
    }
    map.needsUpdate=true
  }
}
