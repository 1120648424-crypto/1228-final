// One opted-in private IPv4, with the same rooms as the loopback listener.
// Importing this module never inspects network adapters or opens a socket.
import {createServer} from 'node:http';
import {isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
import {createInterface} from 'node:readline';

export const wirelessName = value => typeof value==='string' && /^en[0-9]{1,3}$/.test(value);
const toInt = address => address.split('.').reduce((total,part)=>(total<<8)+Number(part),0)>>>0;
const dotted = value => [24,16,8,0].map(shift=>(value>>>shift)&255).join('.');

export function privateIP(text) {
  if(typeof text!=='string'||!isIPv4(text))return false;
  const [a,b]=text.split('.').map(Number);
  return a===10 || (a===192&&b===168) || (a===172&&b>=16&&b<=31);
}

function linkFor(name,item) {
  if(!item||item.internal!==false||item.family!=='IPv4'||!privateIP(item.address)||!isIPv4(item.netmask))return null;
  const mask=toInt(item.netmask),inverse=(~mask)>>>0;
  // Reject non-contiguous masks, point-to-point links and prefixes extending
  // outside a private block, even if the address itself is private.
  if(mask<0xff000000||inverse<3||(inverse&(inverse+1))!==0)return null;
  const address=toInt(item.address);
  if((address&inverse)===0||(address&inverse)===inverse||
     !privateIP(dotted(address&mask))||!privateIP(dotted(address|inverse)))return null;
  return {name,address:item.address,mask};
}

// Mac launcher: consider only physical interfaces selected by the native app.
export function wifiAddress(interfaces,names) {
  if(!Array.isArray(names)||!names.length||names.length>12||!names.every(wirelessName))return null;
  for(const name of names){
    for(const item of interfaces[name]||[]){
      const network=linkFor(name,item);
      if(network)return network;
    }
  }
  return null;
}

export function sameNetwork(link,peer) {
  if(!privateIP(peer)||!privateIP(link?.address)||!Number.isInteger(link.mask))return false;
  const ip=toInt(peer),inverse=(~link.mask)>>>0;
  return ((ip^toInt(link.address))&link.mask)===0 && (ip&inverse)!==0 && (ip&inverse)!==inverse;
}

export function validHost(req,address,port) {
  const authority=address+':'+port,headers=req.headers;
  if(headers.host!==authority || (headers.origin!==undefined&&headers.origin!=='http://'+authority))return false;
  const values=req.headersDistinct;
  return !values || (values.host?.length===1 && (values.origin?.length??0)<=1);
}

// Terminals on Windows and macOS may have Ethernet or a renamed Wi-Fi
// adapter. Show the actual subnet, and skip ambiguous or unsafe names.
export function privateLinks(interfaces) {
  const choices=[],seen=new Map();
  for(const [name,records] of Object.entries(interfaces)){
    for(const item of records||[]){
      if(!privateIP(item?.address))continue;
      seen.set(item.address,(seen.get(item.address)||0)+1);
      if(!name||name.length>100||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name))continue;
      const network=linkFor(name,item);
      if(network)choices.push({...network,mac:item.mac});
    }
  }
  return choices.filter(item=>seen.get(item.address)===1);
}
const subnet=network=>dotted(toInt(network.address)&network.mask)+'/'+Math.clz32(~network.mask);

