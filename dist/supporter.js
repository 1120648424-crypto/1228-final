import {asset} from './blender-kit.js';
import characterKit from './blender/characters.mjs';
import {groundShadow,printSurface} from './avatar-kit.js';
import {travel} from './avatar-motion.mjs';
import {wearCharm} from './fan-charms.js';
import {catalog} from './fan-gear.mjs';
import * as T from './vendor/three.js';
import {skinTones, avatarOptions, gasCue, smokeCue, smokeDuration} from './avatar-options.mjs';
import {makeSmoking} from './avatar-smoking.js';
import {ellipsoid, fabric, makeBody, pivot} from './avatar-body.js';
import {makeHead} from './avatar-head.js';
import {makeMascots} from './avatar-mascots.js';
import {teamKit} from './team-kits.mjs';
import {fabricMap, kitBack, kitFront, paintFront} from './kit-art.js';
import {kitLogoFiles} from './kit-logo-files.mjs';

const clubs=['TYLOO','Vitality','NAVI','FaZe','G2','Spirit','Liquid','FURIA'];
const palette=['#d2383f','#f7ce25','#ead844','#e34e55','#ededec','#abb9c8','#294a75','#394351'];
const crests=new Map();
const fronts=new Map();
const crestFiles=new Map(Object.entries(kitLogoFiles));

// Keep the initials on the shirt until a packaged crest is ready. Match the
// original kit's transparent padding, white glow and 242 px printable area.
function crestCanvas(image){
 const w=image.naturalWidth,h=image.naturalHeight;
 if(!w||!h)return;
 const pad=document.createElement('canvas');
 pad.width=w;pad.height=h;
 const ctx=pad.getContext('2d');
 ctx.drawImage(image,0,0);
 const pixels=ctx.getImageData(0,0,w,h).data;
 let left=w,top=h,right=-1,bottom=-1;
 for(let y=0;y<h;y++){
  let x=0;
  const row=y*w*4+3;
  while(x<w&&pixels[row+x*4]<=55)x++;
  if(x===w)continue;
  left=Math.min(left,x);top=Math.min(top,y);bottom=y;
  x=w-1;
  while(pixels[row+x*4]<=55)x--;
  right=Math.max(right,x);
 }
 if(right<left)return;
 const width=right-left+1,height=bottom-top+1,scale=242/Math.max(width,height);
 pad.width=pad.height=256;
 ctx.shadowColor='white';ctx.shadowBlur=6;
 ctx.drawImage(image,left,top,width,height,(256-width*scale)/2,(256-height*scale)/2,width*scale,height*scale);
 return pad;
}

function loadCrest(team,texture){
 const file=crestFiles.get(team);
 if(!file||!/^[a-z0-9-]+\.png$/.test(file)||typeof Image!=='function'||typeof window==='undefined')return;
 const path='./assets/crests/'+file;
 const src=window.arenaFiles?.[path]||path;
 if(src!==path&&(typeof src!=='string'||!src.startsWith('data:image/png;base64,')))return;
 const image=new Image();
 image.decoding='async';
 image.onload=()=>{
  let canvas;
  try{canvas=crestCanvas(image);}catch{return;}
  if(!canvas)return;
  texture.image=canvas;
  texture.needsUpdate=true;
  const front=fronts.get(team);
  if(front){
   paintFront(front.image.getContext('2d'),teamKit(team),texture);
   front.needsUpdate=true;
  }
  texture.dispatchEvent({type:'loaded'});
  window.dispatchEvent(new Event('supporter-art-ready'));
 };
 image.src=src;
}

