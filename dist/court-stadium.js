import {courtSurface} from './court-surface.js'
import {buildStands} from './court-stands.js'
import {geometry,instances} from './blender-kit.js'
import sports from './blender/sports.mjs'
import {RIM_Z,linePoints} from './hoops-half.mjs'
import {basketResponse,goalResponse,goalDepth} from './court-net.mjs'
import * as T from './vendor/three.js';
export function buildStadium(scene, sport) {
  const isBasketball = sport === 'basketball';

  const depth=isBasketball?10:20
  const centerZ=isBasketball?-5:0
  buildStands(scene,isBasketball,seeded(87))
  const courtTex=courtSurface(isBasketball,seeded(isBasketball?7:192))
  // Court plane
  const courtGeo = new T.PlaneGeometry(12, depth);
  courtGeo.rotateX(-Math.PI / 2);
  const courtMat = new T.MeshStandardMaterial({ map: courtTex, roughness: isBasketball?.52:.93, metalness: .01 });
  const courtMesh = new T.Mesh(courtGeo, courtMat);
  courtMesh.position.z=centerZ
  courtMesh.receiveShadow = true;
  scene.add(courtMesh);

  // ── Surrounding floor (dark navy) ──
  const surroundGeo = new T.PlaneGeometry(24, 36);
  surroundGeo.rotateX(-Math.PI / 2);
  const surroundMat = new T.MeshStandardMaterial({ color: 0x0a1628, roughness: 0.9 });
  const surroundMesh = new T.Mesh(surroundGeo, surroundMat);
  surroundMesh.position.y = -0.01;
  scene.add(surroundMesh);

  // Each padded sideline and its inset LED share a unit box, including the
  // short ends. The end lines leave room for the actual posts and supports.
  const curb=[],gap=isBasketball?.68:2.76
  for (const side of [-1,1]){
    curb.push([side*6.3,centerZ,.4,depth])
    const z=centerZ+side*(depth/2+.3)
    if(isBasketball && side>0)curb.push([0,z,13,.4])
    else for(const edge of [-1,1])curb.push([edge*(gap+6.5)/2,z,6.5-gap,.4])
  }
  const unit=new T.BoxGeometry()
  const base=new T.InstancedMesh(unit,new T.MeshStandardMaterial({
    color:0x0d2240,roughness:.5
  }),curb.length)
  const led=new T.InstancedMesh(unit,new T.MeshBasicMaterial(),curb.length)
  const stamp=new T.Object3D()
  const cyan=new T.Color(isBasketball?0x47d9f9:0x4af6d9),orange=new T.Color(0xff9353)
  curb.forEach(([x,z,w,d],i)=>{
    stamp.position.set(x,.075,z)
    stamp.scale.set(w,.15,d)
    stamp.updateMatrix()
    base.setMatrixAt(i,stamp.matrix)
    stamp.position.y=.16
    stamp.scale.set(w>.4?w-.17:.065,.02,d>.4?d-.17:.065)
    stamp.updateMatrix()
    led.setMatrixAt(i,stamp.matrix)
    led.setColorAt(i,isBasketball&&x>0?orange:cyan)
  })
  scene.add(base,led)
  if(!isBasketball){
    const grass=new T.InstancedMesh(new T.PlaneGeometry(2*gap,.91).rotateX(-Math.PI/2),
      new T.MeshStandardMaterial({color:'#185637',roughness:.88}),2)
    grass.receiveShadow=true
    for(let i=0;i<2;i++)grass.setMatrixAt(i,new T.Matrix4().makeTranslation(0,0,(i*2-1)*10.455))
    const flags=instances(sports,'cornerFlag',4)
    flags.castShadow=true
    stamp.scale.set(1,1,1)
    for(let i=0;i<4;i++){
      const side=i%2?1:-1, end=i<2?1:-1
      stamp.position.set(side*6.04,0,end*9.59)
      stamp.rotation.y=(side>0?0:Math.PI)-.39*side*end
      stamp.updateMatrix()
      flags.setMatrixAt(i,stamp.matrix)
    }
    scene.add(grass,flags)
  }
  if(isBasketball){
      // The bulk of the padded structure sits beyond the end line. Keep
      // the scoring rim and the glass centred on their simulation anchors.
      const frame=new T.Mesh(geometry(sports,'basketFrame'),new T.MeshStandardMaterial({
        vertexColors:true,roughness:.49,metalness:.08
      }))
      frame.position.z=RIM_Z-2.12
      frame.castShadow=true
      scene.add(frame)
      const glass=new T.Mesh(new T.PlaneGeometry(1.8,1.05),
        new T.MeshStandardMaterial({color:0xb3ecff,transparent:true,opacity:.23,
                                    depthWrite:false,roughness:.24,side:T.DoubleSide}))
      glass.position.set(0,3.3,RIM_Z-.4)
      scene.add(glass)
      const rim=new T.Mesh(new T.TorusGeometry(.31,.023,8,36),
        new T.MeshStandardMaterial({color:0xf23e0d,roughness:.39,emissive:0x4f1802}))
      rim.rotation.x=Math.PI/2;rim.position.set(0,3.05,RIM_Z);scene.add(rim)
      const cords=[],links=[]
      for(let j=0;j<=5;j++)for(let i=0;i<14;i++){
        const a=(i+.5*(j%2))*Math.PI/7
        const r=[.307,.264,.222,.19,.175,.185][j]
        cords.push(Math.cos(a)*r,-.09*j,Math.sin(a)*r)
      }
      const loop=(i,j)=>14*j+(i+14)%14
      for(let j=0;j<5;j++)for(let i=0;i<14;i++) {
        links.push(loop(i,j),loop(i,j+1),loop(i,j),loop(i+(j%2?1:-1),j+1))
      }
      const netG=new T.BufferGeometry()
      netG.setAttribute('position',new T.Float32BufferAttribute(cords,3).setUsage(T.DynamicDrawUsage))
      netG.setIndex(links)
      netG.computeBoundingSphere()
      const netM=new T.LineSegments(netG,new T.LineBasicMaterial({color:'#fffdf3'}))
      netM.name='basketball-net'
      netM.position.set(0,3.034,RIM_Z);scene.add(netM)
      scene.userData.hoop=rim
      scene.userData.updateNets=basketResponse(rim,netM)
  } else {
    const nets=[],cols=33,rows=16,depths=7
    for(const side of [-1,1]){
      const start=scene.children.length
      const width=2.5,height=2.35,line=side*9.5
      const post = new T.Mesh(geometry(sports,'goalPost'),
        new T.MeshStandardMaterial({vertexColors:true,roughness:.42}))
      post.position.z=line
      if(side>0)post.rotation.y=Math.PI
      scene.add(post)
      // u spans the goal, v runs up from the ground and d goes from the
      // post to the rear support. The sides and roof share the rear seam.
      const strands=[],links=[]
      const knots=new Int16Array((depths+1)*(rows+1)*(cols+1)).fill(-1)
      function netPoint(col,row,layer){
        const key=(layer*(rows+1)+row)*(cols+1)+col
        if(knots[key]!==-1)return knots[key]
        const u=col/cols,v=row/rows,d=layer/depths
        const lateral=2*u-1,slack=1-lateral*lateral
        const depth=goalDepth(lateral,v)
        const y=v*(height-.055*slack*d-.082*slack*Math.sin(Math.PI*d))
        knots[key]=strands.length/3
        strands.push(width*lateral,y,line+side*depth*d)
        return knots[key]
      }
      // All four faces share one index buffer. The rear face comes first,
      // so a goal only uploads the part of the net that can move.
      function thread(n,sample){
        let prev=sample(0)
        for(let i=1;i<=n;i++){
          const point=sample(i)
          links.push(prev,point)
          prev=point
        }
      }
      for(let i=0;i<=cols;i++)thread(rows,v=>netPoint(i,v,depths))
      for(let i=0;i<=cols;i++)thread(depths,d=>netPoint(i,rows,d))
      for(let i=0;i<=rows;i++){
        thread(cols,u=>netPoint(u,i,depths))
        if(i<rows)for(const u of [0,cols])thread(depths,d=>netPoint(u,i,d))
      }
      for(let i=1;i<depths;i++){
        thread(cols,u=>netPoint(u,rows,i))
        for(const u of [0,cols])thread(rows,v=>netPoint(u,v,i))
      }
      const netGeo=new T.BufferGeometry()
      netGeo.setAttribute('position',new T.Float32BufferAttribute(strands,3).setUsage(T.DynamicDrawUsage))
      netGeo.setIndex(links)
      netGeo.computeBoundingSphere()
      const net=new T.LineSegments(netGeo,new T.LineBasicMaterial({
        color:0xe7f7ff,transparent:true,opacity:.59,depthWrite:false
      }))
      net.name='football-net'
      scene.add(net)
      nets.push(net)
      ;(scene.userData.nearPosts??=[]).push({side,items:scene.children.slice(start)})
    }
    scene.userData.updateNets=goalResponse(nets,(rows+1)*(cols+1))
  }
  scene.add(new T.HemisphereLight('#d1e8ff',isBasketball?'#735e5b':'#42553f',.82))
  const d1=new T.DirectionalLight('#ffefce',.76);d1.position.set(5,10,-5);scene.add(d1);
  const d2=new T.DirectionalLight('#cae1ff',.57);d2.position.set(-5,8,5);scene.add(d2);
  if(isBasketball)return buildArcLight(scene)

}


