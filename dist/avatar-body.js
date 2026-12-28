import kitParts from './blender/characters.mjs';
import {geometry} from './blender-kit.js';
import {legsPose} from './avatar-motion.mjs';
import {outsole,upper} from './avatar-kit.js';
import {poseGesture} from './upset-gesture.js';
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
const boneWhite=new T.Color('#fff3e1');
const coolWhite=new T.Color('#efffff');
function makeZipGeometry(profile, depth) {
  const pts = profile
    .filter(([r, y]) => y >= -.22 && y <= .22 && r > 0)
    .map(([r, y]) => new T.Vector3(0, y, r * depth + .002));
  const geo = new T.TubeGeometry(
    new T.CatmullRomCurve3(pts),
    16,
    .006,
    7,
    false
  );
  geo.userData.avatarPart = true;
  return geo;
}
const zipGeoRegular = makeZipGeometry(profiles.torso, .62);
const zipGeoFitted = makeZipGeometry(profiles.fittedTop, .73);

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

// The palms move toward a common point, with the elbows pointing down and out.
const down=new T.Vector3(0,-1,0),target=new T.Vector3(),joint=new T.Vector3();
const upperPose=new T.Quaternion(),lowerPose=new T.Quaternion();
const _waOffset=new T.Vector3();
function clapPose({shoulder,elbow,side},time,strength){
 const open=(.5+.5*Math.cos(time*15))**1.45;
 const half=.043+.175*open;
 target.set(side*half,.1+.026*open,.333-.047*open).sub(shoulder.position);
 const distance=target.length(),len=-elbow.position.y;
 target.normalize();
 joint.set(side*.64,-1,-.1);
 joint.addScaledVector(target,-joint.dot(target)).normalize()
  .multiplyScalar(Math.sqrt(Math.max(0,len*len-distance*distance/4))).addScaledVector(target,distance/2);
 upperPose.setFromUnitVectors(down,joint.divideScalar(len));
 target.multiplyScalar(distance).addScaledVector(joint,-len);
 target.applyQuaternion(lowerPose.copy(upperPose).invert()).divide(shoulder.scale);
 lowerPose.setFromUnitVectors(down,target.normalize());
 shoulder.quaternion.slerp(upperPose,strength);
 elbow.quaternion.slerp(lowerPose,strength);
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

export function makeBody(parent, skin) {
 const shirt=fabric('#3d89d4'), trim=fabric('#c7ecff'), cloth=fabric('#1d2a41');
 const panel=fabric('#ffffff'), sleeveFabric=fabric('#3d89d4');
 const shoe=fabric('#222d46',.58), sole=fabric('#ece8df',.72), pocketFabric=fabric('#3d89d4');
 const laces=new T.MeshStandardMaterial({vertexColors:true,roughness:.69});
 const body=pivot(parent,0,.69,0);
 const torso=pivot(body,0,.261,0);
 const top=ellipsoid(torso,shirt,0,0,0,1,1,.62,geometries.torso);
 const pelvis=ellipsoid(body,cloth,0,-.004,0,1,1,.73,geometries.pelvis);
 const hem=ellipsoid(torso,trim,0,-.216,0,.238,.024,.15,tube);
 const collar=ellipsoid(torso,trim,0,.222,.018,.117,.037,.096,tube);
 const hood=ellipsoid(torso,cloth,0,.174,-.139,.168,.128,.114);
const zipRegular=new T.Mesh(zipGeoRegular,trim);zipRegular.visible=false;torso.add(zipRegular);
const zipFitted=new T.Mesh(zipGeoFitted,trim);zipFitted.visible=false;torso.add(zipFitted);
 const pocket=ellipsoid(torso,pocketFabric,0,-.151,.108,.159,.063,.045);
 const strings=[-.07,.07].map(x=>ellipsoid(torso,trim,x,.105,.164,.009,.091,.012));
 const arms=[], legs=[];
 for(const side of [-1,1]) {
  const shoulder=pivot(torso,side*.233,.151,0);
  const elbow=pivot(shoulder,0,-.233,0);
  const forearm=ellipsoid(elbow,skin,0,0,0,1,1,.91,geometries.forearm);
  const sleeve=ellipsoid(shoulder,sleeveFabric,0,0,0,1,1,.94,geometries.upperArm);
  const cuff=ellipsoid(shoulder,trim,0,-.202,0,.082,.028,.078,tube);
  const wrist=ellipsoid(elbow,trim,0,-.166,0,.064,.037,.062,tube);
  const palm=ellipsoid(elbow,skin,0,-.233,.006,.059,.076,.05,palmShape);
  const thumb=ellipsoid(elbow,skin,-side*.039,-.206,.028,.028,.036,.026);
  arms.push({grip:-.233,handSkin:skin,side,shoulder,elbow,forearm,cuff,wrist,sleeve,palm,thumb});

  const hip=pivot(body,side*.122,-.028,0);
  const knee=pivot(hip,0,-.283,0);
  const ankle=pivot(knee,0,-.288,0);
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
 let fitted=false;
 const pipingTop=new T.Mesh(seams('torso',.62,'jersey'),trim);
 torso.add(pipingTop);
 const pockets=[-1,1].map(side=>piping(torso,trim,
  [[side*.127,-.156,.136],[side*.105,-.13,.138],[side*.085,-.108,.132]],.005));
 for(const {side,thigh,calf} of legs){
  thigh.add(new T.Mesh(seams('thigh',1,'stripe',side),trim));
  calf.add(new T.Mesh(seams('shin',1,'stripe',side),trim));
 }
 function dress(outfit,color,width,female,kit,texture) {
  fitted=female;
  const hoodie=outfit==='hoodie', tracksuit=outfit==='warmup';
  shirt.color.set(color);
  const basketball=outfit==='jersey'&&kit.sport==='basketball';
  const accent=new T.Color(kit.accent);
  if(panel.map!==texture){
   panel.map=texture;
   panel.needsUpdate=true;
  }
  top.material=panel;
  sleeveFabric.color.copy(shirt.color);
  if(kit.team==='T1'||kit.team==='Arsenal'||kit.team==='Aston Villa'){
   sleeveFabric.color.lerp(accent,kit.team==='T1'?.33:.86);
  }
  pocketFabric.color.copy(shirt.color).multiplyScalar(.82);
  trim.color.copy(shirt.color).lerp(fitted?boneWhite:coolWhite,fitted?.9:.73);
  if(kit.color)trim.color.copy(accent);
  cloth.color.set(tracksuit?'#27384e':hoodie?'#344155':'#202c43');
  torso.scale.set(width,hoodie?1.05:1,hoodie?1.1:1);
  top.geometry=fitted?geometries.fittedTop:geometries.torso;
  top.scale.z=fitted?.73:.62;
  pelvis.scale.set(fitted?.887:.96,fitted?.86:.92,.62);
  torso.position.y=fitted?.249:.261;
  hem.scale.set(fitted?.212:.232,.019,fitted?.155:.145);
  hem.position.y=-.212;
  hood.position.z=fitted?-.151:-.139;
  zipRegular.visible=tracksuit&&!fitted;
  for(const mesh of pockets)mesh.visible=hoodie;
  pipingTop.visible=!hoodie;
  if(!hoodie)pipingTop.geometry=seams(fitted?'fittedTop':'torso',top.scale.z,basketball?'basketball':outfit);
  collar.visible=!hoodie;
  collar.scale.set(basketball?.143:.117,kit.team==='T1'&&tracksuit?.071:.037,basketball?.113:.096);
  hood.visible=hoodie;
  pocket.visible=hoodie;
  zipFitted.visible=tracksuit&&fitted;
  strings.forEach(string=>string.visible=hoodie);
  for(const {side,shoulder,forearm,cuff,wrist,sleeve} of arms) {
   shoulder.position.x=side*(fitted?.21:.228);
   shoulder.scale.set(1,1,1);
   sleeve.material=basketball?skin:sleeveFabric;
   forearm.material=outfit==='jersey'?skin:sleeveFabric;
   const sx=fitted?.85:1,sz=fitted?.88:1;
   sleeve.scale.x=sx;sleeve.scale.z=.94*sz;
   cuff.position.y=basketball?-.023:-.202;
   cuff.scale.set(.082*sx,basketball?.045:.036,.078*sz);
   cuff.rotation.z=basketball?side*.26:0;
   cuff.visible=outfit==='jersey'&&!basketball;
   wrist.visible=outfit!=='jersey';
   wrist.scale.set(.064*sx,.037,.062*sz);
   forearm.scale.x=sx;forearm.scale.z=.91*sz;
  }
  for(const {side,hip,thigh,calf} of legs) {
   hip.position.x=side*(fitted?.105:.115);
   // Scale meshes, never the bone chain used by the foot solver.
   hip.scale.x=fitted?.89:1;
   thigh.scale.z=calf.scale.z=fitted?.9:.96;
  }
 }
 function pose(action, strength, time, standing, gait) {
  const walk=action==='walk';
  const moving=gait?.weight||0;
  const weight=moving||(walk?strength:0);
  const phase=moving?gait.phase:time*10;
  const dance=action==='dance';
  const bounce=dance?(1+Math.sin(time*16))*.035*strength:0;
  const squat=bounce+(action==='throw'?.07*strength*(1-T.MathUtils.smoothstep(time,.12,.32)):0);
  legsPose(legs,body,phase,weight,standing,squat);
  const sway=.02*Math.cos(phase)*weight+(dance?.058*Math.sin(time*8)*strength:0);

  for(const arm of arms) {
   const {side,shoulder,elbow,palm,thumb}=arm;
   const spreadHand=(action==='high'&&side>0||action==='hug'||action==='clap')?strength:0;
   // Keep the idle rig light. Add articulated fingertips only on an open hand.
   if(spreadHand&&!arm.fingers){
    arm.fingers=pivot(elbow,0,-.249,.006);
    for(const [i,len] of [.065,.073,.069,.055].entries()){
     const joint=ellipsoid(arm.fingers,skin,side*(i-1.5)*.029,-len*.55,0,.016,len*.69,.017);
     joint.rotation.z=side*(i-1.5)*.13;
    }
   }
   if(arm.fingers){
    arm.fingers.visible=spreadHand>.01;
    arm.fingers.scale.y=Math.max(.01,spreadHand);
    arm.fingers.rotation.x=action==='clap'?.1:.22*(1-spreadHand);
    arm.fingers.rotation.y=action==='high'?side*.16*spreadHand:0;
    palm.scale.set(.059+.006*spreadHand,.076-.016*spreadHand,.05-.015*spreadHand);
    thumb.position.x=-side*(.039+.026*spreadHand);
    thumb.rotation.z=-side*.74*spreadHand;
   }
   let lift=0, spread=side*.13, bend=-.14;
   switch(action) {
    case 'walk': lift=-Math.sin(phase)*side*.47; break;
    case 'high': lift=side>0?-2.38:-.1;spread=side*.24;break;
    case 'hug': lift=-1.38;spread=side*.68;bend=-.7;break;
    case 'toast': lift=side>0?-1.2:-.08;bend=side>0?-1:-.1;break;
    case 'clap': lift=-.63; bend=-1.21;break;
    case 'nooo': lift=-1.44; spread=side*.49; bend=-1.83; break;
    case 'raise':
    case 'cheer':
    case 'flare': {
     const pump=.5+.5*Math.sin(time*11+side*.44);
     spread=side*(2.09+.4*pump);lift=-.22-.12*pump;bend=-.91+.68*pump;
     break;
    }
    case 'throw': {
     const release=T.MathUtils.smoothstep(time,.12,.29);
     const finish=1-T.MathUtils.smoothstep(time,.32,.83);
     lift=side>0?(-2.68+release*1.45)*finish:-.34*finish;
     spread=side*(.13+.52*finish);
     bend=side>0?-1.48*(1-release)-.16:-.28;
     break;
    }
    case 'dance': lift=-.58+side*Math.sin(time*10)*.7; spread=side*(.96+.5*Math.cos(time*10)); bend=-1.3; break;
    case 'carrot': lift=side>0?-1.13:-.28; spread=side>0?-.24:-.69; bend=side>0?-1.55:-.64; break;
    case 'gas': lift=side*Math.sin(time*19)*.74; spread=side*.29; bend=-1.05; break;
   }
   const armSwing=-Math.sin(phase)*side*.55*weight;
   const blend=walk||action==='stand'||action==='idle'?1:1-strength;
   const rest=side*(fitted?.2:.157);
   shoulder.rotation.set((walk?0:lift*strength)+armSwing*blend-.12*(1-standing)*blend,0,
    T.MathUtils.lerp(rest,spread,1-blend),'ZXY');
   elbow.rotation.set(-(.17+weight*(.56+.21*side*Math.sin(phase))+.46*(1-standing))*blend+bend*(1-blend),0,0);
   if(action==='clap'&&strength>0)clapPose(arm,time,strength);
   if(action==='high'&&side>0){
    const wave=Math.sin(time*11)*strength;
    elbow.rotation.z+=.32*wave;
    shoulder.rotation.y=.09*wave;
   }
   if(parent.visible&&body.visible)poseGesture(arm,action==='upset'?strength:0);
  }
  const throwing=action==='throw'?strength*(1-T.MathUtils.smoothstep(time,.45,.91)):0;
  const release=T.MathUtils.smoothstep(time,.12,.34);
  const cheering=action==='cheer'||action==='flare'||action==='raise';
  torso.rotation.y=.16*Math.sin(phase)*weight+(dance?.32*Math.sin(time*8+.4)*strength:0)
   +throwing*(.55-1.04*release);
  torso.rotation.z=(dance?.18*Math.sin(time*8)*strength:.045*Math.cos(phase)*weight)
   +(cheering?.06*Math.cos(time*5)*strength:0)-.1*throwing;
  torso.rotation.x=.145*weight+.21*Math.sin(standing*Math.PI)
   +(action==='gas'?.35:action==='clap'?.085:cheering?-.085:0)*strength+throwing*(.38*release-.12);
  _waOffset.set(0,-.215*torso.scale.y,0).applyQuaternion(torso.quaternion);
  torso.position.x=sway*.12-_waOffset.x;
  torso.position.y=(fitted?.249:.261)-.215*torso.scale.y-_waOffset.y;
  torso.position.z=-_waOffset.z;
}
 return {body,torso,top,dress,pose,arms,legs,shoe,rightHand:arms[1].elbow};
}
