import {uniformStyle} from './avatar-options.mjs'
import kitParts from './blender/characters.mjs';
import {geometry} from './blender-kit.js';
import {outsole,upper,uniformBand} from './avatar-kit.js';
import * as T from './vendor/three.js';

const profiles = {
 torso: [[0,-.245],[.184,-.245],[.222,-.231],[.224,-.211],[.233,-.192],[.229,-.165],[.216,-.114],[.218,-.066],[.243,.018],[.26,.091],[.262,.139],[.231,.181],[.163,.217],[.092,.237],[0,.237]],
 fittedTop: [[0,-.235],[.19,-.235],[.209,-.216],[.202,-.18],[.183,-.118],[.18,-.069],[.191,-.024],[.217,.028],[.24,.075],[.252,.118],[.248,.16],[.224,.193],[.175,.216],[.102,.237],[0,.237]],
 pelvis: [[0,-.105],[.14,-.105],[.202,-.083],[.226,-.034],[.224,.016],[.21,.067],[.193,.092],[0,.092]],
 upperArm: [[0,-.265],[.055,-.26],[.072,-.229],[.081,-.192],[.08,-.144],[.093,-.067],[.094,-.019],[.082,.023],[.058,.051],[0,.065]],
 forearm: [[0,-.207],[.042,-.201],[.048,-.171],[.061,-.125],[.072,-.076],[.073,-.032],[.065,.009],[.044,.042],[0,.051]],
 thigh: [[0,-.327],[.063,-.323],[.09,-.29],[.092,-.25],[.102,-.205],[.107,-.129],[.116,-.052],[.116,.005],[.093,.045],[0,.061]],
 shin: [[0,-.283],[.062,-.281],[.067,-.262],[.067,-.24],[.074,-.231],[.071,-.218],[.085,-.124],[.092,-.075],[.085,-.012],[.068,.027],[0,.054]]
};
const geometries = Object.fromEntries(Object.entries(profiles).map(([name, rings]) => [
 name, new T.LatheGeometry(rings.map(([radius,y]) => new T.Vector2(radius,y)),name==='torso'||name==='fittedTop'?32:16,-Math.PI)
]));
const smooth = new T.SphereGeometry(1,20,14);
const smallRound = new T.SphereGeometry(1,12,8);
const palmShape=geometry(kitParts,'fanPalm'),trimShape=geometry(kitParts,'trainerTrim');
smallRound.userData.avatarPart=palmShape.userData.avatarPart=true;
const tube = new T.CylinderGeometry(1,1,1,20,1,true);
const shorts=new T.LatheGeometry([[.099,-.262],[.102,-.254],[.107,-.213],[.117,-.1],[.12,-.042],[.118,.012]].map(([r,y])=>new T.Vector2(r,y)),16,-Math.PI);
const hemline=new T.CylinderGeometry(.106,.103,.027,16,1,true);
const welt=new T.CylinderGeometry(.103,.101,.011,16,1,true);
export function piping(parent, material, points, radius=.008) {
 const curve=new T.CatmullRomCurve3(points.map(point=>new T.Vector3(...point)));
 const mesh=new T.Mesh(new T.TubeGeometry(curve,9,radius,5,false),material);
 parent.add(mesh);
 return mesh;
}

export function ellipsoid(parent, geometryMaterial, x,y,z, sx,sy,sz, geometry=Math.max(sx,sy,sz)<.086?smallRound:smooth) {
 const mesh=new T.Mesh(geometry,geometryMaterial);
 mesh.position.set(x,y,z);
 mesh.scale.set(sx,sy,sz);
 parent.add(mesh);
 return mesh;
}

export function pivot(parent,x,y,z) {
 const group=new T.Group();
 group.position.set(x,y,z);
 parent.add(group);
 return group;
}

export function fabric(color, roughness=.87) {
 return new T.MeshStandardMaterial({color,roughness});
}

