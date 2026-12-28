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

// Wrap the print around exactly the same lathed surface as the shirt.
// The UVs stay rectangular in fabric space even on fitted jerseys.
const prints=new Map();
export function printSurface(top,back,small){
 const key=top.geometry.id+':'+back+':'+small;
 if(prints.has(key))return prints.get(key);
 const rings=top.geometry.parameters.points;
 const geo=new T.PlaneGeometry(1,1,16,14),p=geo.attributes.position;
 for(let i=0;i<p.count;i++){
  const y=p.getY(i)*(small?.162:.302)+.024;
  const k=rings.findIndex(r=>r.y>=y),a=rings[k-1],b=rings[k];
  const radius=T.MathUtils.lerp(a.x,b.x,(y-a.y)/(b.y-a.y));
  const angle=p.getX(i)*(small?.8:1.61)-(small?.41:0);
  p.setXYZ(i,(radius+.004)*Math.sin(angle),y,(radius*top.scale.z+.004)*Math.cos(angle));
 }
 p.needsUpdate=true;geo.computeVertexNormals();
 prints.set(key,geo);
 return geo;
}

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
