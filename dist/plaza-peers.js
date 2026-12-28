import {bodyPoint} from './throwables.mjs';
import * as T from './vendor/three.js';
import {supporter,setSupporterAction,advanceGait} from './supporter.js';
import {batchSpectators} from './render-batching.js';

export function plazaPeers(scene,host,start){
 const peers=new Map(),clear=batchSpectators(scene,peers);
 const status=document.getElementById('nearFans');
 function sync(zone,players,poses){
  const visible=players.filter(p=>poses.get(p.id)?.zone===zone);
  for(const [id,peer] of peers)if(!visible.some(p=>p.id===id)){
   peer.model.removeFromParent();
   peer.model.traverse(o=>o.material?.dispose());
   peers.delete(id);
  }
  if(!peers.size)clear();
  for(const p of visible){
   const data=poses.get(p.id);
   let peer=peers.get(p.id);
   if(!peer){
    const model=supporter(0);
    model.scale.setScalar(.88);model.position.copy(data);model.rotation.y=data.yaw;
    scene.add(model);
    peer={model,to:model.position.clone(),left:0};
    peers.set(p.id,peer);
   }
   if(peer.look!==p.appearance&&p.appearance){
    peer.look=p.appearance;
    peer.model.userData.setAppearance({...p.appearance,jerseyColor:p.appearance.jersey});
   }
   // Plaza updates arrive every ~95 ms. Blend once per new target, not
   // once per room sync, so another player's packets cannot slow this one.
   if(!peer.to.equals(data)){
    peer.to.copy(data);
    peer.left=.1;
   }
   peer.yaw=data.yaw;peer.seated=data.seated;
   if(peer.pose!==data.pose){
    peer.pose=data.pose;
    setSupporterAction(peer.model,peer.pose);
   }
  }
  host.dataset.peers=peers.size;
  const note='同区 '+(peers.size+1)+' 人';
  if(status.textContent!==note)status.textContent=note;
  start();
 }
 function animate(now,dt){
  let moving=false;
  for(const peer of peers.values()){
   const {model,to,yaw,seated}=peer;
   const p=model.position,oldX=p.x,oldZ=p.z;
   if(peer.left>0){
    if(dt>=peer.left-1e-7){p.copy(to);peer.left=0;}
    else{p.lerp(to,dt/peer.left);peer.left-=dt;}
   }
   const angle=yaw-model.rotation.y;
   const delta=Math.atan2(Math.sin(angle),Math.cos(angle));
   const turning=Math.abs(delta)>.001;
   model.rotation.y+=turning?delta*(1-Math.exp(-dt*17)):delta;
   const gait=advanceGait(model,seated?0:Math.hypot(p.x-oldX,p.z-oldZ),dt);
   model.userData.animate(now,!seated);
   // A stationary turn must keep the demand-driven renderer awake.
   if(peer.left>0||turning||gait.weight||model.userData.until>now)moving=true;
  }
  return moving;
 }
 function pick(ray){
  const hit=ray.intersectObjects([...peers.values()].map(v=>v.model),true)[0];
  for(let o=hit?.object;o;o=o.parent)for(const [id,peer] of peers)if(o===peer.model)return id;
 }
 function aimPoint(ray){
  const peer=peers.get(pick(ray));
  if(peer)return bodyPoint(peer.model.position,peer.seated,peer.model.scale.y);
 }
 return {sync,animate,pick,aimPoint,model:id=>peers.get(id)?.model};
}
