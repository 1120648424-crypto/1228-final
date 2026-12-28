// One outbound peer per viewer. Only tracks from the browser's explicit
// display picker are published here. Voice chat uses separate connections.
export function screenCast(media,send,notify){
 let local,session,self,seq=0,waiting,showing=false;
 const peers=new Map();
 // Share the host's video bandwidth among viewers. Keep audio independent.
 function balance(){
  const viewers=peers.size;
  for(const peer of peers.values()){
   if(!peer.video||peer.limit===viewers||peer.pc.signalingState!=='stable'||!peer.pc.remoteDescription)continue;
   let params;
   try{params=peer.video.getParameters();}catch(e){continue;}
   if(!params?.encodings?.length)continue;
   const encoding=params.encodings[0];
   if(viewers<3){
    if(!peer.limit)continue;
    Object.assign(encoding,peer.original);
    for(const key of ['maxBitrate','maxFramerate','scaleResolutionDownBy'])if(!(key in peer.original))delete encoding[key];
   }else{
    peer.original??={...encoding};
    let width=1280;
    try{width=peer.video.track?.getSettings()?.width||1280;}catch(e){}
    const target=viewers<5?1280:960;
    encoding.scaleResolutionDownBy=Math.max(1,width/target);
    encoding.maxFramerate=viewers<5?30:24;
    encoding.maxBitrate=Math.max(500000,Math.floor(7500000/viewers));
   }
   peer.limit=viewers;
   try{Promise.resolve(peer.video.setParameters(params)).catch(()=>{peer.limit=0;});}catch(e){peer.limit=0;}
  }
 }
 function drop(id){
  const p=peers.get(id);
  if(!p)return;
  peers.delete(id);
  clearTimeout(p.timer);
  p.finishIce?.();
  p.pc.onconnectionstatechange=null;
  p.pc.onicegatheringstatechange=null;
  p.pc.ontrack=null;
  // Only receiver tracks belong to this viewer. The capture tracks on
  // the sender are shared by every peer and are owned by the media player.
  for(const track of p.remote?.getTracks()||[]){
   track.removeEventListener('ended',p.ended);
   track.stop();
  }
  p.pc.close();
 }
 function restore(){
  clearTimeout(waiting);
  if(showing)media.endRemote();
  showing=false;
 }
 function clear(replacing=false){
  clearTimeout(waiting);
  for(const id of peers.keys())drop(id);
  if(!replacing)restore();
  session=null;
 }
 media.onCapture(stream=>{
  if(local!==stream)clear();
  local=stream;
  void send({kind:'cast',on:!!stream,seq:++seq}).catch(()=>false).then(ok=>{
   if(!ok&&stream&&local===stream)notify('投屏未发到好友房，请重新投屏。');
  });
 });
 async function connect(id,offer){
  const key=session.key;
  let peer;
  const valid=()=>session?.key===key&&peers.get(id)===peer;
  const failed=()=>{
   if(!valid())return;
   drop(id);
   if(offer)restore();
   else balance();
   notify('投屏连接中断，请检查双方网络。');
  };
  try{
   const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
   peer={pc};peers.set(id,peer);
   pc.onconnectionstatechange=()=>{
    if(!valid())return;
    if(pc.connectionState==='failed')failed();
    if(pc.connectionState==='disconnected'){
     clearTimeout(peer.timer);peer.timer=setTimeout(failed,8000);
    }
    if(pc.connectionState==='connected'){clearTimeout(peer.timer);balance();}
   };
   peer.timer=setTimeout(failed,18000);
   if(offer){
    clearTimeout(waiting);
    const remote=peer.remote=new MediaStream();
    peer.ended=failed;
    pc.ontrack=({track})=>{
     if(!valid())return;
     remote.addTrack(track);
     if(track.kind==='video'){
      track.addEventListener('ended',failed);
      showing=true;media.remote(remote);
     }
    };
    await pc.setRemoteDescription(offer);
    if(!valid())return;
   }else{
    for(const track of local.getTracks()){
     const sender=pc.addTrack(track,local);
     if(track.kind==='video')peer.video=sender;
    }
   }
   const description=offer?await pc.createAnswer():await pc.createOffer();
   if(!valid())return;
   await pc.setLocalDescription(description);
   if(!valid())return;
   if(pc.iceGatheringState!=='complete')await new Promise(done=>{
    const finish=()=>{
     clearTimeout(timer);pc.onicegatheringstatechange=null;
     peer.finishIce=null;done();
    };
    const timer=setTimeout(finish,2200);
    peer.finishIce=finish;
    pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')finish();};
   });
   if(valid()&&!await send({kind:'screenSignal',key,target:id,sdp:pc.localDescription.toJSON()}))failed();
  }catch{failed();}
 }
 function sync(next,id,people){
  if(session?.key!==next?.key||self!==id){
   const guest=!!next&&next.owner!==id;
   clear(guest);
   self=id;session=next;
   if(guest){
    showing=true;media.remote(null,'正在连接房主投屏…');
    // An offer may never arrive, e.g. the host disconnected before
    // sending its description. Don't leave an indefinite loading card.
    waiting=setTimeout(()=>{
     restore();notify('未收到房主的投屏连接，请重新加入。');
    },18000);
   }
  }
  if(!session||session.owner!==id||!local)return;
  for(const viewer of peers.keys())if(!people.some(p=>p.id===viewer))drop(viewer);
  for(const p of people)if(p.id!==id&&!peers.has(p.id))void connect(p.id);
  balance();
 }
 function signal({key,from,sdp}){
  if(!session||key!==session.key||!from?.id||!sdp)return;
  const id=from.id;
  if(sdp.type==='offer'&&id===session.owner){
   drop(id);void connect(id,sdp);
  }else if(sdp.type==='answer'&&self===session.owner){
   const peer=peers.get(id);
   if(!peer||peer.answering||peer.pc.remoteDescription)return;
   peer.answering=true;
   peer.pc.setRemoteDescription(sdp).then(balance).catch(()=>{
    if(peers.get(id)===peer){drop(id);balance();notify('投屏连接中断，请检查双方网络。');}
   });
  }
 }
 return {sync,signal,clear(){local=null;clear();}};
}
