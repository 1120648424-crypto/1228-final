import * as T from './vendor/three.js';
import {pivot} from './avatar-body.js';
import {asset} from './blender-kit.js';
import kit from './blender/characters.mjs';

// The seated and standing poses use different feet. Pack each resting pose
// only once. Swap the active child instead of hiding it, since Three's
// recursive picking also intersects hidden meshes.
const restMeshes=new Map();
function restingCat(root,compact){
 if(!restMeshes.has(compact)){
   root.updateMatrixWorld(true);
   let count=0,indices=0;
   root.traverse(node=>{
     if(node.isMesh){
       count+=node.geometry.attributes.position.count;
       indices+=node.geometry.index.count;
     }
   });
   const points=new T.BufferAttribute(new Float32Array(count*3),3);
   const normals=new T.BufferAttribute(new Int8Array(count*3),3,true);
   const colors=new T.BufferAttribute(new Float32Array(count*3),3);
   const triangles=new T.BufferAttribute(new Uint16Array(indices),1);
   const p=new T.Vector3(),normal=new T.Matrix3();
   let offset=0,base=0,material;
   root.traverse(node=>{
     if(!node.isMesh)return;
     const {attributes:a,index}=node.geometry;
     material=node.material;
     normal.getNormalMatrix(node.matrixWorld);
     for(let i=0;i<a.position.count;i++){
       p.fromBufferAttribute(a.position,i).applyMatrix4(node.matrixWorld);
       points.setXYZ(base+i,p.x,p.y,p.z);
       p.fromBufferAttribute(a.normal,i).applyNormalMatrix(normal);
       normals.setXYZ(base+i,p.x,p.y,p.z);
     }
     colors.array.set(a.color.array,base*3);
     for(let i=0;i<index.count;i++)triangles.setX(offset++,base+index.getX(i));
     base+=a.position.count;
   });
   const mesh=new T.BufferGeometry();
   mesh.setAttribute('position',points).setAttribute('normal',normals).setAttribute('color',colors);
   mesh.setIndex(triangles);
   mesh.userData.blender=true;
   mesh.name=compact?'orangeStanding':'orangeSeated';
   restMeshes.set(compact,{mesh,material});
 }
 const {mesh,material}=restMeshes.get(compact);
 const rest=new T.Mesh(mesh,material);
 rest.name=mesh.name;
 return rest;
}

// The small and full-size mascot share the same seven Blender meshes.
// Keep the eyes, mouth, hands and tail on their own local pivots.
export function orangeCat(compact=false){
 const root=new T.Group(), body=pivot(root,0,.27,0), head=pivot(body,0,.39,.02);
 root.name='阿橙';
 const add=(parent,name,x=0,y=0,z=0)=>{
   const part=asset(kit,name);
   part.position.set(x,y,z);parent.add(part);
   return part;
 };
 add(head,'orangeHead');
 const eyes=add(head,'orangeEyes',0,.029,0);
 const smile=add(head,'orangeSmile',0,-.097,.331);
 add(body,'orangeJacket');
 const feet=add(body,'orangeFeet');
 if(!compact){
   feet.position.set(0,.113,.097);
   feet.scale.set(1.04,.90,1);
   feet.rotation.x=-.22;
 }
 const restFeetY=feet.position.y;
 const tail=add(body,'orangeTail',.094,-.133,-.145);
 const arms=[-1,1].map(side=>add(body,'orangeArm',side*.194,.08,0));
 function move(type,t){
   const amount=Math.sin(Math.PI*t),bounce=Math.abs(Math.sin(t*3*Math.PI))*amount;
   const sad=type==='sad',speaking=type==='talk',cheer=type==='cheer'||type==='raise';
   const crouch=sad?.033*amount:0;
   body.position.y=(compact?.42:.27)+(cheer?bounce*.209:-crouch);
   feet.position.y=restFeetY+crouch;
   body.rotation.z=(type==='high'?.107:cheer?.072:0)*Math.sin(2*Math.PI*t)*amount;
   head.rotation.y=(speaking?-.12:.14*Math.sin(t*6))*amount;
   head.rotation.x=sad?.43*amount:speaking?.068*Math.sin(t*21)*amount:-bounce*.124;
   head.rotation.z=type==='high'?-.128*amount:0;
   eyes.scale.y=1-(sad?.54:.94*(1-T.MathUtils.smoothstep(Math.abs(t-.37),.008,.06)))*amount;
   smile.scale.set(1+(cheer?.19:0)*amount,1+(speaking?bounce*1.5:cheer?.72*amount:0),1);
   tail.rotation.set(.12*Math.sin(t*12)*amount,Math.sin(t*8)*amount*.42,-.1+amount*.36);
   arms.forEach((arm,i)=>{
     const wave=type==='high'&&!i;
     // Pitch the paws forwards as the shoulders lift. A sad paw reaches
     // the muzzle and a wave stays outside the headphone cups.
     const lift=wave||cheer?amount:0;
     const pitch=-.61-1.72*lift-(sad?1.13*amount:0);
     const spread=.27+lift*(wave?.63+.18*Math.sin(t*24):.71)-(sad?.41*amount:0);
     arm.rotation.set(pitch,0,(i?1:-1)*spread);
   });
 }
 move('',0);
 const idle=restingCat(root,compact);
 function pose(type,t){
   const active=type&&t>0&&t<1;
   const child=active?body:idle;
   if(!child.parent){
     root.remove(active?idle:body);
     root.add(child);
   }
   if(active)move(type,t);
 }
 pose('',0);
 return {root,pose};
}

export function cinemaCat(button){
 let renderer,cat,frame,scene,cam,engaged=false;
 function draw(action=''){
   if(!document.body.classList.contains('seat-cinema')||button.hidden)return;
   if(!renderer){
     renderer=new T.WebGLRenderer({alpha:true,antialias:true});
     renderer.setSize(220,246,false);
     button.prepend(renderer.domElement);
     scene=new T.Scene();cat=orangeCat();scene.add(cat.root);
     cam=new T.OrthographicCamera(-.68,.68,.76,-.76,.1,10);cam.position.set(0,.61,3);
     const sun=new T.DirectionalLight(0xffeed5,2.2);
     sun.position.set(-2,3,4);
     scene.add(new T.HemisphereLight(0xffffff,0xffcfad,1.9),sun);
     cat.root.rotation.y=-1.85;
   }
   cancelAnimationFrame(frame);
   const start=performance.now(),reduce=matchMedia('(prefers-reduced-motion:reduce)').matches;
   const from=cat.root.rotation.y;
   function tick(){
     if(button.hidden||!document.body.classList.contains('seat-cinema'))return;
     const t=reduce?1:Math.min(1,(performance.now()-start)/1700);
     const f=Math.min(1,t*2.7);
     cat.root.rotation.y=from+((engaged?-.12:-1.85)-from)*f*f*(3-2*f);
     cat.pose(action,t);renderer.render(scene,cam);
     if(t<1)frame=requestAnimationFrame(tick);
   }
   tick();
 }
 new MutationObserver(()=>draw()).observe(document.body,{attributes:true,attributeFilter:['class']});
 draw.focus=value=>{engaged=value;draw();};
 return draw;
}
