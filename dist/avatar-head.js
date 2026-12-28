import kit from './blender/characters.mjs';
import {geometry} from './blender-kit.js';
import {faceDetails} from './avatar-details.js';
import * as T from './vendor/three.js';
import {ellipsoid, fabric, piping, pivot} from './avatar-body.js';
import {animalColors,smokeCue} from './avatar-options.mjs';

// Tapered forelocks with a curved tip and a broad root, shared across fans.
const hairTuft=new T.LatheGeometry([[0,-1],[.22,-.82],[.63,-.43],[.91,-.04],[1,.35],[.86,.67],[.52,.92],[0,1]].map(([x,y])=>new T.Vector2(x,y)),14);
const locks=hairTuft.attributes.position;
for(let i=0;i<locks.count;i++){
 const y=locks.getY(i);
 locks.setX(i,locks.getX(i)-.48*y*y);
 locks.setZ(i,locks.getZ(i)-.65*y*y);
}
hairTuft.computeVertexNormals();
const pointedEar=new T.ConeGeometry(1,2,18);
const horn=new T.TorusGeometry(1,.31,10,25,Math.PI*1.42);
const dark=fabric('#292139');
const maleEye=geometry(kit,'supporterEye'),femaleEye=geometry(kit,'supporterEye',{iris:0xA35449});
const browShape=geometry(kit,'supporterBrow');
browShape.userData.avatarPart=true;

