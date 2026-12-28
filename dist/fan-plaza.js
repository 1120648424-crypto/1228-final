import {overheadNames} from './nameplates.js';
import {groundPoint,playBounds} from './throwables.mjs';
import {duoEffects} from './duo-effects.js';
import {freeThrows} from './throw-effects.js';
import {plazaPeers} from './plaza-peers.js';
import {plazaActions} from './plaza-actions.js';
import {interior} from './plaza-rooms.js';
import {buildOverview,overviewPicker} from './plaza-overview.js';
import * as T from './vendor/three.js';
import {supporter,setSupporterAction,advanceGait} from './supporter.js';
import {orangeCat} from './orange-cat.js';

export const locations=['球员通道','球迷酒吧','球迷商店','荣誉陈列室','VIP 包厢','街头篮球 2v2','足球场 3v3','电竞训练区','合影打卡区'];
const spots=[[-4,-3],[0,-3],[4,-3],[-4,0],[4,0],[-4,3],[0,3],[4,3],[0,0]];
export function plaza(host,near,enter,tryItem,interact,network){
 const scene=new T.Scene(),names=overheadNames(scene),cam=new T.OrthographicCamera(-6.5,6.5,5.1,-5.1,.1,60);
 const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
 renderer.setSize(936,734,false);
 const canvas=renderer.domElement;
 canvas.tabIndex=0;canvas.setAttribute('aria-label','广场地图，点击地面或方向键移动');
 host.append(canvas);
 scene.background=new T.Color(0x10192b);
 cam.position.set(0,16,11);cam.lookAt(0,0,0);cam.updateMatrixWorld();
 const light=new T.DirectionalLight(0xffecd2,2.1);
 light.position.set(-4,6,4);scene.add(light,new T.HemisphereLight(0xe2eeff,0xc0a8ca,2));
 const overview=new T.Group();scene.add(overview);
 const {signs,frame:selection}=buildOverview(overview,spots,locations);
 const pick=overviewPicker(signs,spots,cam);
 let nearest=-1;
 const player=supporter(0),cat=orangeCat();
 player.scale.setScalar(.88);player.position.set(-.42,.12,.5);
 cat.root.position.set(.85,.11,.18);
 scene.add(player,cat.root);
 const shadowMap=document.createElement('canvas');shadowMap.width=shadowMap.height=64;
 const ctx=shadowMap.getContext('2d'),shade=ctx.createRadialGradient(32,32,0,32,32,32);
 shade.addColorStop(0,'#04081699');shade.addColorStop(1,'#04081600');ctx.fillStyle=shade;ctx.fillRect(0,0,64,64);
 const shadow=new T.Mesh(new T.PlaneGeometry(1.25,.91),new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowMap),transparent:true,depthWrite:false}));
 shadow.rotation.x=-Math.PI/2;shadow.position.y=.065;player.add(shadow);
 const target=player.position.clone(),ray=new T.Raycaster(),floor=new T.Plane(new T.Vector3(0,1,0),0);
 const rooms=new Map(),insideCam=new T.PerspectiveCamera(43,936/734,.1,60);
 const keys=new Set();
 let frame,last=0,until=0,active=false,inside=null,arrival=-Infinity;
 const p=player.position;
 function start(){if(!frame&&active)frame=requestAnimationFrame(draw);}
 const actions=plazaActions(host,player,start,interact);
 const peers=plazaPeers(scene,host,start);
 let zone=-1,self,players=[],poses=new Map(),seq=0,sent='',nextSend=0,flush,busy=false;
 const model=id=>id===self?player:peers.model(id);
 function react(id,type){
  const m=model(id);
  if(!m)return;
  setSupporterAction(m,type);
  until=performance.now()+2200;start();
 }
 const duo=duoEffects(scene,model,react);
 function interactHere(kind,a,b){
  if(!model(a)||!model(b))return;
  duo.play(kind,a,b);
  start();
 }
 const throws=freeThrows(scene,canvas,()=>inside?insideCam:cam,
   ray=>peers.aimPoint(ray)||groundPoint(ray.ray,playBounds(null,zone)),start,react);
 function reconcile(){
  peers.sync(active?zone:null,players,poses);
 }
 async function publish(){
  clearTimeout(flush);
  if(!self||busy)return;
  const pose=actions.drinking()?'toast':actions.seated()?'sit':
   ['cheer','high','dance'].includes(player.userData.action)?player.userData.action:'stand';
  const round=v=>Math.round(v*100)/100;
  const state=active?{zone,x:round(p.x),y:round(p.y),z:round(p.z),yaw:round(player.rotation.y),pose}:{zone:null};
  const key=JSON.stringify(state);
  if(key===sent)return;
  const delay=nextSend-performance.now();
  if(delay>0){flush=setTimeout(publish,delay);return;}
  busy=true;nextSend=performance.now()+95;
  const id=self,code=await network.send({...state,seq:++seq});
  busy=false;
  if(code===204&&id===self)sent=key;
  else nextSend=performance.now()+750;
  if(self&&(active||sent))flush=setTimeout(publish,0);
 }
 function spawn(){
  const n=Math.max(0,players.findIndex(o=>o.id===self));
  if(!n)return;
  const x=[0,.92,-.92,1.84,-1.84][n%5],z=2.31-Math.floor(n/5)*.86;
  if(inside){
   if(inside.free(x,z))p.set(x,0,z);
  }else p.set(-.42+x,.12,1.43+Math.floor(n/5)*1.08);
  target.copy(p);
 }
 function change(index){
   network.cancel();zone=index??-1;throws.clear();duo.clear();
   document.getElementById('plazaTray').hidden=true;
   keys.clear();
   if(inside)inside.root.visible=false;
   overview.visible=index===null;
   if(index!==null&&!rooms.has(index)){
     const space=interior(index,locations[index]);
     rooms.set(index,space);scene.add(space.root);
   }
   inside=rooms.get(index);actions.reset(inside);
   host.dataset.place=inside?locations[index]:'球迷广场';
   canvas.setAttribute('aria-label',host.dataset.place+'，点地面或用 WASD 和方向键移动');
   if(inside){
     inside.root.visible=true;
     cat.root.visible=index===8;cat.root.position.set(.86,0,.05);
     p.set(0,0,2.31);
     arrival=matchMedia('(prefers-reduced-motion:reduce)').matches?-Infinity:performance.now();
   }else{
     cat.root.visible=true;cat.root.position.set(.85,.11,.18);
     p.set(-.42,.12,.5);shadow.position.y=.065;
   }
   player.rotation.y=0;target.copy(p);setSupporterAction(player,'stand');
   spawn();reconcile();
   start();
   if(active)canvas.focus({preventScroll:true});
 }
 const directions={arrowup:[0,-1],arrowdown:[0,1],arrowleft:[-1,0],arrowright:[1,0],w:[0,-1],s:[0,1],a:[-1,0],d:[1,0]};
 function draw(now){
   frame=0;if(!active)return;
   const dt=Math.max(0,Math.min(.05,(now-last)/1000));last=now;
   duo.restoreFacing();
   const oldX=p.x,oldZ=p.z;
   const scripted=actions.update(now,dt);
   if(scripted||actions.seated())target.copy(p);
   if(keys.size&&!scripted&&!actions.seated()){
     target.copy(p);
     for(const key of keys){const [x,z]=directions[key];target.x+=x;target.z+=z;}
   }
   const dist=p.distanceTo(target),speed=inside?3.75:6;
   let walking=false;
   if(dist>.001){
     const step=Math.min(1,dt*speed/dist),dx=(target.x-p.x)*step,dz=(target.z-p.z)*step;
     const free=(x,z)=>inside?inside.free(x,z):Math.abs(x)<=5.75&&z>=-4.15&&z<=4.77&&
       !spots.some(([a,b],i)=>i!==8&&Math.abs(x-a)<1.57&&Math.abs(z-b)<1.03)&&
       Math.hypot(x-.85,z-.18)>.52;
     if(dx&&free(p.x+dx,p.z)){p.x+=dx;walking=true;}
     if(dz&&free(p.x,p.z+dz)){p.z+=dz;walking=true;}
     if(walking){
       player.rotation.y=Math.atan2(dx,dz);

     }else target.copy(p);
   }
   const gait=advanceGait(player,actions.seated()?0:Math.hypot(p.x-oldX,p.z-oldZ),dt);
   if(!inside){
     let index=0,min=Infinity;
     for(const [i,[x,z]] of spots.entries()){
       const d=Math.hypot(p.x-x,p.z-z-.41);
       if(d<min){min=d;index=i;}
     }
     if(index!==nearest){
       nearest=index;
       near(index);
       selection.position.set(spots[index][0],0,spots[index][1]);
     }
   }else{
     const t=1-T.MathUtils.smoothstep(now-arrival,0,520);
     const zoom=T.MathUtils.smoothstep(p.y,0,.32);
     const side=inside===rooms.get(7)?-Math.sign(p.x)*2.4:0;
     insideCam.position.set(p.x*(.62+.38*zoom)+side*zoom,4.68+t-.9*zoom,7.39+p.z*.48+t*2-2.68*zoom);
     insideCam.lookAt(p.x*(.48+.52*zoom),.85+.13*zoom,p.z*(.54+.46*zoom)-.42*(1-zoom));
     host.dataset.position=p.x.toFixed(2)+','+p.z.toFixed(2);
     actions.refresh();
     shadow.position.y=(.035-p.y)/player.scale.x;
   }
   if(!actions.drinking())player.userData.animate(now,!actions.seated());
   cat.pose('cheer',Math.min(1,Math.max(0,1-(until-now)/2000)));
   const moving=peers.animate(now,dt);
   throws.animate(now);
   void publish();
   duo.animate(now);
   // A local nameplate would cover the central destination on small screens.
   for(const q of players)if(inside||q.id!==self)names.add(model(q.id),q.name,q.id===self);
   names.draw(inside?insideCam:cam,canvas.clientHeight||734);
   renderer.render(scene,inside?insideCam:cam);
   if(moving||duo.active()||throws.active()||scripted||gait.weight||actions.busy()||walking||keys.size||now<until||(inside&&now<arrival+520))start();
 }
 canvas.onpointerdown=e=>{
   canvas.focus({preventScroll:true});
   const r=canvas.getBoundingClientRect();
   ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},inside?insideCam:cam);
   const point=ray.ray.intersectPlane(floor,new T.Vector3());
   if(!point)return;
   keys.clear();target.copy(p);
   const person=peers.pick(ray);
   if(person){network.select(person,{x:e.clientX,y:e.clientY});return;}
   if(!inside&&ray.intersectObject(cat.root,true).length){interact('cat');return;}
   if(inside&&actions.hit(ray.ray))return;
   for(const {id,item} of inside?.displays||[]){
     const center=item.position.clone();center.y+=.21;
     if(ray.ray.distanceToPoint(center)<.45){tryItem(id);return;}
   }
   if(!inside){
     const i=pick((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
     if(i>=0){enter(i);return;}
   }
   if(inside){actions.ground(point);return;}
   target.set(point.x,p.y,point.z);start();
 };
 canvas.onkeydown=e=>{
   const key=e.key.toLowerCase();
   if(!e.repeat&&key==='e'&&(inside===rooms.get(5)||inside===rooms.get(6))&&inside){
     e.preventDefault();e.stopPropagation();interact('main');return;
   }
   if(!e.repeat&&actions.key(key)){e.preventDefault();e.stopPropagation();return;}
   if(!Object.hasOwn(directions,key))return;
   if(inside&&actions.move()){e.preventDefault();e.stopPropagation();return;}
   e.preventDefault();e.stopPropagation();
   if(!keys.has(key)){
     const [x,z]=directions[key];
     target.set(p.x+x*.34,p.y,p.z+z*.34);
     keys.add(key);start();
   }
 };
 canvas.onkeyup=e=>{
   if(keys.delete(e.key.toLowerCase())&&!keys.size&&target.distanceTo(p)>.35)target.copy(p);
 };
 canvas.onblur=()=>{if(keys.size)target.copy(p);keys.clear();};
 const studio=new T.PerspectiveCamera(33,936/734,.1,40);
 function portrait(x,y,z,focus){names.clear();studio.position.set(x,y,z);studio.lookAt(0,focus,0);renderer.render(scene,studio);}
 return {
   sync(id,roster,remote){
     if(self!==id){sent='';clearTimeout(flush);}
     self=id;players=roster;poses=remote;
     reconcile();
   },
   area:()=>active?{zone,throws,position:p,interact:interactHere}:null,
   visible(value){
     if(value===active)return;
     active=value;
     if(!active){network.cancel();throws.clear();duo.clear();void publish();}
     else if(!inside&&p.x===-.42&&p.z===.5)spawn();
     reconcile();
     if(active){
       player.userData.setAppearance(window.ARENA_APPEARANCE);
       if(actions.seated())player.userData.action='sit';
       start();
     }else{names.clear();keys.clear();target.copy(p);}
   },
   arrive:change,
   celebrate(action){setSupporterAction(player,action);until=performance.now()+2200;start();},
   preview(output,look,action){
     const saved=p.clone(),yaw=player.rotation.y;
     overview.visible=cat.root.visible=false;
     if(inside)inside.root.visible=false;
     player.userData.setAppearance(look);
     p.set(0,0,0);player.rotation.y=.28;
     setSupporterAction(player,action);player.userData.animate(performance.now()+680,true);
     portrait(0,1.09,action==='stand'?3.42:4.25,.86);
     output.getContext('2d').drawImage(canvas,0,0,output.width,output.height);
     player.userData.setAppearance(window.ARENA_APPEARANCE);
     setSupporterAction(player,actions.seated()?'sit':'stand');p.copy(saved);player.rotation.y=yaw;
     overview.visible=!inside;cat.root.visible=!inside||rooms.get(8)===inside;
     if(inside)inside.root.visible=true;
     start();
   },
   photo(){
     p.set(-.5,0,.2);target.copy(p);player.rotation.y=0;
     setSupporterAction(player,'cheer');player.userData.animate(performance.now()+700,true);
     cat.pose('high',.5);portrait(0,1.44,4.45,.89);
     const a=document.createElement('a');a.href=canvas.toDataURL();a.download='看台和阿橙.png';a.click();
     until=performance.now()+2200;start();
   }
 };
}
