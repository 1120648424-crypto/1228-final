// Fixed architectural graphics share one local bitmap per room. The primary
// screen remains an empty rectangle for the real CSS3D player.
import * as T from './vendor/three.js'
import {chair} from './venue-layout.mjs'
import {pennant} from './stand-decor-banners.js'

const amber='#ffae62',white='#f5f5ef'
const type='"PingFang SC","Microsoft YaHei",Arial,sans-serif'

function paintSheet(room){
  const cv=document.createElement('canvas')
  cv.width=cv.height=1024
  const ctx=cv.getContext('2d'),tiles={}
  function tile(key,x,y,w,h,draw){
    tiles[key]=[x,y,w,h]
    ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip()
    const shade=ctx.createLinearGradient(0,0,0,h)
    shade.addColorStop(0,'#1c2535');shade.addColorStop(1,'#070c16')
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h)
    draw(w,h);ctx.restore()
  }
  function rect(color,x,y,w,h){
    ctx.fillStyle=color;ctx.fillRect(x,y,w,h)
  }
  function text(title,x,y,px,color,width){
    ctx.font='900 '+px+'px '+type
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color
    ctx.fillText(title,x,y,width)
  }
  function crest(x,y,s){
    ctx.save();ctx.translate(x,y);ctx.scale(s,s)
    for(const sign of [-1,1]){
      ctx.save();ctx.scale(sign,1)
      for(let i=0;i<3;i++){
        const left=4+i*17,top=-27-i*5
        ctx.beginPath();ctx.moveTo(left,top);ctx.lineTo(left+12,top-4)
        ctx.lineTo(left+12,32-i*8);ctx.lineTo(left,38-i*8)
        ctx.closePath();ctx.fillStyle=i===0?'#ffd29a':amber;ctx.fill()
      }
      ctx.restore()
    }
    ctx.restore()
  }
  room.seats.forEach((seat,i)=>tile(seat.label,i%4*160,Math.floor(i/4)*128,160,128,()=>{
    ctx.scale(.625,1)
    rect('#516071',0,2,256,4);rect('#03070d',0,119,256,9)
    rect(amber,10,45,5,38);rect(amber,241,45,5,38)
    text(seat.label,128,68,95,white,207)
  }))
  tile('sign',0,512,1024,128,()=>{
    rect('#374151',0,0,1024,7);rect('#030810',0,120,1024,8)
    crest(82,65,.90)
    text('看台',249,66,79,white,164)
    rect('#956d4c',383,31,3,66)
    text('GRANDSTAND',687,67,71,'#e8e5df',548)
  })
  for(const s of [-1,1]){
    const bank=room.seats.filter(o=>Math.sign(o.x)===s)
    const start=bank[0].label,end=bank.at(-1).label
    const row=start[0]+' – '+end[0]
    const numbers=[...new Set(bank.map(o=>o.label.slice(1)))].join(' / ')
    tile(s<0?'left':'right',s<0?0:512,640,512,128,()=>{
      rect('#2a3547',0,0,512,7)
      text(row,119,65,66,amber,180)
      rect('#667485',231,36,3,56)
      text(numbers,371,67,57,white,216)
    })
  }
  // Recessed blade wall behind smoked glass with a grazing ceiling light.
  // A single repeat costs two triangles per bay, including the end reveals.
  tile('recess',0,768,832,256,(w,h)=>{
    const light=ctx.createLinearGradient(0,0,0,h)
    for(const [t,c] of [[0,'#120d11'],[.09,'#bc7646'],[.24,'#744c35'],
                         [.57,'#372a27'],[.89,'#18161c'],[1,'#070a11']]){
      light.addColorStop(t,c)
    }
    rect(light,0,0,w,h)
    for(let i=0;i<40;i++){
      const x=i*w/40
      rect('#080a109c',x,0,7,h);rect('#ffefd830',x+7,0,2,h)
      rect('#130d1930',x+13,0,4,h)
    }
    for(const x of [0,w]){
      const g=ctx.createLinearGradient(x,0,x?x-110:110,0)
      g.addColorStop(0,'#070a11');g.addColorStop(1,'#070a1100')
      rect(g,x?x-110:0,0,110,h)
    }
    rect('#0008189b',0,0,w,18);rect('#ffbe7a',35,20,w-70,3)
  })
  tile('grille',832,768,192,256,(w,h)=>{
    const screen=ctx.createLinearGradient(0,0,w,0)
    for(const [at,c] of [[0,'#0d1018'],[.07,'#282c35'],[.45,'#191d27'],
                        [.81,'#272b32'],[1,'#0c101a']])screen.addColorStop(at,c)
    rect(screen,0,0,w,h)
    for(let j=0;j<43;j++)for(let i=0;i<24;i++){
      const x=i*8+(j%2)*4,y=j*6
      rect('#53545a',x,y+1,4,3);rect('#05080e',x,y,4,3)
    }
    rect('#080c14',0,0,w,6);rect('#030711',0,h-4,w,4)
    rect('#535966',0,6,w,1.4)
  })
  const map=new T.CanvasTexture(cv)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.name='Grandstand / seating '+room.capacity
  tiles.flagL=[640,0,192,512];tiles.flagR=[832,0,192,512]
  let finish
  function paint(f){
    if(finish===f)return
    finish=f
    for(const side of [-1,1]){
      const id=side<0?'flagL':'flagR'
      tile(id,...tiles[id],()=>pennant(ctx,f,side))
    }
    map.needsUpdate=true
  }
  return {map,tiles,paint}
}