function seeded(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

// Consecutive pairs form a continuous strip, including both short corners.
// Pulse the materials only. No texture uploads or mesh rebuilds per frame.
function buildArcLight(scene){
  const points=linePoints()
  const lights=new T.Group()
  scene.add(lights)
  function ribbon(halfWidth,color,y,opacity){
    const vertices=[],indices=[]
    for(let i=0;i<points.length;i++){
      const [x,z]=points[i],a=points[Math.max(i-1,0)],b=points[Math.min(i+1,points.length-1)]
      const dx=b[0]-a[0],dz=b[1]-a[1],scale=halfWidth/Math.hypot(dx,dz)
      vertices.push(x-dz*scale,y,z+dx*scale,x+dz*scale,y,z-dx*scale)
      const j=2*i
      if(i)indices.push(j-2,j-1,j,j,j-1,j+1)
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    geo.setIndex(indices)
    const mat=new T.MeshBasicMaterial({color,side:T.DoubleSide,transparent:true,opacity,depthWrite:false})
    const mesh=new T.Mesh(geo,mat)
    mesh.renderOrder=lights.children.length+1
    lights.add(mesh)
    return mat
  }
  const glow=ribbon(.24,0xff8400,.008,.3)
  const edge=ribbon(.108,0xbf5100,.012,.96)
  const stripe=ribbon(.072,0xffec36,.016,1)
  lights.visible=false
  scene.userData.arcLight=lights
  return (g,now)=>{
    const required=g.clearTeam!=null&&!g.finish&&g.winner==null
    const cleared=g.clearedTeam!=null&&now-g.clearedAt<.85
    lights.visible=required||cleared
    if(!lights.visible)return
    glow.color.setHex(required?0xff9000:0x2afabc)
    glow.opacity=.34+.15*Math.sin(now*6)
    edge.color.setHex(required?0xc55204:0x006b50)
    stripe.color.setHex(required?0xffed35:0x52ffc2)
  }
}
