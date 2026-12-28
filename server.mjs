import {arenaBuild} from './arena-build.mjs';
import {reactionTypes} from './dist/reaction-types.mjs';
import {broadcasts} from './broadcasts.mjs';
import {serveGuide} from './stand-guide.mjs';
import {serveReel} from './reel-service.mjs';
import {liveBoard,esportsBoard} from './live.mjs';
import {handleCompanion} from './companion-server.mjs';
import http from 'node:http';
import {staticServer} from './static-media.mjs';
import {privateIP,validHost} from './stand-lan.mjs';
import {fileURLToPath} from 'node:url';

import {createVenueRoomHandler} from './venue-rooms.mjs';
const root=fileURLToPath(new URL('./dist/',import.meta.url));
const handleVenueRoom=createVenueRoomHandler();
const serve=staticServer(root), local=process.env.STAND_LOCAL!=='0';
const models=!local&&process.env.STAND_ENABLE_AI==='1'&&['127.0.0.1','::1'].includes(process.env.HOST||'127.0.0.1');
// Only a local launcher can announce an address it has already bound.
// There is no HTTP operation to enable sharing or enumerate adapters.
let inviteMode='',shareURL='';
const clients=new Map(), counts=new Map();
function broadcast(event,data){for(const res of clients.values())res.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n')}
export const server=http.createServer(async(req,res)=>{
let url;
try{url=new URL(req.url,'http://localhost');}catch{return res.writeHead(400).end();}
res.setHeader('Referrer-Policy','no-referrer');
res.setHeader('X-Content-Type-Options','nosniff');
if((local&&['/arena-schedule','/arena-live','/arena-esports','/arena-broadcasts'].includes(url.pathname))||(!models&&url.pathname==='/arena-companion')){
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({status:'disabled',games:[],fixtures:[],local:url.pathname!=='/arena-companion',enabled:false}));return;
}
try{
if(url.pathname==='/arena-reel')return await serveReel(req,res);
if(url.pathname==='/arena-guide')return serveGuide(req,res);
if(url.pathname==='/arena-broadcasts'){
  const games=await broadcasts();
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({games}));return;
}
if(url.pathname==='/arena-schedule'||url.pathname==='/arena-live'||url.pathname==='/arena-esports'){
  const board=await (url.pathname==='/arena-esports'?esportsBoard():liveBoard(url.pathname==='/arena-schedule'));
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(board));return;
}
if(url.pathname==='/arena-mode'){
  const addr=server.address();
  if(local&&inviteMode&&req.method==='GET'&&req.headers['x-stand-pairing']==='1'&&
      (!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin')&&
      req.socket.remoteAddress==='127.0.0.1'&&req.socket.localAddress==='127.0.0.1'&&
      addr?.address==='127.0.0.1'&&['127.0.0.1','localhost'].some(host=>validHost(req,host,addr.port))){
    res.setHeader('X-Stand-Invite',inviteMode);
    if(shareURL)res.setHeader('X-Stand-Share-URL',shareURL);
  }
  res.writeHead(200,{'X-Venue-Rooms':'1','X-Stand-Reel':'1','X-Stand-Local':local?'1':'0','X-Stand-Models':models?'1':'0','X-Arena-Build':arenaBuild,'Cache-Control':'no-store'});
  res.end('shared');return
}
if(url.pathname==='/arena-companion')return handleCompanion(req,res);
if(handleVenueRoom(req,res,url))return;
// Legacy single-file viewer. New clients use room-scoped events only.
if(url.pathname==='/arena-events'){
res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});const key=Symbol();clients.set(key,res);broadcast('audience',clients.size);
const timer=setInterval(()=>res.write(': heartbeat\n\n'),20000);
res.on('close',()=>{clearInterval(timer);clients.delete(key);broadcast('audience',clients.size)});return}
if(['/arena-react','/arena-chat'].includes(url.pathname)&&req.method==='POST'){
if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host){res.writeHead(403).end();return}
if(url.pathname==='/arena-chat'){const message=(url.searchParams.get('message')||'').trim().slice(0,120);if(message)broadcast('chat',{message,voice:url.searchParams.get('voice')==='1'?'1':'0',id:url.searchParams.get('id')?.slice(0,64)});res.writeHead(204).end();return}
const type=url.searchParams.get('type');if(!reactionTypes.has(type)){res.writeHead(400).end();return}
const ip=req.socket.remoteAddress;if(!counts.has(ip)){counts.set(ip,true);setTimeout(()=>counts.delete(ip),300);broadcast('reaction',{type,team:(url.searchParams.get('team')||'').slice(0,40),faction:url.searchParams.get('faction')==='t'?'t':'ct',jersey:/^#[0-9a-f]{6}$/i.test(url.searchParams.get('jersey'))?url.searchParams.get('jersey'):null,seat:Math.min(47,Math.max(0,Number(url.searchParams.get('seat'))||0)),id:url.searchParams.get('id')?.slice(0,64)})}res.writeHead(204).end();return}
await serve(req,res,url);
}catch{if(!res.headersSent)res.writeHead(500).end();else res.end();}
});
server.on('stand-share-mode',name=>{
  inviteMode=local&&['mac','terminal'].includes(name)?name:'';
  shareURL='';
});
server.on('stand-sharing',value=>{
  shareURL='';
  if(!inviteMode||typeof value!=='string')return;
  try{
    const url=new URL(value);
    if(value==='http://'+url.host+'/'&&privateIP(url.hostname)&&Number(url.port)>=1024)
      shareURL=value;
  }catch{}
});
if(process.env.STAND_MANAGED!=='1')server.listen(Number(process.env.PORT ?? 4288),process.env.HOST||'127.0.0.1',()=>console.log('看台已启动 · 端口 '+server.address().port));