// Narrow fabric strips sample the same cross sections as the jersey. Use
// one indexed surface for both shoulders and the waist so trims never float
// above a narrower shirt when switching the body cut or gender.
const seamShapes=new Map();
function seams(profile,depth,style,side=0){
 const key=profile+':'+depth+':'+style+':'+side;
 if(seamShapes.has(key))return seamShapes.get(key);
 const points=[],indices=[],rings=profiles[profile];
 function strip(s,samples,width){
  for(const [i,[y,a]] of samples.entries()){
   const ix=rings.findIndex(([,h])=>h>=y),[r0,h0]=rings[ix-1],[r1,h1]=rings[ix];
   const r=T.MathUtils.lerp(r0,r1,(y-h0)/(h1-h0))+.0017, j=points.length/3;
   for(const sign of [-1,1]){
    const angle=s*(a+sign*.5*width/r);
    points.push(r*Math.sin(angle),y,r*depth*Math.cos(angle)+.0007);
   }
   if(i)indices.push(...(s>0?[j-2,j-1,j,j-1,j+1,j]:[j-2,j,j-1,j-1,j,j+1]));
  }
 }
 if(side){
  strip(side,[[-.202,1.02],[-.144,1.15],[-.124,1.19],[-.075,1.17],[-.05,1.09]],.012);
 }else for(const s of [-1,1]){
  if(style==='jersey'||style==='warmup'){
   const angle=style==='warmup'?.12:0;
   strip(s,[[.08,1.16-angle],[.118,1.05-angle],[.14,.97-angle],[.16,.91-angle],
            [.18,.81-angle],[.193,.75-angle],[.215,.68-angle],[.222,.62-angle]],.016);
   strip(s,[[-.192,.92],[-.165,.99],[-.118,1.08],[-.089,1.13],[-.066,1.16]],.009);
  }else if(style==='basketball'){
   strip(s,[[.026,1.22],[.091,1.18],[.126,1.10],[.16,1],[.181,.96],[.193,.904],[.21,.89]],.015);
  }
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(points,3));
 g.setIndex(indices);g.computeVertexNormals();g.userData.avatarPart=true;
 seamShapes.set(key,g);
 return g;
}

// Keep one coordinate convention for the football and boxing IK solvers.
function joint(parent,x,y,z){
 const node=new T.Bone();
 node.position.set(x,y,z);
 parent.add(node);
 return node;
}

