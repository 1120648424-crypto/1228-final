import {matchClock} from './match-clock.mjs'
import {hoop,basketballPath} from './basketball.mjs';
import {basketRim} from './venue-theme-decor.js';
import {ballDuration,sports,keeperX,combatants} from './minigame-rules.mjs';
import {animateCage,cageRig,placeCageCamera} from './cage-fighter.js';
import * as T from './vendor/three.js';
import {supporter} from './supporter.js';
import {bindMatchKit} from './court-skin.js';
import {roomForCapacity,courtCenter} from './venue-layout.mjs';
import {batchStaticMeshes} from './render-batching.js';
import {keeper,matchBall,octagon,practiceBackdrop,practiceCourt,practiceShadow} from './character-arena.js';

function label(){const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;const texture=new T.CanvasTexture(canvas);const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,depthTest:false,depthWrite:false,toneMapped:false}));sprite.scale.set(1.35,.34,1);return {sprite,canvas,texture,key:''};}
export function createVenueGames(world){
 const cache=new Map();let active,theme,game,selfId,receivedAt=0,until=0,input;
 const marker=document.getElementById('shotTarget');
 const aimSpot=document.getElementById('aimSpot');
 // The avatar owns shared kit materials, geometry and skinned mascot rigs.
 // Retain at most one bare model per corner, never a past player's nameplate.
 const corners=new Map();
 function releaseFighter(actor){
  const {model,tag,burst}=actor;
  actor.skin?.userData.restore();
  model.removeFromParent();
  model.userData.setAppearance({});
  tag.sprite.removeFromParent();
  tag.texture.dispose();
  tag.sprite.material.dispose();
  if(burst){burst.removeFromParent();burst.material.dispose();}
 }
 function setVenue(nextTheme,capacity){
  if(active){
   for(const actor of active.fighters.values())releaseFighter(actor);
   active.fighters.clear();
  }
  theme=nextTheme;game=null;input=null;until=0;
  for(const group of cache.values())group.root.visible=false;
  const key=theme+':'+capacity;
  if(!cache.has(key)){
   const room=roomForCapacity(capacity),root=new T.Group();
   const z=courtCenter(room);
   root.position.z=z;world.add(root);
   const group={root,z,fighters:new Map()};
   // The court and hoop share the same local frame. Even a rotated
   // basket has lines centred on the rim, while world-space physics stays put.
   const backdrop=new T.Group();root.add(backdrop);
   const center=theme==='basketball'?basketRim(room):new T.Vector3(0,0,theme==='football'?room.screenZ:z);
   backdrop.position.set(center.x,0,center.z-z);
   if(theme==='basketball')backdrop.rotation.y=hoop.yaw;
   practiceBackdrop(backdrop,theme);
   if(theme==='esports'){
    octagon(root);
   }else{
    const soccer=theme==='football';
    practiceCourt(backdrop,room,soccer);
    const target=soccer?new T.Vector3(0,.38,room.screenZ+.41):basketRim(room);
    const direction=soccer?new T.Vector3(0,0,1):new T.Vector3(Math.sin(hoop.yaw),0,Math.cos(hoop.yaw));
    const start=target.clone().addScaledVector(direction,soccer?3.25:hoop.launch);
    start.y=soccer?.25:hoop.ball+hoop.seam+.014;
    const camera=target.clone().addScaledVector(direction,soccer?6.65:8.1);
    camera.y=soccer?1.8:1.38;
    const lookAt=target.clone();
    lookAt.y=soccer?.16:.32;
    group.view={camera,lookAt};
    // Ball coordinates are local to the court. Camera coordinates are world space.
    target.z-=z;start.z-=z;
    const ball=matchBall(root,soccer);
    ball.userData.gameDynamic=true;
    ball.position.copy(start);
    if(soccer){
     Object.assign(group,keeper(root));
     group.goalie.traverse(o=>o.userData.gameDynamic=true);
    }
    const shadow=practiceShadow(root,.76,.76);
    group.play={path:{},ball,shadow,start,target,direction,side:new T.Vector3(direction.z,0,-direction.x),end:target.clone(),
     radius:soccer?.24:hoop.ball};
   }
   batchStaticMeshes(root,object=>!object.userData.gameDynamic);
   cache.set(key,group);
  }
  active=cache.get(key);active.root.visible=true;
  if(active.play)active.play.ball.position.copy(active.play.start);
 }
 function sync(state,roster,id){
  if(!active)return;
  game=state;selfId=id;receivedAt=matchClock.now();
  const moving=state?.fighters.length||Object.values(state?.balls||{}).some(shot=>state.serverTime-shot.at<ballDuration);
  until=moving?receivedAt+3100:0;
  const rosterFighters=state?combatants(state):[];
  const ids=new Set(rosterFighters.map(f=>f.id));
  for(const [id,actor] of active.fighters){if(!ids.has(id)){releaseFighter(actor);active.fighters.delete(id);}}
  for(const fighter of rosterFighters){
   let actor=active.fighters.get(fighter.id);
   const member=roster.find(p=>p.id===fighter.id);
   if(!actor){
    const model=corners.get(fighter.slot)??supporter(fighter.slot);
    corners.set(fighter.slot,model);
    active.root.add(model);
    const tag=label();
    active.root.add(tag.sprite);
    actor={model,tag};
    active.fighters.set(fighter.id,actor);
   }
   const kit=member?.appearance||{jersey:fighter.id===selfId?'#fc7936':'#2375d9'};
   const appearance=JSON.stringify(kit);
   if(actor.appearance!==appearance){
    actor.appearance=appearance;
    actor.skin?.userData.restore();
    actor.model.userData.setAppearance({...kit,jerseyColor:kit.jerseyColor??kit.jersey});
    actor.rig=cageRig(actor.model,fighter.slot);
    actor.skin=actor.rig.mascot?null:bindMatchKit(actor.model,false,true);
   }
   const text=(fighter.id===selfId?'self':'peer')+fighter.name+' '+fighter.hp+' HP · '+fighter.score+' KO';
   if(actor.tag.key!==text){
    actor.tag.key=text;
    const ctx=actor.tag.canvas.getContext('2d');
    ctx.clearRect(0,0,256,64);
    ctx.fillStyle='#09121df2';ctx.beginPath();ctx.roundRect(0,0,256,64,10);ctx.fill();
    ctx.fillStyle=['#ff615a','#21cfb1','#569dff','#ffb739'][fighter.slot];
    ctx.beginPath();ctx.arc(20,23,8,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=fighter.id===selfId?'#85ffe2':'#f6f9fc';ctx.font='bold 32px sans-serif';ctx.textAlign='left';
    ctx.fillText(fighter.name,36,36,208);

    ctx.fillStyle='#334354';ctx.fillRect(12,44,232,9);
    ctx.fillStyle=fighter.hp>30?'#67d5a1':'#ff7777';ctx.fillRect(12,44,232*fighter.hp/100,9);
    actor.tag.texture.colorSpace=T.SRGBColorSpace;
    actor.tag.texture.needsUpdate=true;
   }
  }
 }
 function animate(now,dt,camera){
  if(!active||!game)return;
  const time=game.serverTime+(matchClock.now(now)-receivedAt);
  if(!active.play){
   if(camera)placeCageCamera(camera,game,selfId,time,dt,active.z,active.fighters.size)
   animateCage(game,time,active.fighters,!!input&&active.fighters.has(selfId),camera,input?.target)
   return
  }
  const {ball,start,target,end,side,direction,shadow}=active.play;
  const shot=game.balls[theme],sport=sports[theme];
  const elapsed=shot?time-shot.at:Infinity;
  const soccer=theme==='football',inFlight=elapsed>=0&&elapsed<ballDuration;
  if(soccer){
   const goalie=active.goalie;
   const dive=inFlight?Math.sin(Math.PI*T.MathUtils.clamp((elapsed-160)/1040,0,1)):0;
   const dx=shot?shot.aim*.0165-shot.keeper:0;
   const saved=shot?.result==='saved';
   // Follow the ball even on an unsuccessful dive. A well-placed penalty
   // stays out of reach and a save meets the glove at the keeper's depth.
   const reach=saved?dx*.65:Math.sign(dx)*T.MathUtils.clamp((Math.abs(dx)-.76)*.55,0,.58);
   const blend=inFlight?T.MathUtils.clamp((elapsed-1200)/700,0,1):1;
   // Idle stands render only on demand. Don't jump the keeper when a chat or a camera move redraws the scene.
   const home=input?keeperX(time):0;
   const stop=inFlight?T.MathUtils.clamp(shot.keeper+reach*dive,-1.61,1.61):home;
   goalie.position.set(T.MathUtils.lerp(stop,home,blend),.12*dive,target.z+.67);
   goalie.rotation.z=-Math.sign(dx)*dive*.5;
   const reachSide=Math.sign(dx)||1;
   active.arms.forEach((arm,i)=>{
    const side=i?1:-1;
    const lift=dive*(side===reachSide?.7:-.42);
    arm.rotation.z=side*(lift+.09+.10*Math.min(1,Math.abs(dx))*dive);
    arm.rotation.y=-side*.16*dive;
   });
   active.shade.position.set(goalie.position.x,.01,goalie.position.z+.04);
   active.shade.material.opacity=.81-.45*dive;
  }
  if(!inFlight){
   ball.position.copy(start);
   if(!soccer&&input)ball.position.y+=input.power*.0105;
  }else if(!soccer){
   const path=basketballPath(active.play.path,shot,elapsed,sport.flight,ballDuration);
   ball.position.copy(target).addScaledVector(direction,path.forward).addScaledVector(side,path.side);
   ball.position.y=path.y;
  }else{
   end.copy(target);
   end.x=shot.aim*.0165;
   if(shot.result==='late'){end.y=1.33;end.z+=.58;end.x+=Math.sign(shot.aim)*.55;}
   if(['early','left','right'].includes(shot.result))end.addScaledVector(direction,1.22);
   if(shot.result==='saved')end.z+=1.04;
   if(elapsed<sport.flight){
    const p=elapsed/sport.flight;
    ball.position.lerpVectors(start,end,p);
    ball.position.y+=4*p*(1-p)*.26*(.65+shot.power/200);
   }else{
    const p=(elapsed-sport.flight)/(ballDuration-sport.flight);
    const fall=Math.min(1,p/.24);
    ball.position.lerpVectors(end,start,p);
    ball.position.y=start.y+(end.y-start.y)*(1-fall*fall)+Math.abs(Math.sin(p*Math.PI*2))*(1-p)*.22;
   }
  }
  if(inFlight){ball.rotation.x=elapsed*.009;ball.rotation.z=elapsed*.003;}
  shadow.position.set(ball.position.x,.022,ball.position.z);
  shadow.material.opacity=.84/(1+ball.position.y*.8);
  shadow.scale.setScalar(.85+ball.position.y*.14);
 }
 const projected=new T.Vector3();
 let aimScale=0;
 function positionButton(button,camera,height){
  const play=active?.play;
  marker.hidden=aimSpot.hidden=!input||!play||input.busy;
  if(!aimSpot.hidden){
   const football=theme==='football',target=input.target||0;
   // In crosswind the sight shows where the ball will land after drift.
   const project=(node,offset)=>{
    projected.copy(play.target).addScaledVector(play.side,offset);
    projected.z+=active.z;
    projected.project(camera);
    node.style.left=(projected.x+1)*50+'%';
    node.style.top=(1-projected.y)*50+'%';
   };
   project(marker,football?target*.0165:0);
   const center=projected.x;
   const step=football?.0165:.012;
   const offset=input.aim-target;
   project(aimSpot,(football?input.aim:offset)*step);
   // Project one horizontal unit at hoop/goal depth. Use the same mapping for
   // taps and the tolerance circle even when the camera FOV changes on mobile.
   if(Math.abs(offset)>.001)aimScale=(projected.x-center)/offset;
   else{
    projected.copy(play.target).addScaledVector(play.side,step);
    projected.z+=active.z;projected.project(camera);
    aimScale=projected.x;
   }
   const radius=Math.max(9,Math.min(70,Math.abs(aimScale)*height*camera.aspect*(input.tolerance||20)/2));
   marker.style.width=marker.style.height=radius*2+'px';
  }
  button.hidden=!play||!game;
  if(button.hidden)return;
  // The basketball lifts during a two-tap shot. Keep the initial tap and
  // the moving ball inside one stationary target for the release.
  const tapping=theme==='basketball'&&input?.tapping;
  button.toggleAttribute('data-tap-range',!!tapping);
  if(tapping){
   projected.copy(play.start);
   projected.z+=active.z;
  }else play.ball.getWorldPosition(projected);
  projected.applyMatrix4(camera.matrixWorldInverse);
  const distance=-projected.z;
  projected.applyMatrix4(camera.projectionMatrix);
  button.hidden=distance<=0||Math.abs(projected.x)>1||Math.abs(projected.y)>1||projected.z>1;
  if(button.hidden)return;
  const size=Math.min(128,Math.max(36,play.radius*camera.projectionMatrix.elements[5]*height/distance+6));
  const x=(projected.x+1)*50,base=(1-projected.y)*.5;
  let rise=0;
  if(tapping){
   projected.copy(play.start);projected.z+=active.z;projected.y+=1.05;
   projected.project(camera);
   rise=base-(1-projected.y)*.5;
  }
  button.style.width=size+'px';
  button.style.height=(size+rise*height)+'px';
  button.style.left=x+'%';
  button.style.top=(base-rise/2)*100+'%';
  button.setAttribute('aria-label',theme==='football'?'点击足球射门':'点击篮球投篮');
 }
 return {aimAt(x){
  if(!input||Math.abs(aimScale)<.00001)return null;
  return x/aimScale+(theme==='football'?0:input.target||0);
 },setVenue,sync,animate,setInput(value){input=value;},needsFrame:now=>matchClock.now(now)<until||!!(input&&active?.goalie)||!!(theme==='esports'&&game?.fighters?.length),positionButton,view:()=>active.view??{camera:new T.Vector3(0,1.88,active.z+3.42),lookAt:new T.Vector3(0,.88,active.z)}};
}