export function lettering(group,room){
  const {map,tiles,paint}=paintSheet(room)
  const mat=new T.MeshBasicMaterial({map})
  const vertices=[],uv=[],ix=[]
  function quad(key,x,y,z,U,V){
    const [s,t,w,h]=tiles[key],i=vertices.length/3
    const corners=key.startsWith('flag')?[[0,.12],[.5,0],[1,.12],[1,1],[0,1]]:[[0,0],[1,0],[1,1],[0,1]]
    for(const [u,v] of corners){
      vertices.push(x+(u-.5)*U[0]+(v-.5)*V[0],y+(u-.5)*U[1]+(v-.5)*V[1],z+(u-.5)*U[2]+(v-.5)*V[2])
      uv.push((s+3+u*(w-6))/1024,1-(t+3+(1-v)*(h-6))/1024)
    }
    for(let k=1;k<corners.length-1;k++)ix.push(i,i+k,i+k+1)
  }
  function flush(name){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.setIndex(ix.slice());g.computeBoundingSphere()
    const mesh=new T.Mesh(g,mat)
    mesh.name=name;group.add(mesh)
    vertices.length=uv.length=ix.length=0
  }
  for(const seat of room.seats){
    quad(seat.label,seat.x,seat.height+1.1,seat.z+chair.back-.001,
      [.445,0,0],[0,.18,0])
  }
  flush('Seat IDs')
  return {quad,paint,finish:()=>flush('Grandstand · wayfinding')}
}

// Use local seat coordinates, so the tonal channels and stitching stay fixed
// to the fabric in both detail levels and in all instanced rows.
export const upholstery=new T.MeshStandardMaterial({vertexColors:true,roughness:.84,metalness:.025})
upholstery.name='Grandstand · woven club seating'
upholstery.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 localSeat;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>','#include <begin_vertex>\nlocalSeat = position;')
  shader.fragmentShader='varying vec3 localSeat;\n'+shader.fragmentShader.replace(
    '#include <color_fragment>',String.raw`
      #include <color_fragment>
      float lightLevel = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b);
      if (lightLevel < 1.0) {
        float rise = smoothstep(.05,1.30,localSeat.y);
        diffuseColor.rgb *= mix(.43,1.15,rise);
        vec2 uvSeat = vec2(localSeat.x,localSeat.y-.58*localSeat.z);
        float grain = 1.0 - smoothstep(.4,2.2,length(fwidth(uvSeat))*128.0);
        float thread = sin(uvSeat.x*757.)*sin(uvSeat.y*628.);
        diffuseColor.rgb *= 1. + .077*grain*thread;
        if (localSeat.z<.182 && abs(localSeat.x)<.353 && localSeat.y>.452 && localSeat.y<1.015) {
          float rib=.5+.5*cos(localSeat.x*52.35);
          diffuseColor.rgb*=.68+.34*sqrt(max(0.,rib));
        }
      }`)
}
