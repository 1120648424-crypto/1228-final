import * as T from './vendor/three.js'
import {geometry} from './blender-kit.js'
import characters from './blender/characters.mjs'
import {legsPose} from './avatar-motion.mjs'
import {chair} from './venue-layout.mjs'

// Slot colours belong to the two sides of the stand, never to a network
// identity. A club scarf folded over the high seat back repeats the shirt
// number, leaving the actual seat plate and both aisle lights uncovered.
const kits=[
  [0x1268ac,0x75f5df], [0xe3453a,0xffd36d], [0x087a81,0xabf5cc], [0xc44626,0xffb264],
  [0x4852bb,0xb8ceff], [0x9e3056,0xffae8b], [0x1c4390,0x74daff], [0xb3382e,0xffc74b]
]
const skin=[0xf3b083,0xc47a54,0x9b5e45,0xe19669,0xf3c199,0x864932]
const hair=[0x312238,0x513129,0x241e2b,0x773e30,0x573d38,0x202131,0x966440]
const numbers=['12','23','07','19','36','05','28','09','04','16','03','88','24','11','10','21']
const ivory=0xfff4df, navy=0x19273e
const pi=Math.PI
const digits=['abcdef','bc','abged','abgcd','fgbc','afgcd','afgecd','abc','abcdefg','abfgcd']
const segments=[['a',0,1],['b',1,.5],['c',1,-.5],['d',0,-1],['e',-1,-.5],['f',-1,.5],['g',0,0]]