export function makeHead(parent, skin) {
 const head=pivot(parent,0,.442,0);
 const faceMaterial=fabric('#edb597');
 const face=ellipsoid(head,faceMaterial,0,0,0,1,1,1,new T.SphereGeometry(1,32,24));
 const positions=face.geometry.attributes.position;
 const original=positions.array.slice();
 // Bake soft cheek colour, hairline occlusion and the chin falloff into the face.
 const shades=new T.BufferAttribute(new Float32Array(positions.count*3),3);
 face.geometry.setAttribute('color',shades);
 faceMaterial.vertexColors=true;
 const hair=fabric('#30202a',.59), brow=fabric('#30202a'), lip=fabric('#843e4d');
 const iris=new T.MeshStandardMaterial({vertexColors:true,roughness:.39});
 const innerEar=fabric('#d88b83'), muzzleColor=fabric('#f2c8bc'), noseColor=fabric('#673e49');
 const neck=ellipsoid(parent,skin,0,.237,0,.083,.105,.079);
 const eyes=[], ears=[];
 for(const side of [-1,1]) {
  const eye=pivot(head,side*.08,.024,.176);
  const pupil=ellipsoid(eye,iris,0,0,0,1,1,1,maleEye);
  const eyebrow=ellipsoid(head,brow,side*.083,.085,.171,1,1,1,browShape);
  eyebrow.rotation.z=side*-.15;
  eyes.push({side,eye,pupil,eyebrow});
  const ear=pivot(head,side*.19,-.005,-.008);
  ellipsoid(ear,skin,0,0,0,.037,.057,.035);
  ellipsoid(ear,innerEar,0,0,.025,.022,.035,.013);
  ears.push({side,ear});

 }
 const nose=ellipsoid(head,skin,0,-.035,.195,.034,.036,.035);
 const muzzle=ellipsoid(head,muzzleColor,0,-.065,.183,.117,.078,.076);
 const animalNose=ellipsoid(head,noseColor,0,-.025,.25,.038,.025,.022);
 const mouth=new T.Mesh(new T.BufferGeometry(),lip);
 head.add(mouth);
 const mouthOrigin=pivot(head,0,-.104,.185);
 const pursedMouth=ellipsoid(mouthOrigin,lip,0,0,.001,.019,.012,.006);
 pursedMouth.visible=false;
 let mouthKey='';
 const hairTop=ellipsoid(head,hair,0,.108,-.013,.199,.135,.176);
 const hairBack=ellipsoid(head,hair,0,.017,-.087,.191,.182,.124);
 const fringes=[-.136,-.082,-.002,.079,.141].map((x,i)=>{
  const tuft=ellipsoid(head,hair,x,.157,.15,.053,.097,.043,hairTuft);
  tuft.rotation.order='YXZ';
  return tuft;
 });
 const sideLocks=[-1,1].map(side=>{
  const lock=ellipsoid(head,hair,side*.161,-.097,-.044,.067,.194,.096);
  lock.rotation.z=side*.14;
  return lock;
 });
 let styling;
 function addStyling(){
  const sweep=ellipsoid(head,hair,-.054,.142,.092,.174,.084,.119);
  sweep.rotation.z=.32;
  const temple=ellipsoid(head,hair,.143,.103,.044,.068,.124,.095);
  temple.rotation.z=.24;
  const pony=pivot(head,.05,.088,-.16);
  const tail=ellipsoid(pony,hair,.035,-.091,-.062,.086,.201,.099);
  tail.rotation.z=.34;
  const accessory=fabric('#efa55c',.34);
  ellipsoid(pony,accessory,.009,-.015,.001,.06,.037,.051);
  const gaze=eyes.map(({side,eye})=>piping(eye,dark,[
   [-side*.035,.013,.016],[0,.038,.018],[side*.032,.023,.017],[side*.052,.034,.011]
  ],.005));
  const earrings=ears.map(({ear})=>{
   const drop=pivot(ear,0,-.042,.015);
   ellipsoid(drop,accessory,0,-.007,0,.009,.01,.009);
   ellipsoid(drop,accessory,0,-.024,0,.014,.019,.01);
   return drop;
  });
  return {sweep,temple,pony,gaze,earrings};
 }
 const wool=Array.from({length:8},(_,i)=>{
  const angle=i*Math.PI/4;
  return ellipsoid(head,skin,Math.cos(angle)*.136,.155+Math.sin(angle)*.046,.018,.092,.086,.116);
 });
 const horns=[-1,1].map(side=>{
  const mesh=ellipsoid(head,fabric('#c19b72'),side*.171,.146,-.045,.061,.078,.069,horn);
  mesh.rotation.z=side*-.68;
  return mesh;
 });
 const wolfEars=[-1,1].map(side=>{
  const tip=pivot(head,side*.15,.171,-.03);
  tip.rotation.z=-side*.29;
  ellipsoid(tip,skin,0,0,0,.083,.127,.072,pointedEar);
  ellipsoid(tip,innerEar,0,.005,.036,.045,.074,.025,pointedEar);
  return tip;
 });
 const hat=pivot(head,0,.125,0);
 const hatFabric=fabric('#233c56'), hatEdge=fabric('#6a9bbb');
 const cap=ellipsoid(hat,hatFabric,0,.012,-.005,.211,.1,.184);
 const brim=ellipsoid(hat,hatEdge,0,-.025,.117,.166,.019,.142);
 const details=faceDetails(head);
 let shapeKey='';
 function style(data, skinColor) {
  const animal=animalColors[data.style], sleepy=data.style==='sleepy';
  const female=data.gender==='female'&&!animal;
  const width=(animal ? .229 : female ? .185 : .19)*(1+data.faceWidth*.0018);
  const depth=animal?.203:.183;
  const jaw=data.jawWidth*.0025+(female?-.24:0);
  const height=animal?.206:female?.212:.221;
  if(female&&!styling)styling=addStyling();
  lip.color.set(female?'#a74763':'#843e4d');

  skin.color.set(animal?.[0]??skinColor);
  faceMaterial.color.copy(skin.color);
  if(animal) {
   muzzleColor.color.set(animal[1]);
   noseColor.color.set(animal[2]);
  }
  innerEar.color.copy(skin.color).lerp(new T.Color('#e47891'),.48);
  nose.visible=!animal;
  muzzle.visible=animalNose.visible=Boolean(animal);
  const key=[width,depth,jaw,height,!!animal,data.paint].join('/');
  if(shapeKey!==key) {
   shapeKey=key;
   for(let i=0;i<positions.count;i++) {
    const x=original[i*3], y=original[i*3+1], z=original[i*3+2];
    const cheek=animal||z<0||data.paint&&data.paint!=='none'?0:Math.exp(-((Math.abs(x)-.59)**2*25+(y+.2)**2*52));
    const temple=Math.max(0,Math.abs(x)-.62);
    const shadow=1-.12*Math.max(0,-y)-.2*T.MathUtils.smoothstep(y,.33,.8)-temple*.21;
    // A spherical upper face keeps the eye, glasses and face-paint sliders
    // aligned. Only narrow the chin below the paint bands.
    const chin=animal?0:T.MathUtils.smoothstep(-y,.36,.98);
    shades.setXYZ(i,shadow*(1+.08*cheek),shadow*(1-.28*cheek),shadow*(1-.15*cheek));
    positions.setXYZ(i,x*width*(1+Math.max(0,-y)*jaw-.12*chin),y*height,z*depth+.014*chin);
   }
   shades.needsUpdate=positions.needsUpdate=true;
   face.geometry.computeVertexNormals();
   face.geometry.computeBoundingSphere();
  }
  const spacing=.079*(width/.19)*(1+data.eyeSpacing*.002);
  for(const {side,eye,pupil,eyebrow} of eyes) {
   eye.position.set(side*spacing,.028,depth*Math.sqrt(1-(spacing/width)**2)-.001);
   eye.rotation.y=side*Math.asin(spacing/width)*.85;
   const size=1+data.eyeSize*.003;
   eye.scale.set(size*(female?1.08:1),size*(sleepy?.38:female?.94:1),size*.76);
   eye.userData.normalHeight=eye.scale.y;
   pupil.geometry=female?femaleEye:maleEye;
   eyebrow.position.set(eye.position.x,.081,eye.position.z-.009);
   eyebrow.rotation.y=eye.rotation.y;
   eyebrow.scale.set(side*(female?.94:.99),female?.80:1.02,1);
  }
  for(const {side,ear} of ears) {
   ear.visible=data.style!=='wolf';
   ear.position.set(side*(width*(animal? .89:1)),animal?.108:-.008,-.021);
   ear.scale.setScalar(animal?1.75:1);
   ear.rotation.z=side*(data.style==='bear'?.25:.55);
  }
  details(data,width,spacing,depth,height,jaw,animal);
  nose.scale.set(female?.019:.024,female?.023:.026,female?.017:.02).multiplyScalar(1+data.noseSize*.004);
  nose.position.z=depth-.002;
  animalNose.scale.set(.038,.025,.022).multiplyScalar(1+data.noseSize*.004);
  const surfaceZ=depth*Math.sqrt(1-(.104/height)**2)+.014*T.MathUtils.smoothstep(.104/height,.36,.98);
  mouthOrigin.position.z=animal?.253:surfaceZ+.006;
  const nextMouth=[data.smile,depth,height,width,jaw,Boolean(animal),sleepy].join('/');
  if(mouthKey!==nextMouth){
   mouthKey=nextMouth;
   const points=[-1,-.7,-.32,0,.32,.7,1].map(t=>{
    const x=t*.045, y=-.104+t*t*(.011+data.smile*.00029);
    const chin=T.MathUtils.smoothstep(-y/height,.36,.98);
    const section=width*(1-y/height*jaw-.12*chin);
    const z=depth*Math.sqrt(Math.max(0,1-(x/section)**2-(y/height)**2))+.014*chin;
    return new T.Vector3(x,y,animal?.254:z+.004);
   });
   mouth.geometry.dispose();
   mouth.geometry=new T.TubeGeometry(new T.CatmullRomCurve3(points),12,sleepy?.004:.0057,7,false);
  }
  const hairstyle=data.hair??'short', long=hairstyle==='long', buzz=hairstyle==='buzz';
  hair.color.set(/^#[0-9a-f]{6}$/i.test(data.hairColor)?data.hairColor:'#30202a');
  brow.color.copy(animal?dark.color:hair.color);
  hairTop.visible=hairBack.visible=!animal&&hairstyle!=='none';
  hairTop.scale.set(width+.012,buzz?.11:.135,depth-.002);
  hairTop.position.y=buzz?.122:.123;
  hairBack.scale.x=width+.004;
  fringes.forEach((tuft,i)=>{
   tuft.visible=hairTop.visible&&!buzz&&(!female||hairstyle==='spiky');
   const r=(i-2)/2,spiky=hairstyle==='spiky';
   tuft.position.set([-.144,-.083,-.003,.08,.144][i]*width/.19,.164-.03*r*r+(spiky?.043:0),depth*(.88-.31*r*r));
   tuft.scale.set((i===2?.067:.052)*width/.19,spiky?.118:[.089,.116,.103,.087,.087][i],.04);
   tuft.rotation.set(spiky?.25:-.47,r*.76,spiky?-.31:[-.32,-.61,-.83,-.58,.41][i],'YXZ');
  });
  sideLocks.forEach(lock=>lock.visible=hairTop.visible&&long&&!female);
  if(styling){
   styling.sweep.visible=styling.temple.visible=female&&hairTop.visible&&!buzz&&hairstyle!=='spiky';
   styling.sweep.scale.x=width*.97;
   styling.pony.visible=female&&long;
   for(const lash of styling.gaze)lash.visible=female;
   for(const earring of styling.earrings)earring.visible=female;
  }
  wool.forEach(curl=>curl.visible=data.style==='sheep'||sleepy);
  horns.forEach(mesh=>mesh.visible=data.style==='sheep'||sleepy);
  wolfEars.forEach(mesh=>mesh.visible=data.style==='wolf');
  hat.visible=!animal&&['cap','beanie','bucket'].includes(data.hat);
  cap.scale.y=data.hat==='beanie'?.132:.098;
  cap.material.color.set(data.hat==='beanie'?'#ad4460':'#233c56');
  brim.visible=data.hat==='cap'||data.hat==='bucket';
  brim.position.z=data.hat==='bucket'?0:.117;
  brim.scale.set(.193,.019,data.hat==='bucket'?.222:.142);
  neck.position.y=.244;
 }
 function express(action,strength,time){
  const cheer=action==='cheer'||action==='raise'||action==='flare';
  const blink=action==='idle'?0:1-T.MathUtils.smoothstep(Math.abs(time-.4),.008,.076);
  for(const {side,eye,eyebrow} of eyes){
   const squint=action==='dance'&&side<0?.84:action==='smoke'?.42:action==='gas'?.28:cheer?.24:0;
   eye.scale.y=eye.userData.normalHeight*(1-Math.max(squint,blink*.95)*strength);
   eyebrow.position.y=.081+(cheer?.014:action==='nooo'?.009:0)*strength;
   eyebrow.rotation.z=side*(-.15+(action==='nooo'?-.35:cheer?.31:0)*strength);
  }
  mouth.scale.x=1+(cheer?.31:action==='nooo'?-.35:0)*strength;
  const smoking=action==='smoke'&&time>.44&&time<smokeCue+.68;
  mouth.visible=!smoking;
  pursedMouth.visible=smoking;
  pursedMouth.scale.y=.009+.008*T.MathUtils.smoothstep(time,smokeCue-.08,smokeCue+.14);
  if(styling)styling.pony.rotation.z=Math.sin(time*9)*strength*.15;
 }
 return {head,mouthOrigin,style,express};
}
