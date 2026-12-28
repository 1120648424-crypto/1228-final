import {uniformStyle} from './avatar-options.mjs'
import * as T from './vendor/three.js'

// A circular knit, unrolled with the seam down the middle of the back.
// Each corner owns one small atlas and repaints it only on costume changes.
const digits=[
  '111101101101111','010110010010111','111001111100111','111001111001111','101101111001001',
  '111100111001111','111100111101111','111001001001001','111101111101111','111101111001111'
]
const size=256,rows=128
function numberAt(x,y,number){
  const col=Math.floor(x+number.length*2-.5)
  const row=Math.floor(y+2.5)
  if(row<0||row>=5||col<0||col>=number.length*4-1||col%4===3)return false
  return digits[number[Math.floor(col/4)]][row*3+col%4]==='1'
}

export function matchFabric(material){
  let pixels=new Uint8Array(4)
  const texture=new T.DataTexture(pixels,1,1)
  texture.colorSpace=T.SRGBColorSpace
  texture.wrapS=T.RepeatWrapping
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.anisotropy=4
  material.map=texture
  material.addEventListener('dispose',()=>texture.dispose())
  let previous
  return (color,number,corner,style=0)=>{
    if(material.map!==texture)return
    const key=color+number+corner+style
    if(previous===key)return
    previous=key
    const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16))
    if(!corner){
      // Field players receive a dedicated curved print from court-shirt.js.
      // A single colour texel marks the shirt until that binding happens.
      pixels.set([...rgb,255])
      texture.needsUpdate=true
      return
    }
    if(pixels.length===4){
      pixels=new Uint8Array(size*rows*4)
      texture.image={data:pixels,width:size,height:rows}
    }
    const kit=uniformStyle(style)
    const threads=kit&&[kit.edge,kit.light,kit.tape,kit.deep].map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)))
    const ink=rgb[0]*.3+rgb[1]*.6+rgb[2]*.1>158?[12,28,54]:[255,251,238]
    for(let y=0;y<rows;y++)for(let x=0;x<size;x++){
      const back=x<64||x>=192
      const u=back?(x<64?x:x-size):x-128
      const w=Math.abs(u),v=y/rows
      const slope=w+v*12
      const stripe=Math.abs(slope-54)
      const edge=Math.min(1,Math.max(0,2.2-stripe,1.05-Math.abs(slope-50)))
      const rib=(x+y)%6<2?.958:1
      const band=Math.max(0,1-Math.abs(y-32-w*.46)/6)
      const cloth=(.65+v*.46)*rib*(slope>55?.39:1)*(1-band*.14)
      const scale=back?5.25:3.25
      const num=numberAt((u+.5)/scale,(65-y)/scale,number)
      const bits=(x+y*2)%13
      const vent=w>42&&bits<2&&y%4===0
      let accent
      if(threads){
        const [piping,shine,tape,ground]=threads
        if(w>31){
          if(slope>=47)accent=ground
          if(slope>52)accent=tape
          if(stripe<2||Math.abs(slope-50)<.8)accent=piping
          if(w>47&&(y+(kit.id%2?-w:w)+260)%(kit.id===4?20:13)<3)accent=shine
        }
        if(y<16)accent=ground
        else if(y<20)accent=piping
        else if(y===21)accent=shine
        if(w<35&&y>23&&y<33){
          const rise=kit.id===2?(w%11)*.64:kit.id===4?Math.abs(w%14-7):w*.23
          if(Math.abs(y-24-rise)<1.9)accent=piping
        }
      }
      const index=4*(y*size+x)
      for(let channel=0;channel<3;channel++){
        const base=rgb[channel]*cloth*(vent?.68:1)
        pixels[index+channel]=num?ink[channel]:accent?accent[channel]:Math.min(255,Math.round(base*(1-edge)+edge*ink[channel]))
      }
      pixels[index+3]=255
    }
    texture.needsUpdate=true
  }
}

// A single pass over the existing shirt atlas. Leave the centre of the
// chest and back clear for both the home colours and the original numbers.
export function uniformWeave(c,kit,centres){
  if(!kit)return
  c.save()
  for(const x of centres){
    c.save()
    c.translate(x,0)
    for(const s of [-1,1]){
      c.save()
      c.scale(s,1)
      c.fillStyle=kit.deep
      c.beginPath()
      c.moveTo(140,0);c.lineTo(256,0);c.lineTo(256,512)
      c.lineTo(148,512);c.lineTo(205,227);c.closePath();c.fill()
      c.fillStyle=kit.tape
      c.beginPath()
      c.moveTo(208,0);c.lineTo(256,0);c.lineTo(256,512)
      c.lineTo(194,512);c.lineTo(236,222);c.closePath();c.fill()
      const line=(x0,y0,x1,y1,width,color)=>{
        c.strokeStyle=color;c.lineWidth=width
        c.beginPath();c.moveTo(x0,y0);c.lineTo(x1,y1);c.stroke()
      }
      line(201,222,149,510,14,kit.edge)
      line(191,245,142,510,3,kit.light)
      for(let i=0;i<6;i++){
        const y=252+i*39,u=192-i*7
        if(kit.id===1)line(u,y+28,u+51,y-13,10,kit.light)
        if(kit.id===2){
          line(u+19,y,u+65,y+21,15,kit.edge)
          line(u+25,y+11,u+50,y+23,4,kit.light)
        }
        if(kit.id===3){
          c.fillStyle=i%2?kit.light:kit.edge
          c.beginPath();c.moveTo(u+9,y+26);c.lineTo(u+59,y-87);c.lineTo(u+45,y+18);c.fill()
        }
        if(kit.id===4){
          line(u+13,y+12,u+35,y-4,6,kit.edge)
          line(u+35,y-4,u+53,y+12,6,kit.edge)
        }
      }
      c.restore()
    }
    c.fillStyle=kit.deep;c.fillRect(-170,455,340,57)
    c.fillStyle=kit.edge;c.fillRect(-170,455,340,12)
    c.fillStyle=kit.light;c.fillRect(-170,470,340,4)
    for(const poly of kit.badge){
      c.beginPath()
      poly.forEach((v,i)=>{if(!(i%2))c[i?'lineTo':'moveTo'](v*24,434-poly[i+1]*18)})
      c.fillStyle=kit.id===4?kit.edge:kit.light
      c.fill()
    }
    c.restore()
  }
  c.restore()
}