// One set of indexed, bone-local shapes. No canvas, remote shirt prints,
// hidden full-size avatars, or per-seat material instances.
export function buildFanSection(){
  const points=[],normals=[],rgb=[],joints=[],faces=[],distant=[],bones=[],ranges=[],slots=[]
  const palette=new Map(),matrix=new T.Matrix4(),euler=new T.Euler(),v=new T.Vector3()
  const normal=new T.Vector3(),rot=new T.Matrix3()
  const round=new T.SphereGeometry(1,10,6),bead=new T.SphereGeometry(1,8,4)
  const smooth=new T.SphereGeometry(1,16,12)
  const eye=geometry(characters,'supporterEye'),brow=geometry(characters,'supporterBrow')
  const palm=geometry(characters,'fanPalm')
  const shell=(profile,n=12)=>new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),n,-pi)
  const shirtProfile=[[0,-.223],[.22,-.22],[.225,-.16],[.209,-.076],[.249,.044],[.266,.128],[.226,.18],[.116,.225],[0,.23]]
  const shirt=shell(shirtProfile,16)
  const lid=shell([[0,-.04],[.193,-.043],[.213,-.01],[.213,.041],[.187,.108],[.123,.15],[.045,.171],[0,.176]],16)
  const band=shell([[1,-.5],[1,.5]],16)
  const sleeve=shell([[0,-.19],[.081,-.187],[.083,-.151],[.094,-.065],[.096,-.013],[.076,.037],[0,.066]])
  const arm=shell([[0,-.216],[.046,-.207],[.054,-.151],[.071,-.071],[.074,-.022],[.063,.023],[0,.055]])
  const pants=shell([[0,-.34],[.078,-.318],[.09,-.26],[.11,-.14],[.117,-.011],[.092,.047],[0,.07]])
  const calf=shell([[0,-.29],[.058,-.284],[.065,-.244],[.069,-.195],[.086,-.115],[.089,-.012],[.066,.039],[0,.062]])
  // On distant rows use the same vertices and bones with coarser indices.
  const reduced=new Map()
  function sparse(shape){
    const out=[]
    if(shape.type==='SphereGeometry'){
      const {widthSegments:w,heightSegments:h}=shape.parameters
      for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){
        const a=y*(w+1)+x,b=a+2,c=a+2*(w+1),d=c+2
        if(y>0)out.push(b,a,d)
        if(y<h-2)out.push(a,c,d)
      }
    }else if(shape.type==='LatheGeometry'){
      const {points,segments}=shape.parameters,n=points.length
      for(let i=0;i<segments;i+=2)for(let j=0;j<n-1;j++){
        const a=i*n+j,b=a+2*n
        out.push(a,b,a+1,b+1,a+1,b)
      }
    }else if(shape===palm){
      // Keep the hand silhouette, dropping the separate finger ridges.
      const target=bead.attributes.position,source=shape.attributes.position,toSkin=[]
      for(let i=0;i<target.count;i++){
        const p=new T.Vector3().fromBufferAttribute(target,i)
        let nearest=Infinity
        for(let j=0;j<source.count;j++){
          const d=v.fromBufferAttribute(source,j).distanceToSquared(p)
          if(d<nearest){toSkin[i]=j;nearest=d}
        }
      }
      for(const i of bead.index.array)out.push(toSkin[i])
    }else return shape.index.array
    return out
  }
  function bone(parent,x=0,y=0,z=0){
    const b=new T.Bone()
    b.position.set(x,y,z)
    b.part=bones.length
    bones.push(b)
    parent?.add(b)
    return b
  }
  function paint(c){
    if(!palette.has(c))palette.set(c,new T.Color(c))
    return palette.get(c)
  }
  function vertex(b,c,x,y,z,value=1){
    points.push(x,y,z)
    normals.push(Math.round(normal.x*127),Math.round(normal.y*127),Math.round(normal.z*127))
    joints.push(b.part,0,0,0)
    rgb.push(Math.min(255,Math.round(c.r*value*255)),Math.min(255,Math.round(c.g*value*255)),Math.min(255,Math.round(c.b*value*255)))
  }
  function part(b,c,x,y,z,sx,sy,sz,shape=round,rz=0,rx=0,ry=0){
    const {position,color,normal:source}=shape.attributes,idx=shape.index.array,base=points.length/3
    const tint=paint(c)
    matrix.makeRotationFromEuler(euler.set(rx,ry,rz,'YXZ')).scale(v.set(sx,sy,sz)).setPosition(x,y,z)
    rot.getNormalMatrix(matrix)
    for(let i=0;i<position.count;i++){
      v.fromBufferAttribute(position,i).applyMatrix4(matrix)
      normal.fromBufferAttribute(source,i).applyNormalMatrix(rot)
      const shade=(shape===round||shape===smooth)?.9+.1*position.getY(i):1
      vertex(b,shape===eye?colour.fromBufferAttribute(color,i):tint,v.x,v.y,v.z,shade)
    }
    for(let i=0;i<idx.length;i++)faces.push(base+idx[i])
    if(!reduced.has(shape))reduced.set(shape,sparse(shape))
    const lod=reduced.get(shape)
    for(let i=0;i<lod.length;i++)distant.push(base+lod[i])
  }
  const colour=new T.Color()
  function cloth(b,c,x,y,z,w,h,slant=0,depth=0,wrap=false){
    normal.set(0,-depth,h).normalize().multiplyScalar(Math.sign(w))
    const k=points.length/3,tint=paint(c)
    for(const sign of [-1,1]){
      const a=x+slant*sign*.5,d=y+sign*h*.5,t=z+sign*depth*.5
      for(const u of [a-w*.5,a+w*.5]){
        let surface=t
        if(wrap){
          const i=shirtProfile.findIndex(([,height])=>height>d)
          const [r0,y0]=shirtProfile[i-1],[r1,y1]=shirtProfile[i]
          const r=lerp(r0,r1,(d-y0)/(y1-y0))
          surface=Math.sign(w)*(.003+.65*Math.sqrt(r*r-u*u))
          normal.set(u/r,(r0-r1)/(y1-y0),surface/(r*.65)).normalize()
        }
        vertex(b,tint,u,d,surface)
      }
    }
    faces.push(k,k+1,k+2,k+2,k+1,k+3)
    distant.push(k,k+1,k+2,k+2,k+1,k+3)
  }
  function print(b,text,x,y,z,h,back=false){
    const half=h*.134,t=h*.124
    for(let i=0;i<text.length;i++){
      const digit=digits[+text[i]]
      for(const [name,u,q] of segments){
        if(!digit.includes(name))continue
        const cx=x+(i-.5)*h*.465+u*half
        const w=u?t:h*.354,d=u?h*.439:t
        if(back)cloth(b,ivory,-cx,y+q*h*.422,z,-w,d,0,0,!z)
        else cloth(b,ivory,cx,y+q*h*.422,z,w,d,0,0,!z)
      }
    }
  }
  function scarf(root,base,trim,num,seed){
    // A folded top band, narrow ends with woven stripes and fringes. The
    // opening between them is wider than the seat number printed by the hall.
    cloth(root,base,0,1.325,.247,.596,.003,0,-.199)
    cloth(root,base,0,1.259,.366,.596,.13,0,-.04)
    cloth(root,trim,0,1.2,.387,.596,.011)
    cloth(root,trim,0,1.316,.352,.596,.012)
    for(const side of [-1,1]){
      const x=side*.257,len=side===(seed%2?1:-1)?.365:.295
      const bottom=1.20-len
      cloth(root,base,x,1.20-len/2,.387,.088,len,0,-.002)
      for(const d of [.041,.076])cloth(root,trim,x,bottom+d,.391,.088,.018)
      cloth(root,ivory,x,bottom+.021,.391,.088,.008)
      for(let k=-2;k<=2;k++)cloth(root,k%2?base:trim,x+k*.018,bottom-.017,.389,.014,.04,.005*side)
      for(let i=0;i<2;i++)cloth(root,trim,side*(.173+i*.036),1.259,.369,.019,.115,.034,-.035)
    }
    print(root,num,0,1.259,.387,.106)
  }
  function make(id){
    const right=(id%4)>=2
    const [base,trim]=kits[2*((id+Math.floor(id/4)*2+(right?1:0))%4)+Number(right)]
    const tone=skin[(id*5+Math.floor(id/3))%skin.length],dark=hair[(id*3)%hair.length]
    const num=numbers[id],style=(id*3+Math.floor(id/4))%7
    const root=bone(),body=bone(root),torso=bone(body,0,.265,0),head=bone(torso,0,.444,.006)
    const legs=[],arms=[]
    const begin=faces.length,farBegin=distant.length
    scarf(root,base,trim,num,id)
    const back=faces.length,farBack=distant.length
    part(body,navy,0,-.011,0,.212,.096,.138)
    for(const side of [-1,1]){
      const hip=bone(body,.118*side,-.028),knee=bone(hip,0,-.283),ankle=bone(knee,0,-.288)
      legs.push({side,hip,knee,ankle})
      part(hip,navy,0,0,0,1,1,.96,pants)
      part(knee,navy,0,0,0,1,1,.96,calf)
      part(knee,trim,0,-.216,0,.072,.029,.071,band)
      part(ankle,ivory,0,-.067,.038,.085,.024,.135)
      part(ankle,base,0,-.028,.037,.084,.057,.131)
      part(ankle,trim,0,.004,.074,.051,.024,.066,bead)
      const shoulder=bone(torso,.221*side,.138),elbow=bone(shoulder,0,-.237)
      arms.push({side,shoulder,elbow})
      part(shoulder,base,0,0,0,1,1,.96,sleeve)
      part(shoulder,trim,0,-.155,0,.086,.025,.083,band)
      part(shoulder,tone,0,-.203,0,.072,.084,.069,bead)
      part(elbow,tone,0,0,0,1,1,.94,arm)
      part(elbow,trim,0,-.168,0,.061,.041,.059,band)
      part(elbow,tone,0,-.226,.005,.061,.075,.048,palm)
      part(elbow,tone,-side*.047,-.204,.026,.028,.041,.028,bead)
    }
    part(torso,base,0,0,0,1,1,.65,shirt)
    part(torso,trim,0,-.192,0,.229,.024,.15,band)
    part(torso,tone,0,.234,0,.086,.109,.083)
    part(torso,trim,0,.216,0,.135,.031,.103,band)
    for(const side of [-1,1]){
      part(torso,trim,side*.168,.18,.016,.084,.023,.1,bead,-.39*side)
      part(torso,trim,side*.222,-.079,0,.01,.097,.047,bead)
    }
    // The printed front faces +Z in the same rig coordinates as a supporter.
    print(torso,num,0,.012,0,.165)
    print(torso,num,0,.012,0,.165,true)
    part(head,tone,0,0,0,.193,.222,.194,smooth)
    for(const side of [-1,1])part(head,tone,side*.187,-.012,-.015,.041,.056,.036,bead)
    part(head,dark,0,.043,-.074,.201,.19,.143,smooth)
    part(head,dark,0,.126,.007,.204,.13,.193,round)
    const hat=style===0||style===4||style===3
    for(const side of [-1,1])part(head,dark,side*.157,hat?.058:.092,.067,.044,hat?.046:.086,.083,round,-.25*side)
    if(style===0||style===4){
      part(head,base,0,.137,0,1,1,1.028,lid)
      part(head,trim,0,.126,0,.219,.027,.226,band)
      part(head,base,0,.103,.19,.19,.018,.135,round,0,-.07)
      part(head,trim,0,.311,0,.029,.018,.025,bead)
    }else if(style===1||style===6){
      part(head,trim,0,.14,-.177,.088,.065,.071)
      part(head,dark,.012,.194,-.214,.116,.112,.095)
      if(style===1)part(head,dark,.059,.07,-.22,.076,.175,.075,round,.27)
      for(const side of [-1,1])part(head,dark,side*.165,-.049,-.024,.063,.164,.082,round,.13*side)
    }else if(style===2){
      for(let j=0;j<9;j++){
        const a=j*2*pi/9
        part(head,dark,Math.sin(a)*.14,.145+Math.sin(4*a)*.019,Math.cos(a)*.132,.084,.102,.089)
      }
      part(head,dark,0,.201,0,.15,.1,.153)
    }else if(style===3){
      part(head,base,0,.14,0,.226,.145,.221,smooth)
      part(head,trim,0,.121,0,.229,.06,.226,band)
      part(head,ivory,0,.314,-.044,.067,.062,.066)
    }else{
      part(head,trim,0,.113,0,.212,.042,.213,band)
      part(head,dark,-.065,.172,.094,.164,.09,.113,round,.29)
    }
    const face=faces.length,farFace=distant.length
    for(const side of [-1,1]){
      part(head,ivory,side*.079,.024,.177,.95,1,.78,eye,0,0,side*.358)
      part(head,dark,side*.082,.081,.161,.98,.9,1,brow,-side*.11,0,side*.36)
    }
    part(head,tone,0,-.033,.193,.025,.029,.021,bead)
    for(const side of [-1,1])part(head,0x923e42,side*.02,-.092,.175,.026,.007,.009,bead,side*.24)
    ranges.push([{begin:farBegin,back:farBack,face:farFace,end:distant.length},{begin,back,face,end:faces.length}])
    slots.push({id,root,body,torso,head,legs,arms})
  }

  for(let i=0;i<16;i++)make(i)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setAttribute('color',new T.Uint8BufferAttribute(rgb,3,true))
  g.setAttribute('skinIndex',new T.Uint8BufferAttribute(joints,4))
  const weights=new Uint8Array(joints.length)
  for(let i=0;i<weights.length;i+=4)weights[i]=255
  g.setAttribute('skinWeight',new T.BufferAttribute(weights,4,true))
  g.setIndex(faces)

  g.setAttribute('normal',new T.Int8BufferAttribute(normals,3,true))
  const order=[new g.index.array.constructor(distant),g.index.array.slice()]
  g.index.setUsage(T.DynamicDrawUsage)
  const mesh=new T.SkinnedMesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.84}))
  mesh.name='Local supporters'
  mesh.boundingSphere=new T.Sphere(new T.Vector3(0,1,2.9),8)
  mesh.visible=false
  mesh.frustumCulled=false
  mesh.raycast=()=>{}
  // Positions are authored in joint space. Only dirty poses need a bone
  // upload. Regular scene renders (walking, peers) reuse the last texture.
  class SectionSkeleton extends T.Skeleton{
    update(){
      if(this.dirty){super.update();this.dirty=false}
    }
  }
  const skeleton=new SectionSkeleton(bones,bones.map(()=>new T.Matrix4()))
  mesh.bind(skeleton,new T.Matrix4())
  let included=-1,front=-1,rear=-1,near=-1
  function show(mask,facesInView,backsInView,details=0){
    if(included===mask&&front===facesInView&&rear===backsInView&&near===details)return
    included=mask;front=facesInView;rear=backsInView;near=details
    mesh.visible=mask!==0
    let count=0
    for(let i=0;i<16;i++){
      const bit=1<<i
      if(!(mask&bit))continue
      const level=near&bit?1:0,r=ranges[i][level]
      const first=rear&bit?r.begin:r.back,last=front&bit?r.end:r.face
      g.index.array.set(order[level].subarray(first,last),count)
      count+=last-first
    }
    g.setDrawRange(0,count)
    if(count){
      g.index.clearUpdateRanges()
      g.index.addUpdateRange(0,count)
      g.index.needsUpdate=true
    }
  }
  return {mesh,slots,show,dirty(){skeleton.dirty=true},
    dispose(){mesh.removeFromParent();skeleton.dispose();mesh.material.dispose();g.dispose()}}
}

