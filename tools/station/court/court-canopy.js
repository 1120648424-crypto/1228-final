import * as T from './vendor/three.js'

// The upper tier, sloping light galleries and roof all share one atlas.
// Separate rings give the catwalks some depth when the replay camera tilts up.
function stadiumMap(hoops){
  const cv=document.createElement('canvas')
  cv.width=1024;cv.height=512
  const c=cv.getContext('2d')
  const fill=(x,y,w,h,color)=>{
    c.fillStyle=color
    c.fillRect(x,y,w,h)
  }
  const beam=(x,y,u,v,color,width=1)=>{
    c.beginPath()
    c.moveTo(x,y);c.lineTo(u,v)
    c.lineWidth=width
    c.strokeStyle=color;c.stroke()
  }
  const girder=(y,h,color,light,pitch)=>{
    for(let i=-1;i<1024;i+=pitch){
      beam(i,y,i+pitch/2,y+h,color,4)
      beam(i+pitch/2,y+h,i+pitch,y,color,4)
      beam(i,y,i+pitch/2,y+h,light,1)
      beam(i+pitch/2,y+h,i+pitch,y,light,1)
    }
    for(const yy of [y,y+h]){
      fill(0,yy-2,1024,5,color)
      fill(0,yy-2,1024,1,light)
    }
  }
  fill(0,0,1024,512,'#080f21')
  for(let col=0;col<32;col++){
    const x=col*32
    fill(x+1,0,30,158,col%2?'#0b1429':'#0b1327')
    fill(x+1,158,30,275,'#101d35')
    fill(x+2,174,2,141,'#15253d')
    if(col%4===0){
      fill(x-4,159,10,284,'#0a1123')
      fill(x+5,159,2,284,'#2c3f63')
    }
  }
  for(let y=5;y<160;y+=18){
    fill(0,y,1024,2,'#081125')
    fill(0,y+2,1024,1,'#152039')
  }
  for(let y of [5,75,146])girder(y,8,'#091021','#14233c',44)
  girder(177,18,'#0a1223','#223554',64)
  girder(264,23,'#0b1629','#324564',64)
  for(let n=0;n<8;n++){
    const x=n*128
    beam(x,201,x+128,262,'#0c1629',5)
    beam(x,261,x+128,201,'#0d182e',4)
    fill(x+13,187,102,2,'#2a4268')
    fill(x+21,186,86,1,'#435f87')
  }
  fill(0,307,1024,95,'#071225')
  girder(313,21,'#1b2c46','#435f86',46)
  girder(376,20,'#162840','#38557a',46)
  fill(0,403,1024,35,'#0d182f')
  for(let n=0;n<8;n++){
    const x=n*128+64
    const glow=c.createRadialGradient(x,355,12,x,355,83)
    glow.addColorStop(0,'#aecfff6b')
    glow.addColorStop(.45,'#598adb38')
    glow.addColorStop(1,'#3e76ce00')
    fill(x-83,272,166,166,glow)
    for(let i=-1;i<=1;i+=2){
      fill(x+i*47-3,290,6,117,'#14263f')
      fill(x+i*47-1,290,2,117,'#446d95')
    }
    fill(x-45,335,90,39,'#293e60')
    fill(x-43,337,86,35,'#101d32')
    for(let i=0;i<8;i++)for(let j=0;j<3;j++){
      const a=x-39+i*10,b=341+j*10
      fill(a,b,8,8,'#87afd8')
      fill(a+1,b+1,6,5,(i+j)%4?'#e0f1ff':'#c6e6fc')
    }
  }
  fill(0,435,1024,77,'#0d192e')
  fill(0,438,1024,3,'#273e5a')
  for(let n=0;n<16;n++){
    const x=n*64
    fill(x+5,448,54,34,'#142643')
    fill(x+8,450,48,25,'#0b1832')
    fill(x+8,453,48,1,'#355478')
    fill(x+30,450,3,24,'#192c43')
    const color=n<8?'#49beec':hoops?'#ed884f':'#54d8c5'
    fill(x+4,489,56,3,color)
    fill(x+4,492,56,2,'#316080')
    fill(x+4,498,56,2,'#192b48')
  }
  const map=new T.CanvasTexture(cv)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=2
  return map
}

export function buildCanopy(scene,hoops){
  // Counterclockwise as seen from the court. From outside, the back faces
  // disappear so high goalkeeper and portrait cameras can see through them.
  const rings=[
    [14.38,18.15,5.53,511],[14.38,18.15,7.32,403],
    [13.56,17.36,7.34,393],[13.44,17.25,8.42,313],
    [13.72,17.53,8.50,303],[10.18,13.12,11.49,161]
  ]
  const positions=[],uv=[],indices=[]
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]]
  function point(r,corner,u,v=r[3]){
    positions.push(corner[0]*r[0],r[2],corner[1]*r[1])
    uv.push(u,1-v/512)
  }
  const wallBounds=[]
  for(let i=0;i<4;i++){
    const index=positions.length/3
    for(const ring of rings){
      point(ring,corners[i],0)
      point(ring,corners[(i+1)%4],1)
    }
    for(let j=0;j<rings.length-1;j++){
      const a=index+j*2
      indices.push(a,a+1,a+2,a+2,a+1,a+3)
    }
    const box=new T.Box3()
    for(let j=index*3;j<positions.length;j+=3)box.expandByPoint(new T.Vector3().fromArray(positions,j))
    wallBounds.push(box)
  }
  const top=rings.at(-1)
  for(let n=0;n<5;n++){
    const a=positions.length/3
    const z=2*n/5-1
    point(top,[-1,z],0,2);point(top,[1,z],1,2)
    point(top,[-1,z+.4],0,157);point(top,[1,z+.4],1,157)
    indices.push(a,a+1,a+2,a+2,a+1,a+3)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  const shell=new T.Mesh(geo,new T.MeshBasicMaterial({map:stadiumMap(hoops)}))
  shell.name='floodlight-gallery'
  scene.add(shell)
  const cap=new T.Box3(new T.Vector3(-top[0],top[2]-.1,-top[1]),new T.Vector3(top[0],top[2]+.1,top[1]))
  return (camera,frustum)=>{
    shell.visible=camera.position.y<top[2]&&
      (wallBounds.some(box=>frustum.intersectsBox(box))||frustum.intersectsBox(cap))
  }
}