function crest(team){
 if(crests.has(team))return crests.get(team);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
 const ctx=canvas.getContext('2d');ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='900 145px system-ui';
 const letters=team==='自由配色'?'07':team.length>6?team.split(' ').map(n=>n[0]).join('').slice(0,4):team;
 let hash=0;for(const ch of team)hash=(hash*31+ch.charCodeAt(0))>>>0;const shield=['#e34b4b','#2685c8','#e5ad38','#6e5ac7','#2fa876'][hash%5];
 ctx.beginPath();ctx.moveTo(35,28);ctx.lineTo(221,28);ctx.lineTo(206,176);ctx.quadraticCurveTo(128,235,50,176);ctx.closePath();ctx.fillStyle=shield;ctx.fill();ctx.lineWidth=12;ctx.strokeStyle='#171a22';ctx.stroke();ctx.lineWidth=5;ctx.strokeStyle='#ffffffaa';ctx.stroke();ctx.fillStyle='white';ctx.fillText(letters,128,128,190);
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;crests.set(team,texture);
 loadCrest(team,texture);
 return texture;
}

export function setSupporterAction(person,action,onExhale){
 const now=performance.now();
 if(action==='smoke'&&person.userData.action==='smoke'&&now<person.userData.until){
  return person.userData.until-now;
 }
  person.userData.capturePose?.(now);
 const duration=action==='smoke'?smokeDuration:action==='sit'||action==='stand'?2400:2200;
 Object.assign(person.userData,{action,actionStart:now,until:now+duration,onExhale});
 return duration;
}

// Integrate travelled distance, not packet count. Hands stay free for reactions.
export function advanceGait(model,distance,dt){
 const gait=model.userData.gait??={phase:0,weight:0,rise:0};
 return travel(gait,distance,dt);
}

