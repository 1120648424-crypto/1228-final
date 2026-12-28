import * as T from './vendor/three.js';

// Cross-sections along the shoe, from the heel to the toe. The outsole is
// flat under the heel and ball, then curves up at the toe.
function trainer(sole){
 const rings=sole?[
  [-.094,.045,-.084,-.056],[-.078,.077,-.091,-.05],[-.033,.086,-.091,-.051],
  [.036,.079,-.084,-.054],[.115,.089,-.091,-.055],[.169,.078,-.085,-.05],
  [.198,.047,-.071,-.042],[.207,.009,-.06,-.043]
 ]:[
  [-.089,.043,-.063,.045],[-.071,.072,-.057,.065],[-.032,.08,-.055,.069],
  [.031,.077,-.059,.083],[.088,.08,-.062,.042],[.135,.084,-.061,.018],
  [.175,.07,-.057,.009],[.199,.028,-.053,-.014],[.201,.004,-.049,-.029]
 ];
 const pos=[],index=[],count=12;
 for(const [j,[z,width,low,high]] of rings.entries()){
  for(let i=0;i<count;i++){
   const a=i*Math.PI*2/count,x=Math.cos(a),y=Math.sin(a);
   const curve=v=>Math.sign(v)*Math.abs(v)**.63;
   pos.push(width*curve(x),(low+high+(high-low)*curve(y))*.5,z);
   const p=j*count+i,q=j*count+(i+1)%count;
   if(j)index.push(p-count,q-count,p,q-count,q,p);
  }
 }
 const last=pos.length/3-count;
 for(let i=1;i<count-1;i++)index.push(0,i+1,i,last,last+i,last+i+1);
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
 geo.setIndex(index);geo.computeVertexNormals();
 geo.userData.avatarPart=true;
 return geo;
}
export const upper=trainer(false),outsole=trainer(true);

const shade=new T.PlaneGeometry(1,1);
shade.rotateX(-Math.PI/2);
const contact=new T.ShaderMaterial({
 transparent:true,depthWrite:false,
 vertexShader:`varying vec2 coord;
 void main(){coord=uv*2.-1.;
 vec4 p=vec4(position,1.);
 #ifdef USE_INSTANCING
 p=instanceMatrix*p;
 #endif
 gl_Position=projectionMatrix*modelViewMatrix*p;}`,
 fragmentShader:`varying vec2 coord;
 void main(){float fade=max(0.,1.-dot(coord,coord));
 gl_FragColor=vec4(.018,.024,.06,.55*fade*fade);}`
});
export function groundShadow(parent){
 const mesh=new T.Mesh(shade,contact);
 mesh.name='contact-shadow';
 mesh.scale.set(.94,1,.71);
 mesh.position.set(0,.006,.014);
 mesh.renderOrder=-2;
 parent.add(mesh);
 return mesh;
}

// Narrow rolled borders and the woven front mark are solid vertex colours.
// A band is collected by the existing skin pass along with its parent joint.
const bandCache=new Map()
const bandCloth=new T.MeshStandardMaterial({vertexColors:true,roughness:.69})
function bandShape(kit,large){
  const key=kit.id*2+Number(large)
  if(bandCache.has(key))return bandCache.get(key)
  const position=[],colors=[],index=[]
  const segments=large?32:14
  const point=(a,y,r,c)=>{
    position.push(Math.sin(a)*r,y,Math.cos(a)*r)
    colors.push(c.r,c.g,c.b)
  }
  const strips=[
    [-.5,-.43,.979,1,kit.deep],
    [-.43,-.29,1,1,kit.id===4?kit.edge:kit.light],
    [-.29,.29,1,1.003,kit.tape],
    [.29,.4,1.003,1,kit.id===2?kit.light:kit.edge],
    [.4,.5,1,.979,kit.deep]
  ]
  for(const [lo,hi,r0,r1,hex] of strips){
    const c=new T.Color(hex)
    for(let i=0;i<=segments;i++){
      const a=(i/segments-.5)*Math.PI*2,k=position.length/3
      point(a,lo,r0,c);point(a,hi,r1,c)
      if(i)index.push(k-2,k,k-1,k-1,k,k+1)
    }
  }
  if(large){
    const ink=new T.Color(kit.id===1?kit.deep:kit.light)
    for(const poly of kit.badge){
      const base=position.length/3
      for(let i=0;i<poly.length;i+=2){
        point(poly[i]*.185,poly[i+1]*.345,1.019,ink)
        if(i<4)continue
        const k=base+i/2
        const sign=(poly[i-2]-poly[0])*(poly[i+1]-poly[1])-(poly[i-1]-poly[1])*(poly[i]-poly[0])
        if(sign>0)index.push(base,k-1,k)
        else index.push(base,k,k-1)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setIndex(index);g.computeVertexNormals()
  g.userData.avatarPart=true
  bandCache.set(key,g)
  return g
}
export function uniformBand(parent,kit,large,y,z,xr,h,zr){
  const name=large?'uniform-headband':'uniform-wrap'
  let band=parent.children.find(o=>o.name===name)
  if(!kit){if(band)band.visible=false;return}
  const g=bandShape(kit,large)
  if(!band){
    band=new T.Mesh(g,bandCloth)
    band.name=name
    band.castShadow=true
    parent.add(band)
  }
  band.geometry=g
  band.visible=true
  band.position.set(0,y,z)
  band.scale.set(xr,h,zr)
}
