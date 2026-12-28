import * as T from './vendor/three.js'
import {linePoints,RIM_Z} from './hoops-half.mjs'

// Draw the court in metres, with one canvas texel grid shared by the wood,
// its painted markings and the arc that flashes when possession changes.
export function courtSurface(hoops,random){
  const cv=document.createElement('canvas')
  const w=cv.width=1024, h=cv.height=hoops?854:1706
  const c=cv.getContext('2d')
  const sx=w/12,sy=h/(hoops?10:20)
  const x=v=>(v+6)*sx, z=v=>(v+10)*sy
  const rect=(u,v,width,length)=>c.fillRect(x(u),z(v),width*sx,length*sy)
  const border=(u,v,width,length)=>c.strokeRect(x(u),z(v),width*sx,length*sy)
  const path=points=>{
    c.beginPath()
    points.forEach(([u,v],i)=>i?c.lineTo(x(u),z(v)):c.moveTo(x(u),z(v)))
  }
  const arc=(u,v,r,a=0,b=2*Math.PI,fill=false)=>{
    c.beginPath()
    c.arc(x(u),z(v),r*sx,a,b)
    if(fill)c.fill()
    else c.stroke()
  }
  const stamp=(u,v,size,colour)=>{
    c.save()
    c.translate(x(u),z(v))
    c.transform(1,0,-.32,1,0,0)
    c.fillStyle=colour
    for(let i=-1;i<=1;i++)c.fillRect((i*.36-.113)*size,-.5*size,.226*size,size)
    c.restore()
  }
  if(hoops){
    const boards=['#e1ae77','#d9a670','#e8b277','#dfaa71','#efbc81','#e6b37c']
    for(let u=0;u<w;u+=14){
      for(let v=-Math.floor(random()*172);v<h;v+=172){
        c.fillStyle=boards[Math.floor(random()*boards.length)]
        c.fillRect(u,v,14,172)
        c.fillStyle='#47210927'
        c.fillRect(u,v,.75,172);c.fillRect(u,v,14,.82)
        c.fillStyle='#7a432217'
        for(let j=0;j<5;j++)c.fillRect(u+random()*14,v+random()*85,.8,random()*80+6)
      }
    }
    // The shoulders of the parquet have a toasted finish beyond the arc.
    const arcLine=linePoints()
    path([...arcLine,[6,-10],[6,0],[-6,0],[-6,-10]])
    c.fillStyle='#91351436'
    c.fill()
    const varnish=c.createLinearGradient(0,0,w,-72)
    for(let i=0;i<11;i++)varnish.addColorStop(i/10,i%2?'#ffffeb31':'#ffebbb03')
    c.fillStyle=varnish
    c.fillRect(0,0,w,h)
    const lane=-4.2
    const blue=c.createLinearGradient(0,0,0,z(lane))
    blue.addColorStop(0,'#0d2447f9')
    blue.addColorStop(.62,'#164580fa')
    blue.addColorStop(1,'#2361aafa')
    c.fillStyle=blue
    rect(-2.45,-10,4.9,5.8)
    c.fillStyle='#66e3ff'
    for(const sign of [-1,1]) {
      rect(sign*2.37-.014,-10,.028,5.79)
      c.fillStyle='#fff'
      for(const [offset,length] of [[1.75,.32],[2.9,.067],[3.82,.067],[4.74,.067]]) {
        rect(sign*2.53-.093,-10+offset,.186,length)
      }
      c.fillStyle='#66e3ff'
    }
    c.fillStyle='#113470bb'
    arc(0,lane,1.8,0,Math.PI*2,true)
    c.lineWidth=.049*sx
    c.strokeStyle='#fff'
    border(-2.45,-10,4.9,5.8)
    arc(0,lane,1.8)
    arc(0,RIM_Z,1.25,0,Math.PI)
    for(const sign of [-1,1]){
      path([[sign*1.25,RIM_Z],[sign*1.25,RIM_Z-.33]])
      c.stroke()
    }
    stamp(0,lane+.86,59,'#e2f6ff66')
    path(arcLine)
    c.lineWidth=10;c.strokeStyle='#77451b99';c.stroke()
    c.lineWidth=6;c.strokeStyle='#fff';c.stroke()
    c.fillStyle='#102e55'
    rect(-6,-.65,12,.65)
    c.fillStyle='#9ed8f0'
    rect(-6,-.65,12,.025)
    c.fillStyle='#f0fcff'
    c.textAlign='center';c.textBaseline='middle';c.font='italic 900 23px Arial'
    c.fillText('G R A N D S T A N D',x(0),z(-.305))
    for(const sign of [-1,1])stamp(sign*5.55,-.32,28,sign<0?'#58dff8':'#ff9558')
    c.lineWidth=5;c.strokeStyle='#fff';c.strokeRect(0,0,w,h)
  }else{
    const half=5.96, goal=9.5
    // Perpendicular mowing passes keep the ball legible in wide shots. Small
    // clippings and wear are generated once, with no grass geometry per frame.
    c.fillStyle='#185637'
    c.fillRect(0,0,w,h)
    for(let i=0;i<14;i++){
      c.fillStyle=i%2?'#248351':'#1e734b'
      rect(-6,-goal+2*goal*i/14,12,2*goal/14+.01)
    }
    c.fillStyle='#a1df6f17'
    for(let i=0;i<8;i+=2)rect(-6+1.5*i,-goal,1.5,goal*2)
    const light=c.createRadialGradient(w*.47,h*.45,0,w*.5,h*.5,h*.57)
    light.addColorStop(0,'#c1ed6a30')
    light.addColorStop(.63,'#94d1510b')
    light.addColorStop(1,'#05234065')
    c.fillStyle=light
    c.fillRect(0,0,w,h)
    stamp(0,0,142,'#cbffda1d')
    for(let i=0;i<24000;i++){
      c.fillStyle=i%2?'#c3f38229':'#0b3c302a'
      c.fillRect(random()*w,random()*h,.6+random()*1.5,.9+random()*3.8)
    }
    for(const side of [-1,1]){
      const u=x(0),v=z(side*8.86)
      const wear=c.createRadialGradient(u,v,0,u,v,1.68*sx)
      wear.addColorStop(0,'#b3975266')
      wear.addColorStop(1,'#8b874100')
      c.fillStyle=wear
      c.fillRect(u-2*sx,v-2*sy,4*sx,4*sy)
    }
    c.lineWidth=.059*sx
    c.strokeStyle='#f5fff1'
    c.fillStyle='#f5fff1'
    border(-half,-goal,2*half,2*goal)
    path([[-half,0],[half,0]])
    c.stroke()
    arc(0,0,1.55)
    arc(0,0,.081,0,Math.PI*2,true)
    for(const side of [-1,1]){
      const line=side*goal,depth=4.02,mark=3.12,radius=1.55
      const spot=line-side*mark
      for(const [width,d] of [[4.18,depth],[2.99,1.4]]){
        const front=line-side*d
        path([[-width,line],[-width,front],[width,front],[width,line]])
        c.stroke()
      }
      const angle=-side*Math.PI/2
      const span=Math.acos((depth-mark)*sy/(radius*sx))
      arc(0,spot,radius,angle-span,angle+span)
      arc(0,spot,.074,0,Math.PI*2,true)
      for(const edge of [-1,1]){
        const corner=Math.atan2(-side,-edge)
        arc(edge*half,line,.36,corner-Math.PI/4,corner+Math.PI/4)
      }
    }
  }
  const tex=new T.CanvasTexture(cv)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=4
  return tex
}