export function supporter(index){
 const group=new T.Group(), club=clubs[index%clubs.length];
 const defaultColor=palette[index%palette.length];
 const shadow=groundShadow(group);
 const skin=fabric('#e2ad89');
 const body=makeBody(group,skin);
 Object.defineProperty(group.userData,'sportRig',{value:{arms:body.arms,legs:body.legs,torso:body.torso},enumerable:false,writable:false,configurable:false});
 let blend;
 group.userData.capturePose=function(now){
  const ud=group.userData;
  if(ud.action&&ud.action!=='idle'&&now<ud.until){
   blend={time:now,standing:ud.standing??0,arms:body.arms.map(a=>({sq:a.shoulder.quaternion.clone(),eq:a.elbow.quaternion.clone()}))};
  }else{blend=null;}
 };
 const charm=wearCharm();
 const face=makeHead(body.torso,skin);
 const scarfMat=fabric('#52d8cb'),scarf=new T.Group();body.torso.add(scarf);
 ellipsoid(scarf,scarfMat,0,.19,.024,.225,.069,.196);
 ellipsoid(scarf,scarfMat,.142,.023,.153,.058,.186,.039);
 const mascots=makeMascots(group,body);
 const humanAnchors={shoulder:body.arms[1].shoulder,hand:body.rightHand,grip:-.233,handSkin:skin,mouth:face.mouthOrigin};
 let props,smoking;
 const decal=()=>new T.MeshStandardMaterial({roughness:.86,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
 const crestMaterial=decal(),backMaterial=decal();
 const crestMesh=new T.Mesh(printSurface(body.top,false,false),crestMaterial);
 body.torso.add(crestMesh);
 const backMesh=new T.Mesh(printSurface(body.top,true,false),backMaterial);
 backMesh.rotation.y=Math.PI;
 body.torso.add(backMesh);

 let printKey, currentTeam, fabricKey, texture, privateTexture,customFront;
 function clearCustomFront(){
  if(!customFront)return;
  customFront.logo.removeEventListener('loaded',customFront.repaint);
  customFront.map.dispose();
  customFront=null;
 }
 crestMaterial.addEventListener('dispose',clearCustomFront);
 // Per-viewer prints and custom fabrics are not in the shared kit cache.
 backMaterial.addEventListener('dispose',()=>{
  backMaterial.map?.dispose();backMaterial.map=null;
  privateTexture?.dispose();privateTexture=null;
 });
 function setAppearance(value) {
  const data={...value,...avatarOptions(value)};
  body.body.visible=!mascots.select(data.style);
  charm(data.charm,mascots.head()||face.head,mascots.head() ? .44 : data.style!=='fan' ? .32 : data.hat==='none' ? .25 : .29);
  if(!body.body.visible)return;
  const kit=teamKit(data.team||club);
  const color=/^#[0-9a-f]{6}$/i.test(data.jerseyColor)?data.jerseyColor:kit.color||defaultColor;
  const animal=data.style&&data.style!=='fan';
  const female=!animal&&data.gender==='female';
  const outfit=kit.team==='T1'&&data.outfit==='jersey'?'warmup':data.outfit;
  const nextFabric=kit.team+'|'+color;
  if(fabricKey!==nextFabric){
   privateTexture?.dispose();
   texture=fabricMap(kit,color);
   privateTexture=color===kit.color?null:texture;
   fabricKey=nextFabric;
  }
  body.dress(outfit,color,animal?1.08:1,female,kit,texture);
  scarf.visible=!!data.scarf;scarfMat.color.set(catalog.get(data.scarf)?.color||'#52d8cb');
  body.shoe.color.set(catalog.get(data.shoes)?.color||'#222d46');
  crestMesh.geometry=printSurface(body.top,false,outfit!=='jersey');
  backMesh.geometry=printSurface(body.top,true,false);
  face.style({...data,jerseyColor:color},skinTones[data.tone]||skinTones.peach);
  const name=String(data.backName??'').trim().slice(0,8);
  const number=kit.sport==='basketball'?data.kitNumber:'';
  const frontKey=kit.team+'|'+(number||'');
  if(currentTeam!==frontKey){
   currentTeam=frontKey;
   clearCustomFront();
   const logo=crest(kit.team);
   if(number){
    const custom={...kit,number},map=kitFront(custom,logo);
    const repaint=()=>{
     paintFront(map.image.getContext('2d'),custom,logo);
     map.needsUpdate=true;
    };
    logo.addEventListener('loaded',repaint);
    customFront={logo,map,repaint};
    crestMaterial.map=map;
   }else{
    if(!fronts.has(kit.team))fronts.set(kit.team,kitFront(kit,logo));
    crestMaterial.map=fronts.get(kit.team);
   }
   crestMaterial.needsUpdate=true;
  }
  const nextPrint=kit.team+'|'+name+'|'+(data.kitNumber||'');
  if(printKey!==nextPrint) {
   printKey=nextPrint;
   backMaterial.map?.dispose();
   backMaterial.map=kitBack(kit,name,data.kitNumber);
   backMaterial.needsUpdate=true;
   backMesh.visible=Boolean(name||data.kitNumber)||kit.sport!=='esports';
  }
 }
 function animate(now, preview=false) {
  const remaining=((group.userData.until??0)-now)/1000;
  if(remaining<=0&&!['sit','stand','idle'].includes(group.userData.action)){
   group.userData.action='idle';
   group.userData.onExhale=undefined;
  }
  const action=group.userData.action??'idle';
  const elapsed=Math.max(0,(now-(group.userData.actionStart??now))/1000);
  const edge=T.MathUtils.smoothstep(elapsed,0,.22);
  const strength=edge*T.MathUtils.smoothstep(remaining,0,.27);
  const standing=['stand','walk','clap','raise','cheer','flare'].includes(action);
  let stand=standing?strength:0;
  if(action==='stand')stand=edge;
  if(action==='sit')stand=1-edge;
  const p=blend?T.MathUtils.smoothstep(now-blend.time,0,220):1;
  if(p>=1)blend=null;
  if(blend)stand=T.MathUtils.lerp(blend.standing,stand,p);
  if(group.userData.onFloor || (preview&&action!=='sit'))stand=1;
  group.userData.standing=stand;
  body.pose(action,strength,elapsed,stand,group.userData.gait);
  if(blend)for(let i=0;i<body.arms.length;i++){body.arms[i].shoulder.quaternion.slerp(blend.arms[i].sq,1-p);body.arms[i].elbow.quaternion.slerp(blend.arms[i].eq,1-p);}
  mascots.pose(action,strength,elapsed,stand,group.userData.gait);
  shadow.visible=stand>.98;
  const gait=group.userData.gait;
  const motion=gait?.weight||0,phase=gait?.phase||0;
  const effort=action==='cheer'||action==='raise'||action==='flare';
  const nod=action==='clap'?.055*Math.cos(elapsed*15):action==='nooo'?.24:effort?-.16:0;
  face.head.rotation.x=nod*strength-.48*body.torso.rotation.x+.026*motion*Math.cos(phase*2);
  face.head.rotation.y=-.64*body.torso.rotation.y+(action==='dance'?Math.sin(elapsed*7)*.27*strength:0);
  face.head.rotation.z=-.52*body.torso.rotation.z;
  if(body.body.visible)face.express(action,strength,elapsed);
  const anchors=mascots.anchors()??humanAnchors;
  if(action==='smoke'&&!smoking)smoking=makeSmoking(group);
  smoking?.(action,elapsed,anchors);
  if(action==='smoke'&&elapsed>=smokeCue&&group.userData.onExhale){
   const onExhale=group.userData.onExhale;
   group.userData.onExhale=undefined;
   if(elapsed<smokeCue+.3)onExhale();
  }
  if(preview||props||action==='gas'){
   if(!props)props=makePreviewProps(group);
   props(action,strength,elapsed,anchors);
  }
 }
 // A shared two-bone arm solve for handheld props and nearby partners.
 function reach(target,blend) {
  const {shoulder,hand,grip}=mascots.anchors()??humanAnchors;
  const upper=shoulder.quaternion.clone(),lowerPose=hand.quaternion.clone();
  const axis=shoulder.parent.worldToLocal(target.clone()).sub(shoulder.position);
  const a=hand.position.length(),b=Math.abs(grip);
  const length=T.MathUtils.clamp(axis.length(),Math.abs(a-b)+.001,a+b-.001);
  axis.normalize();
  const pole=new T.Vector3(.83,-1,.15);
  pole.addScaledVector(axis,-pole.dot(axis)).normalize();
  const along=(length*length+a*a-b*b)/(2*length);
  const bend=axis.clone().multiplyScalar(along).addScaledVector(pole,Math.sqrt(Math.max(0,a*a-along*along)));
  const down=new T.Vector3(0,-1,0);
  shoulder.quaternion.setFromUnitVectors(down,bend.clone().normalize());
  const lower=axis.multiplyScalar(length).sub(bend).applyQuaternion(shoulder.quaternion.clone().invert()).divide(shoulder.scale);
  hand.quaternion.setFromUnitVectors(down,lower.normalize());
  if(blend<1){
   shoulder.quaternion.slerp(upper,1-blend);
   hand.quaternion.slerp(lowerPose,1-blend);
  }
 }
 group.userData.reach=reach;
 // In avatar coordinates so a mascot and a human can share a mug and sip pose.
 group.userData.holdDrink=(cup,lift,contact,clink=0)=>{
  const {mouth}=mascots.anchors()??humanAnchors;
  const lip=group.worldToLocal(mouth.getWorldPosition(new T.Vector3()));
  const tilt=-.93*lift;
  const base=lip.clone().add(new T.Vector3(0,-.26,.096).applyAxisAngle(new T.Vector3(1,0,0),tilt));
  base.lerp(new T.Vector3(.27,.69,.42),1-lift);
  if(clink)base.lerp(group.worldToLocal(contact.clone()),clink);
  const palm=base.clone().add(new T.Vector3(.11,.14,0).applyAxisAngle(new T.Vector3(1,0,0),tilt));
  reach(group.localToWorld(palm),1);
  cup.position.copy(group.localToWorld(base));
  cup.rotation.set(tilt,group.rotation.y,0,'YXZ');
  cup.scale.setScalar(group.scale.x);
 };
 group.userData.headPoint=out=>(mascots.head()||face.head).getWorldPosition(out);
 group.userData.handPoint=out=>{
  const {hand,grip}=mascots.anchors()??humanAnchors;
  return hand.localToWorld(out.set(0,grip,0));
 };
 group.userData.setAppearance=setAppearance;
 group.userData.fightPose=(extension,heavy,slip,hit,wind)=>{
  body.pose('stand',1,0,1);
  const hand=heavy?1:-1;
  body.torso.rotation.y=hand*(extension*.56-wind*.48);
  body.torso.rotation.x=.12+extension*.21+slip*.48-hit*.41;
  body.torso.rotation.z=slip*.48+wind*.14;
  for(const {side,shoulder,elbow} of body.arms){
   const reach=side===hand?extension:0;
   shoulder.rotation.set(-.66-reach*1.06+(side===hand?wind*.43:0),0,side*.14,'ZXY');
   elbow.rotation.x=-1.94+reach*1.82;
  }
  for(const {side,hip,knee} of body.legs){
   hip.rotation.x=side*.3-.17-slip*.28;
   knee.rotation.x=.26+slip*.38;
  }
 };
 group.userData.animate=animate;
 setAppearance();
 return group;
}

function makePreviewProps(model){
 const orange=fabric('#fa7026'), green=fabric('#55a630');
 const carrot=pivot(model,0,-.229,.063);
 carrot.rotation.x=Math.PI/2;
 const root=ellipsoid(carrot,orange,0,0,0,1,1,1,new T.ConeGeometry(.048,.22,20));
 root.rotation.z=Math.PI;
 for(const slant of [-.45,0,.45]){
  ellipsoid(carrot,green,0,.13,0,.017,.053,.018).rotation.z=slant;
 }
 const defaultSmokeOrigin=new T.Vector3(0,.67,-.16);
 const cloud=pivot(model,0,0,0);
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=64;
 const ctx=canvas.getContext('2d');
 const gradient=ctx.createRadialGradient(27,26,3,32,32,31);
 gradient.addColorStop(0,'rgba(255,246,154,1)');
 gradient.addColorStop(.45,'rgba(255,210,53,.94)');
 gradient.addColorStop(.75,'rgba(244,167,29,.5)');
 gradient.addColorStop(1,'rgba(244,167,29,0)');
 ctx.fillStyle=gradient;
 ctx.fillRect(0,0,64,64);
 const map=new T.CanvasTexture(canvas);
 map.colorSpace=T.SRGBColorSpace;
 const puffs=Array.from({length:7},(_,index)=>{
  const puff=new T.Sprite(new T.SpriteMaterial({map,transparent:true,depthWrite:false}));
  puff.material.rotation=index*.77;
  cloud.add(puff);
  return puff;
 });
 return (action,strength,time,{hand,grip,smokeOrigin=defaultSmokeOrigin})=>{
  if(carrot.parent!==hand)hand.add(carrot);
  carrot.visible=action==='carrot'&&strength>.01;
  carrot.position.y=grip;
  carrot.scale.setScalar(1-.27*Math.min(1,time/1.75));
  cloud.visible=action==='gas';
  cloud.position.copy(smokeOrigin);
  if(cloud.visible) for(const [index,puff] of puffs.entries()){
   const age=time-gasCue-index*.045;
   const life=.93+index*.035;
   puff.visible=age>0&&age<life;
   if(!puff.visible)continue;
   const spread=age/life;
   const drift=Math.sin(index*2.4);
   puff.position.set(drift*spread*.24,spread*(.21+drift*.13),-spread*(.41+index*.037));
   puff.scale.setScalar(.13+spread*.33+index*.007);
   puff.material.opacity=Math.min(1,age*18)*(1-spread)**1.35;
  }
 };
}

export function initJerseyPreview(element){
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
 const canvas=renderer.domElement;
 canvas.setAttribute('aria-label','3D 角色预览。按方向键旋转，Home 回正。');
  canvas.tabIndex=0; canvas.style.touchAction='none';
 element.prepend(canvas);

 const scene=new T.Scene(), model=supporter(35);
 const camera=new T.OrthographicCamera(-1,1,1,-1,.1,20);
 const platform=asset(characterKit,'displayTurntable');
 scene.add(model,platform,new T.HemisphereLight(0xfff6f0,0x99a9d2,1.83));
 for(const [color,intensity,position] of [[0xffefde,1.94,[-3,4,4]],[0x9bd6ff,3.1,[2,2.7,-4]],[0xffb779,.48,[4,.7,3]]]){
  const light=new T.DirectionalLight(color,intensity);
  light.position.set(...position);
  scene.add(light);
 }
 let equippedCharm=false;
 let angle=-.22, elevation=.13, faceView=false, pointer, frame=0, width=0, height=0, actionUntil=0, pendingAppearance;
 function draw(now=performance.now()){
  const w=element.clientWidth,h=element.clientHeight;
  if(!w||!h)return;
  if(pendingAppearance){equippedCharm=!!pendingAppearance.charm;model.userData.setAppearance(pendingAppearance);pendingAppearance=null;}
  if(w!==width||h!==height){
   renderer.setSize(w,h,false);
   width=w;
   height=h;
  }
  const action=model.userData.action;
  const smoking=action==='smoke';
  const sign=action==='upset';
  const active=action&&action!=='idle';
  const closeup=faceView&&!active;
  const center=sign?1.15:closeup?1.40:smoking?1.02:equippedCharm?.99:.86;
  const baseHeight=sign?1.22:closeup?.67:equippedCharm?2.25:active?2.12:1.96;
  const minWidth=closeup?.65:smoking||sign?1.1:active?1.86:1.10;
  const viewHeight=Math.max(baseHeight,minWidth*h/w);
  camera.position.set(0,center+elevation*4,4);
  camera.lookAt(0,center,0);
  camera.top=viewHeight/2;
  camera.bottom=-camera.top;
  camera.right=camera.top*w/h;
  camera.left=-camera.right;
  camera.updateProjectionMatrix();
  model.rotation.y=sign?0:action==='gas'?-.95:smoking?-.86:angle;
  model.userData.animate(now,true);
  renderer.render(scene,camera);
 }
 function redraw(){
  if(frame)return;
  frame=requestAnimationFrame(now=>{
   frame=0;
   const hidden=document.hidden||!element.clientWidth||!element.clientHeight;
   if(actionUntil&&(hidden||now>=actionUntil)){
    model.userData.action='idle';
    model.userData.onExhale=undefined;
    actionUntil=0;
   }
   if(hidden)return;
   draw(now);
   if(now<actionUntil)redraw();
  });
 }
 canvas.onpointerdown=e=>{
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY};
  canvas.setPointerCapture(e.pointerId);
 };
 canvas.onpointermove=e=>{
  if(pointer?.id!==e.pointerId)return;
  angle+=(e.clientX-pointer.x)*.012;
  elevation=T.MathUtils.clamp(elevation+(e.clientY-pointer.y)*.004,-.24,.52);
  pointer.x=e.clientX;
  pointer.y=e.clientY;
  redraw();
 };
 canvas.onlostpointercapture=()=>{pointer=null;};
 canvas.onkeydown=e=>{
  if(e.key==='Home'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){
   e.preventDefault();e.stopPropagation();resetView();return;
  }
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
  e.preventDefault();
  e.stopPropagation();
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')angle+=e.key==='ArrowLeft'?-.22:.22;
  else elevation=T.MathUtils.clamp(elevation+(e.key==='ArrowUp'?.09:-.09),-.24,.52);
  redraw();
 };
 new ResizeObserver(redraw).observe(element);
 window.addEventListener('supporter-art-ready',redraw);
function resetView(){angle=0;elevation=faceView?0:.13;if(pointer){if(canvas.hasPointerCapture&&canvas.hasPointerCapture(pointer.id)){canvas.releasePointerCapture(pointer.id);}pointer=null;}redraw();}
 draw();
 return {
  setAppearance(data){pendingAppearance={...data};redraw();},
  view(closeup){faceView=closeup;angle=closeup?0:-.22;elevation=closeup?0:.13;redraw();},
  turn(){angle+=Math.PI;redraw();},
  play(action,onExhale){
   setSupporterAction(model,action,onExhale);
   actionUntil=model.userData.until+(action==='smoke'?0:120);
   redraw();

  },
  resetView
 };
}