// No command-line flag, environment variable, piped input, or saved choice
// can start sharing. Each new listener requires a freshly confirmed address.
export function terminalShare(main,{
  input=process.stdin,output=process.stdout,online=false,selfTest=false,
  interfaces=networkInterfaces,listener=createServer,onExit=()=>{}
}={}){
  const local=main.address();
  if(selfTest||online||!input.isTTY||!output.isTTY||local?.address!=='127.0.0.1'||local.port<1024)return;
  main.emit('stand-share-mode','terminal');
  const say=line=>output.write(line+'\n');
  const tty=createInterface({input,terminal:false,crlfDelay:Infinity});
  let choices,selection,current,closed=false;
  const available=()=>{try{return privateLinks(interfaces());}catch{return [];}};
  const unchanged=n=>available().some(item=>item.name===n.name&&item.address===n.address&&item.mask===n.mask&&item.mac===n.mac);
  const changed='网络已改变，同网分享已关闭。需要时请重新输入 share。';
  const failed='未能开启同网分享。本机观赛不受影响，请确认网络后重新输入 share。';
  function stop(message){
    const old=current;
    current=selection=choices=null;
    if(old){
      main.emit('stand-sharing',null);
      clearInterval(old.timer);
      old.server.close();
      old.server.closeAllConnections();
      for(const socket of old.sockets)socket.destroy();
    }
    if(message)say(message);
  }
  function share(network){
    if(!unchanged(network))return stop(changed);
    const entry={sockets:new Set()};
    const server=listener((req,res)=>{
      if(current!==entry||!entry.port||!sameNetwork(network,req.socket.remoteAddress)||
          !validHost(req,network.address,entry.port)){
        res.writeHead(403,{Connection:'close'}).end();
        return;
      }
      main.emit('request',req,res);
    });
    entry.server=server;
    current=entry;
    server.on('connection',socket=>{
      if(current!==entry||!entry.port||socket.localAddress!==network.address||
          !sameNetwork(network,socket.remoteAddress))return socket.destroy();
      // Do not admit a new guest in the interval between two adapter checks.
      if(!unchanged(network)){socket.destroy();stop(changed);return;}
      entry.sockets.add(socket);
      socket.once('close',()=>entry.sockets.delete(socket));
    });
    function bind(port){
      if(!unchanged(network))return stop(changed);
      try{server.listen({host:network.address,port,exclusive:true});}
      catch{stop(failed);}
    }
    server.on('error',error=>{
      if(current!==entry)return;
      if(error.code==='EADDRINUSE'&&!entry.fallback&&!entry.port){
        entry.fallback=true;
        bind(0);
      }else stop(failed);
    });
    server.once('listening',()=>{
      if(current!==entry){server.close();return;}
      const bound=server.address();
      if(!bound||bound.address!==network.address||bound.port<1024)return stop(failed);
      if(!unchanged(network))return stop(changed);
      entry.port=bound.port;
      entry.url='http://'+network.address+':'+entry.port+'/';
      entry.timer=setInterval(()=>{
        if(current===entry&&!unchanged(network))stop(changed);
      },2000);
      main.emit('stand-sharing',entry.url);
      if(current!==entry)return;
      say('同网分享已开启。请让朋友在同一网络打开以下地址：\n'+entry.url);
      say('在本机大厅点「好友同看 → 创建好友房」，让朋友点「好友同看」输入房号。输入 stop 并回车即可停止分享。');
    });
    bind(local.port);
  }
  say('当前仅本机可用。如需同网分享，请输入 share 并回车。输入 stop 并回车可停止分享。');
  tty.on('line',line=>{
    if(closed)return;
    const value=line.trim().toLowerCase();
    if(value==='stop')return stop('当前仅本机可用。输入 share 可重新选择网络。');
    if(current)return say(current.url?'同网分享中 '+current.url+'  输入 stop 可停止。':'正在开启同网分享，输入 stop 可取消。');
    if(value==='share'){
      selection=null;
      choices=available();
      if(!choices.length)return stop('未找到可分享的私网 IPv4 地址。请连接可信的私人网络后重新输入 share。');
      choices.forEach((item,i)=>say((i+1)+'. '+item.name+'  '+item.address+'  子网 '+subnet(item)));
      return say('输入可信私人网络前的序号并回车。输入 stop 可取消。');
    }
    if(choices){
      if(!/^[1-9]\d*$/.test(value)||!choices[Number(value)-1])return say('请填写列表中的序号，或输入 stop 取消。');
      selection=choices[Number(value)-1];
      choices=null;
      say('将通过 '+selection.name+'（'+selection.address+'）开启 HTTP 分享。子网 '+subnet(selection)+' 内的设备都能打开看台。');
      return say('只在可信的私人网络使用。确认请单独输入 yes 并回车，其他输入将取消。');
    }
    if(selection){
      const selected=selection;
      selection=null;
      if(value==='yes')return share(selected);
      return stop('已取消。当前仅本机可用。');
    }
    if(value)say('输入 share 开启同网分享，按 Ctrl + C 退出。');
  });
  function close(){
    if(closed)return;
    closed=true;
    stop();
    tty.close();
  }
  tty.once('close',()=>{if(!closed){close();onExit();}});
  tty.once('error',()=>{if(!closed){close();onExit();}});
  return {close};
}