export function makeBody(parent,skin){
 const panel=fabric('#ffffff'),trim=fabric('#e7effa'),cloth=fabric('#142039');
 const sleeveFabric=fabric('#236df2'),shoe=fabric('#1b2842',.58),sole=fabric('#f7f5ea',.72);
 const laces=new T.MeshStandardMaterial({vertexColors:true,roughness:.69});
 const body=pivot(parent,0,.69,0);
 const torso=pivot(body,0,.261,0);
 const top=ellipsoid(torso,panel,0,0,0,1,1,.62,geometries.torso);
 const pelvis=ellipsoid(body,cloth,0,-.004,0,1,1,.73,geometries.pelvis);
 const hem=ellipsoid(torso,trim,0,-.212,0,.232,.019,.145,tube);
 const collar=ellipsoid(torso,trim,0,.222,.018,.117,.037,.096,tube);
 const pipingTop=new T.Mesh(seams('torso',.62,'jersey'),trim);
 torso.add(pipingTop);
 const arms=[],legs=[];
 for(const side of [-1,1]) {
  const shoulder=joint(torso,side*.233,.151,0);
  const elbow=joint(shoulder,0,-.233,0);
  const forearm=ellipsoid(elbow,skin,0,0,0,1,1,.91,geometries.forearm);
  const sleeve=ellipsoid(shoulder,sleeveFabric,0,0,0,1,1,.94,geometries.upperArm);
  const cuff=ellipsoid(shoulder,trim,0,-.202,0,.082,.028,.078,tube);
  const wrist=ellipsoid(elbow,trim,0,-.166,0,.064,.037,.062,tube);
  const palm=ellipsoid(elbow,skin,0,-.233,.006,.059,.076,.05,palmShape);
  const thumb=ellipsoid(elbow,skin,-side*.039,-.206,.028,.028,.036,.026);
  arms.push({grip:-.233,handSkin:skin,side,shoulder,elbow,forearm,cuff,wrist,sleeve,palm,thumb});

  const hip=joint(body,side*.122,-.028,0);
  const knee=joint(hip,0,-.283,0);
  const ankle=joint(knee,0,-.288,0);
  const thigh=ellipsoid(hip,cloth,0,0,0,1,1,.96,geometries.thigh);
  const calf=ellipsoid(knee,cloth,0,0,0,1,1,.96,geometries.shin);
  ellipsoid(ankle,shoe,0,0,0,1,1,1,upper);
  ellipsoid(ankle,sole,0,0,0,1,1,1,outsole);
  const details=new T.Mesh(trimShape,laces);
  details.name='trainerTrim';
  ankle.add(details);
  hip.name=side<0?'hipL':'hipR';
  knee.name=side<0?'kneeL':'kneeR';
  legs.push({side,hip,knee,ankle,thigh,calf});
 }

 for(const {side,thigh,calf} of legs){
  thigh.add(new T.Mesh(seams('thigh',1,'stripe',side),trim));
  calf.add(new T.Mesh(seams('shin',1,'stripe',side),trim));
 }
 const rings=[];
 function dress({female,jerseyColor,warmup,uniform},corner){
  const variant=uniformStyle(uniform);
  const profile=female?'fittedTop':'torso';
  const depth=female?.73:.62;
  const bare=corner&&!warmup;
  sleeveFabric.color.set(jerseyColor);
  trim.color.copy(sleeveFabric.color).lerp(new T.Color(0xffffff),corner?.64:.79);
  shoe.color.set(corner?0x23304c:0x222d46);
  if(corner)shoe.color.lerp(sleeveFabric.color,.38);
  if(variant){
   trim.color.set(variant.edge);
   shoe.color.set(variant.boot);
  }
  sole.color.set(variant?.sole??0xf7f5ea);
  cloth.color.set(0x111a30).lerp(sleeveFabric.color,corner?.10:.02);
  top.geometry=geometries[profile];
  top.scale.z=depth;
  pelvis.scale.set(female?.887:.96,female?.86:.92,.62);
  torso.position.y=female?.249:.261;
  hem.scale.set(female?.212:.232,corner?.028:.019,female?.155:.145);
  pipingTop.geometry=seams(profile,depth,corner?'basketball':'jersey');
  collar.scale.set(corner?.14:.117,.037,corner?.105:.096);
  const sx=female?.85:1,sz=female?.88:1;
  for(const {side,shoulder,forearm,cuff,wrist,sleeve,palm,thumb} of arms){
   shoulder.position.x=side*(female?.21:.228);
   sleeve.material=bare?skin:sleeveFabric;
   forearm.material=warmup?sleeveFabric:skin;
   sleeve.scale.x=sx;sleeve.scale.z=.94*sz;
   cuff.visible=!corner&&!warmup;
   cuff.scale.set(.082*sx,.036,.078*sz);
   wrist.visible=!variant&&(corner||warmup);
   uniformBand(forearm.parent,variant,false,-.159,0,.067*sx,.063,.065*sz);
   wrist.scale.set(.067*sx,.048,.065*sz);
   palm.visible=thumb.visible=!corner;
   forearm.scale.x=sx;forearm.scale.z=.91*sz;
  }
  if(corner&&!rings.length)for(const {thigh,knee} of legs){
   // Double satin hem and matching sock welt keep each corner readable.
   thigh.children[0].scale.set(1.1,1,1.1);
   rings.push(ellipsoid(thigh,cloth,0,0,0,1,1,1,shorts));
   rings.push(ellipsoid(thigh,sleeveFabric,0,-.239,0,1,1,1,hemline));
   rings.push(ellipsoid(thigh,trim,0,-.259,0,1,1,1,welt));
   rings.push(ellipsoid(knee,sleeveFabric,0,-.211,0,.077,.022,.077,tube));
  }
  for(const {side,hip,thigh,calf,ankle} of legs){
   const lacing=ankle.getObjectByName('trainerTrim');
   if(lacing)lacing.geometry=variant?geometry(kitParts,'trainerTrim',{accent:variant.edge}):trimShape;
   hip.position.x=side*(female?.105:.115);
   hip.scale.x=female?.89:1;
   thigh.scale.z=calf.scale.z=female?.9:.96;
  }
 }
 return {body,torso,top,dress,arms,legs};
}
