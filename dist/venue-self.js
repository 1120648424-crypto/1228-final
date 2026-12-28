import * as T from './vendor/three.js';
import {supporter,setSupporterAction,advanceGait} from './supporter.js';
import {walkwayHeight,chair} from './venue-layout.mjs';
import {angleBetween} from './view-motion.mjs';

export function viewerRig(world,stage){
 const follow=new T.PerspectiveCamera(),aim=new T.Vector3();
 let avatar,appearance,key,placed=false,enabled=false,until=0,turn=0,bodyYaw=0;
 function ensure(){
  if(!avatar){
   avatar=supporter(0);
   avatar.userData.onFloor=true;
   avatar.visible=false;
   world.add(avatar);
  }
  if(appearance){avatar.userData.setAppearance(appearance);appearance=null;}
  return avatar;
 }
 function set(value){
  enabled=value;
  stage.dataset.perspective=value?'third':'first';
  placed=false;
  if(!enabled&&avatar)avatar.visible=false;
 }
 // Frame the film and shoulders together, taking the most oblique
 // corner into account. Turning the camera never changes the seat.
 const corner=new T.Vector3();
 function watchSeat(cam,room,yaw,pitch,seat){
   const {x,y,z}=cam.position;
   const side=Math.sign(x),aspect=cam.aspect,vertical=aspect<.95;
   const d=vertical?1.66:1.82;
   const lift=vertical?2.49:1.81;
   const cx=x-side*(vertical?.54:.66);
   const cy=seat.height+lift,cz=z+d;
   const sy=room.screenHeight*.5+1,sz=room.screenZ+.055;
   const direction=Math.atan2(cx,cz-sz),elevation=Math.atan2(sy-cy,Math.hypot(cx,cz-sz));
   follow.position.set(cx,cy,cz);
   follow.rotation.set(elevation,direction,0,'YXZ');
   follow.updateMatrixWorld();
   let slope=.305;
   for(const a of [-1,1])for(const b of [-1,1]){
     corner.set(a*room.screenWidth/2,sy+b*room.screenWidth*9/32,sz).applyMatrix4(follow.matrixWorldInverse);
     const depth=Math.max(.15,-corner.z);
     slope=Math.max(slope,Math.abs(corner.x)/depth/(aspect*(vertical?.89:.80)),Math.abs(corner.y)/depth/.591);
   }
   const down=Math.atan(slope*(vertical?.214:.206));
   // The downward bias brings the upper corners closer to the eye on a
   // very tall display. Check the biased camera once before free look.
   follow.rotation.set(elevation-down,direction,0,'YXZ');
   follow.updateMatrixWorld();
   for(const a of [-1,1])for(const b of [-1,1]){
     corner.set(a*room.screenWidth/2,sy+b*room.screenWidth*9/32,sz).applyMatrix4(follow.matrixWorldInverse);
     const depth=Math.max(.15,-corner.z);
     slope=Math.max(slope,Math.abs(corner.x)/depth/(aspect*.918),Math.abs(corner.y)/depth/.812);
   }
   const fov=T.MathUtils.radToDeg(2*Math.atan(slope));
   if(follow.aspect!==aspect||Math.abs(follow.fov-fov)>.002){
     follow.aspect=aspect;follow.fov=fov;follow.updateProjectionMatrix();
   }
   const dx=angleBetween(Math.atan2(x,z-room.screenZ),yaw);
   const dy=pitch-Math.atan2(sy-y,Math.hypot(x,z-room.screenZ));
   follow.rotation.set(T.MathUtils.clamp(elevation-down+dy,-1.2,1.2),direction+dx,0,'YXZ');
   return follow;
 }
 function update(cam,room,yaw,pitch,allowed,now,dt,paired,seat){
  const active=enabled&&allowed;
  if(!active&&!paired){
   if(avatar)avatar.visible=false;
   placed=false;turn=0;
   return cam;
  }
  const m=ensure(),p=m.position,{x,z}=cam.position;
  m.visible=active;
  m.userData.onFloor=!seat;
  if(seat){
   // Same chair anchor and standing reactions as the other spectators.
   placed=false;
   turn=0;
   m.rotation.y=Math.PI;
   advanceGait(m,0,dt);
   m.userData.animate(now);
   const stand=m.userData.standing;
   p.set(seat.x,seat.height+(chair.top-.38)*(1-stand),seat.z-.22-.315*stand);
  }else{
   if(!placed){p.copy(cam.position);m.rotation.y=Math.PI+yaw;placed=true;}
   const dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz);
   advanceGait(m,d,dt);
   if(d>.0001)turn=angleBetween(m.rotation.y,Math.atan2(dx,dz));
   const step=turn*(1-Math.exp(-17*dt));
   m.rotation.y+=step;
   turn-=step;
   bodyYaw=m.rotation.y-Math.PI;
   p.set(x,walkwayHeight(z,room.seats),z);
   m.userData.animate(now);
  }
  if(!active)return cam;
  if(seat)return watchSeat(cam,room,yaw,pitch,seat);
  // Camera orbit never changes the player's network position or collision body.
  const clip=T.MathUtils.clamp;
  const orbit=yaw;
  const lift=clip(.7-pitch*1.6,-.36,2.25);
  // The eye already follows the smoothed stair height. Keeping the orbit on
  // the same curve prevents a full riser jump whenever the feet cross a row.
  const floor=cam.position.y-1.8;
  const range=2.6;
  follow.position.set(clip(x+Math.sin(orbit)*range,-room.width/2+.36,room.width/2-.36),
   floor+1.35+lift,clip(z+Math.cos(orbit)*range,room.screenZ+.5,room.maxZ-.24));
  const horizontal=Math.hypot(follow.position.x-x,follow.position.z-z);
  const tight=1-T.MathUtils.smoothstep(horizontal,.3,1.55);
  follow.position.y+=tight*.72;
  const distance=Math.hypot(horizontal,follow.position.y-floor);
  const fov=Math.max(cam.fov,clip(83-distance*8+4*tight,55,79));
  if(follow.aspect!==cam.aspect||Math.abs(follow.fov-fov)>.02){
    follow.aspect=cam.aspect;
    follow.fov=fov;
    follow.updateProjectionMatrix();
  }
  // Look beyond the shoulders, even when the camera hits the back wall.
  const ahead=1.1+1.4*tight;
  aim.set(x-Math.sin(yaw)*ahead,floor+1.43+pitch*.43,z-Math.cos(yaw)*ahead);
  follow.lookAt(aim);
  return follow;
 }
 return {set,update,ensure,
  heading:()=>enabled&&placed?bodyYaw:undefined,
  active:()=>enabled&&!!avatar?.visible,
  busy:now=>enabled&&avatar?.visible&&(now<until||Math.abs(turn)>.001||avatar?.userData.gait?.weight),
  appearance(data){
   if(!data)return;
   const next=JSON.stringify(data);
   if(key!==next){key=next;appearance={...data,jerseyColor:data.jerseyColor??data.jersey};}
  },
  react(type,onExhale){
   const m=ensure();
   until=performance.now()+setSupporterAction(m,type,onExhale)+100;
  },
  reset(){placed=false;until=turn=0;if(avatar){avatar.visible=false;avatar.userData.action='idle';avatar.userData.gait=null;avatar.userData.onExhale=undefined;}}
 };
}
