import {normalizeLiveRoom,parseRoomEntry} from './room-entry.mjs';

export const localHost=name=>['127.0.0.1','localhost','[::1]','0.0.0.0'].includes(name);

// Only an existing, canonical channel can travel between rooms. A local
// movie, shared URL or missing source starts the new box on the welcome page.
export function boxSource(source,localFile=false){
  const {platform,roomId}=source||{};
  if(!localFile&&typeof roomId==='string'&&normalizeLiveRoom(platform,roomId)===roomId)
    return {platform,roomId};
  return {platform:'stand',roomId:'lobby'};
}

function privateAddress(value){
  if(!value)return '';
  try{
    const u=new URL(value);
    if(value==='http://'+u.host+'/'&&Number(u.port)>=1024&&
        /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(u.hostname)&&
        /^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))return value;
  }catch{}
  return '';
}

// Ask the local launcher only when showing or copying an invitation. The
// launcher chooses whether to share. Never cache the result between clicks.
export async function readSharing(controller=new AbortController()){
  if(!localHost(location.hostname)||!/^https?:$/.test(location.protocol))return {};
  const timeout=setTimeout(()=>controller.abort(),3500);
  try{
    const response=await fetch('./arena-mode',{cache:'no-store',redirect:'error',
      mode:'same-origin',headers:{'X-Stand-Pairing':'1'},signal:controller.signal});
    if(!response.ok||response.redirected||controller.signal.aborted)return {};
    const mode=response.headers.get('X-Stand-Invite');
    if(mode!=='mac'&&mode!=='terminal')return {};
    return {mode,share:privateAddress(response.headers.get('X-Stand-Share-URL'))};
  }catch{return {retry:true};}
  finally{clearTimeout(timeout);}
}

// Never copy the address bar. In particular, entries can contain a host key
// or a private player's URL. The guest route needs only a room code.
export function inviteURL(entry,room,share=''){
  const base=localHost(location.hostname)&&privateAddress(share);
  const url=new URL(base||location.origin);
  if(!base)url.pathname=location.pathname;
  if(entry.room){
    const guest=parseRoomEntry({mode:'guest',room:entry.room});
    if(!guest)return null;
    url.hash='join='+guest.room;
  }else{
    const {mode,platform,roomId}=entry;
    const route=parseRoomEntry({mode,platform,roomId,theme:room.theme,capacity:room.capacity});
    if(mode!=='public'||!route||route.roomId!==roomId)return null;
    url.hash=new URLSearchParams({mode,theme:route.theme,capacity:route.capacity,platform,roomId,sit:1}).toString();
  }
  return url.href;
}