const {lerp}=T.MathUtils
const target=new T.Vector3(),joint=new T.Vector3(),down=new T.Vector3(0,-1,0)
const rotation=new T.Quaternion()
// Solve the two limbs to put relaxed hands just over the thighs. The same
// solver brings the palms together for a clap and keeps the elbows out.
function placePalm({shoulder,elbow,side},x,y,z){
  const upper=-elbow.position.y,lower=.226
  target.set(side*x,y,z).sub(shoulder.position)
  const distance=Math.min(upper+lower-.001,target.length())
  target.normalize()
  const along=(distance*distance+upper*upper-lower*lower)/(2*distance)
  joint.set(side*.68,-.82,-.27)
  joint.addScaledVector(target,-joint.dot(target)).normalize()
       .multiplyScalar(Math.sqrt(Math.max(0,upper*upper-along*along))).addScaledVector(target,along)
  target.multiplyScalar(distance).sub(joint)
  shoulder.quaternion.setFromUnitVectors(down,joint.normalize())
  target.applyQuaternion(rotation.copy(shoulder.quaternion).invert())
  elbow.quaternion.setFromUnitVectors(down,target.normalize())
}

export function poseFan(fan,seat,room,mode,t,gain){
  const {id,root,body,torso,head,legs,arms}=fan
  const pulse=Math.sin(11.5*t+id*.5)
  const clap=mode==='clap',sad=mode==='nooo',awe=mode==='oooh'
  const up=clap?.49:sad||awe?.18:1
  const stand=gain*up
  const yaw=Math.atan2(seat.x,seat.z-room.screenZ)
  root.position.set(seat.x,seat.height,seat.z)
  legsPose(legs,body,0,0,stand,0)
  body.position.y+=(chair.top-.38)*(1-stand)
  body.position.z=-.202-.315*stand
  body.rotation.y=pi+.15*yaw
  const lean=(id%4-1.5)*.019
  torso.rotation.set(.06+lean+gain*(sad?.18:awe?.09:-.093),.39*yaw,lean+.039*gain*pulse)
  head.rotation.set(-.14-.5*lean+gain*(sad?.29:awe?-.043:-.038+.04*pulse),.46*yaw+lean,-lean)
  for(const arm of arms){
    const {side}=arm,phase=id*.5+.61*side
    let x=.147,y=-.195,z=.247
    if(clap){
      const open=(.5+.5*Math.cos(t*16+id*.17))**1.32
      x=.055+.169*open;y=.091+.027*open;z=.337-.049*open
    }else if(sad||awe){
      x=sad?.15:.093;y=sad?.29:.217;z=sad?.162:.246
    }else if(mode==='raise'&&side!==(id%2?-1:1)){
      x=.303;y=-.188;z=.097
    }else{
      const drive=.5+.5*Math.sin(11*t+phase)
      x=.49-.094*drive;y=.411+.127*drive;z=.135-.062*drive
    }
    const arc=(sad||awe||clap?.02:.17)*Math.sin(pi*gain)
    placePalm(arm,lerp(.147,x,gain)+arc,lerp(-.195+lean*side,y,gain),lerp(.247,z,gain)+arc*.44)
  }
  root.updateMatrixWorld(true)
}

