// The app owns stdin. Even a force-quit closes the pipe and both listeners.
// stdout is a private, bounded protocol. Never forward server logs to a file.
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer,get} from 'node:http';
import {networkInterfaces} from 'node:os';
import {createInterface} from 'node:readline';
import {sameNetwork,validHost,wifiAddress,wirelessName} from '../stand-lan.mjs';

const local='127.0.0.1';
const preferred=Number(process.env.PORT);
if(Number(process.versions.node.split('.')[0])<24||!process.permission
   ||process.permission.has('fs.write')||process.permission.has('child'))process.exit(78);
if(process.env.STAND_LOCAL!=='1'||process.env.STAND_MANAGED!=='1'||process.env.HOST!==local
    ||!Number.isInteger(preferred)||preferred<1024||preferred>65535||process.stdin.isTTY)process.exit(64);

// External runtimes can require an explicit network flag. Signal only
// what this runtime supports, before creating a listener or opening a room.
if(process.allowedNodeEnvironmentFlags.has('--allow-net')&&!process.permission.has('net'))process.exit(77);

const sharingAllowed=process.env.STAND_SHARE==='prompt';
const send=(kind,fields={})=>process.stdout.write(JSON.stringify({kind,...fields})+'\n');
console.log=()=>{};
// Preload both same-origin metadata handlers before disabling shared fetch.
// Only fixed public guide, calendar and official catalogue endpoints are used.
// Room actions never have a general-purpose transport.
await import('../stand-guide.mjs');
await import('../reel-service.mjs');
globalThis.fetch=async()=>{throw Error('Local service only')};

let main,port,link,ending=false;
const input=createInterface({input:process.stdin,crlfDelay:Infinity});

function closeShare(notice){
  const current=link;
  link=null;
  if(current){
    main.emit('stand-sharing',null);
    clearInterval(current.check);
    current.server.close();
    current.server.closeAllConnections();
    for(const socket of current.sockets)socket.destroy();
  }
  if(notice&&!ending)send(notice);
}
function stop(status=0){
  if(ending)return;
  ending=true;
  closeShare();
  main?.close();
  main?.closeAllConnections();
  process.exit(status);
}
input.once('close',()=>stop());
process.stdin.once('error',()=>stop());
process.stdout.once('error',()=>stop());
for(const name of ['SIGINT','SIGTERM','SIGHUP'])process.once(name,()=>stop());

// Direct numeric loopback only. node:http does not follow redirects, manage
// credentials, or persist cookies. Bound the response before comparing it.
function verify(path,expected,build){
  return new Promise((resolve,reject)=>{
    const request=get({hostname:local,port,path,agent:false,timeout:3000},response=>{
      const h=response.headers;
      if(response.statusCode!==200 || (build&&(h['x-venue-rooms']!=='1'||
          h['x-stand-local']!=='1'||h['x-stand-models']!=='0'||h['x-arena-build']!==build))){
        response.destroy();
        return reject(Error('health'));
      }
      let size=0;
      const chunks=[];
      response.on('error',reject);
      response.on('data',chunk=>{
        if((size+=chunk.length)>expected.length)response.destroy(Error('size'));
        else chunks.push(chunk);
      });
      response.on('end',()=>Buffer.concat(chunks).equals(expected)?resolve():reject(Error('content')));
    });
    request.once('timeout',()=>request.destroy(Error('timeout')));
    request.once('error',reject);
  });
}

function startShare(names){
  // This command can only arrive over the owning app's stdin after its
  // confirmation dialog. A check process can never open a second listener.
  if(!sharingAllowed||!port||link||!names.every(wirelessName))return send('unavailable');
  let network;
  try{network=wifiAddress(networkInterfaces(),names);}catch{}
  if(!network)return send('unavailable');
  const current={network,sockets:new Set()};
  const shared=current.server=createServer((req,res)=>{
    if(link!==current||!sameNetwork(network,req.socket.remoteAddress)
        ||!validHost(req,network.address,shared.address()?.port)){
      res.writeHead(403,{Connection:'close'}).end();
      return;
    }
    // Both entrances use the original request handler and the same in-memory
    // rooms. No forwarding, alternate game server, or change of local origin.
    main.emit('request',req,res);
  });
  shared.on('connection',socket=>{
    if(!sameNetwork(network,socket.remoteAddress))return socket.destroy();
    current.sockets.add(socket);
    socket.once('close',()=>current.sockets.delete(socket));
  });
  shared.on('error',error=>{
    if(link!==current)return;
    if(error.code==='EADDRINUSE'&&!current.fallback){
      current.fallback=true;
      shared.listen({host:network.address,port:0,exclusive:true});
    }else closeShare('unavailable');
  });
  shared.once('listening',()=>{
    if(link!==current){shared.close();return;}
    const address=shared.address();
    if(!address||address.address!==network.address)return closeShare('unavailable');
    current.check=setInterval(()=>{
      if(link!==current)return;
      let active;
      try{active=wifiAddress(networkInterfaces(),[network.name]);}catch{}
      if(active?.address!==network.address||active.mask!==network.mask)closeShare('changed');
    },3000);
    main.emit('stand-sharing','http://'+address.address+':'+address.port+'/');
    send('shared',{ip:address.address,port:address.port});
  });
  link=current;
  shared.listen({host:network.address,port,exclusive:true});
}

input.on('line',line=>{
  if(line==='stop')stop();
  else if(line==='private')closeShare('private');
  else if(line.startsWith('wifi ')&&line.length<100)startShare(line.slice(5).split(','));
});

try{
  const {arenaBuild}=await import('../arena-build.mjs');
  main=(await import('../server.mjs')).server;
  if(sharingAllowed)main.emit('stand-share-mode','mac');
  // Own the listener before any health request. Never probe an occupied
  // address or reuse another process, even if it is a second copy of Stand.
  if(main.listening||main.address())stop(70);
  const bind=p=>once(main.listen({host:local,port:p,exclusive:true}),'listening');
  try{await bind(preferred);}catch(error){
    if(error.code!=='EADDRINUSE')throw error;
    await bind(0);
  }
  const addr=main.address();
  if(!addr||addr.address!==local||addr.port<1024)stop(70);
  port=addr.port;
  await verify('/arena-mode',Buffer.from('shared'),arenaBuild);
  await verify('/',readFileSync(new URL('../dist/index.html',import.meta.url)));
  send('ready',{port});
}catch{stop(70);}
