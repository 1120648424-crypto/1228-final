// node --test tests/stand-lan.test.mjs
// The only real listener in this file is an ephemeral loopback room server.
// Adapter discovery, the sharing socket and all remote peers are simulated.
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {createServer} from 'node:http';
import {PassThrough} from 'node:stream';
import test from 'node:test';
import {privateIP,privateLinks,sameNetwork,terminalShare,validHost,wifiAddress} from '../stand-lan.mjs';
import {createVenueRoomHandler} from '../venue-rooms.mjs';

const card={family:'IPv4',address:'192.168.12.55',netmask:'255.255.255.0',internal:false,mac:'02:00:00:00:00:01'};
const local={address:'127.0.0.1',port:4288};
const peer='192.168.12.56';
const command='share\n1\nyes\n';
const mockMain=()=>Object.assign(new EventEmitter(),{address:()=>local});

class VirtualServer extends EventEmitter {
  constructor(handler){super();this.on('request',handler);this.binds=[];}
  listen(options){this.binds.push(options);}
  ready(address=this.binds.at(-1).host,port=this.binds.at(-1).port){
    this.bound={address,port};this.emit('listening');
  }
  address(){return this.bound;}
  close(){this.closed=true;}
  closeAllConnections(){this.disconnected=true;}
  connect(remoteAddress=peer,localAddress=card.address){
    const socket=Object.assign(new EventEmitter(),{localAddress,remoteAddress,destroy(){
      this.destroyed=true;this.emit('close');
    }});
    this.emit('connection',socket);
    return socket;
  }
  request(socket,headers,url='/'){
    const req={method:'GET',socket,headers,url};
    const res=Object.assign(new PassThrough(),{writeHead(status){this.status=status;return this;}});
    socket.once('close',()=>res.destroy());
    this.emit('request',req,res);
    return res;
  }
}

function createTerminal(t,options={},main=mockMain()){
  const output=new PassThrough(),input=new PassThrough();
  output.isTTY=input.isTTY=true;
  const listeners=[];
  const harness={listeners,main,modes:[],links:[],seen:0,exits:0,log:'',cards:{'无线局域网':[card]},
    type:line=>input.write(line),end:()=>input.end()};
  main.on('stand-share-mode',mode=>harness.modes.push(mode));
  main.on('stand-sharing',link=>harness.links.push(link));
  output.on('data',data=>harness.log+=data.toString());
  const terminal=terminalShare(main,{input,output,
    interfaces:()=>{harness.seen++;return harness.cards;},
    listener:handler=>{
      const server=new VirtualServer(handler);
      listeners.push(server);
      return server;
    },
    onExit:()=>harness.exits++,...options
  });
  harness.terminal=terminal;
  t.after(()=>{terminal?.close();input.destroy();output.destroy();});
  return harness;
}

test('only unambiguous IPv4 hosts on a fully private, contiguous subnet are offered',()=>{
  assert.ok(privateIP(card.address));
  for(const address of ['0.0.0.0','127.0.0.1','example.com','224.0.0.1','192.168.12.55:4288',undefined])
    assert.equal(privateIP(address),false);
  for(const address of ['0.0.0.0','127.0.0.1','169.254.1.1','100.64.0.1','203.0.113.7',
      '172.15.3.1','172.32.0.1','192.168.12.0','192.168.12.255','::1','::ffff:192.168.12.3']){
    assert.deepEqual(privateLinks({en0:[{...card,address}]}),[]);
  }
  for(const netmask of ['0.0.0.0','255.0.0.0','255.255.1.0','255.255.255.254','255.255.255.255']){
    assert.deepEqual(privateLinks({en0:[{...card,netmask}]}),[]);
  }
  assert.deepEqual(privateLinks({en0:[card],en1:[card]}),[]);
  assert.deepEqual(privateLinks({'Wi-Fi\nline':[card]}),[]);
  assert.deepEqual(privateLinks({en0:[{...card,internal:true}]}),[]);
  const entries=privateLinks({'Wi-Fi':[card],以太网:[{...card,address:'172.16.4.55'}],en2:[{...card,address:'10.0.1.2'}]});
  assert.equal(entries.length,3);
  assert.equal(wifiAddress({en0:[card]},['en0']).mask,entries[0].mask);
  assert.ok(sameNetwork(entries[0],peer));
  for(const text of ['192.168.13.1','192.168.12.0','192.168.12.255','127.0.0.1',undefined,'::1'])
    assert.equal(sameNetwork(entries[0],text),false);
});

test('no terminal, scores, self-test and non-loopback owners cannot offer sharing',t=>{
  for(const options of [{online:true},{selfTest:true},{input:{isTTY:false}},{output:{isTTY:false}}]){
    const h=createTerminal(t,options);
    h.type(command);assert.equal(h.terminal,undefined);
    assert.equal(h.seen,0);assert.equal(h.listeners.length,0);
    assert.deepEqual(h.modes,[]);assert.deepEqual(h.links,[]);
  }
  const h=createTerminal(t,{}, Object.assign(mockMain(),{address:()=>({address:'0.0.0.0',port:4288})}));
  assert.equal(h.terminal,undefined);
  assert.deepEqual(h.modes,[]);
});

test('selection, fresh confirmation and cancellation are required for every bind',t=>{
  const h=createTerminal(t);
  assert.equal(h.seen,0);
  assert.deepEqual(h.modes,['terminal']);
  h.type('1\nyes\nshare\nyes\n0\n2\n192.168.12.55\n1\nno\nyes\nshare\n1\nstop\nyes\n');
  assert.equal(h.listeners.length,0);
  assert.match(h.log,/无线局域网.*192\.168\.12\.55.*192\.168\.12\.0\/24/);
  h.type('share\n1\n');h.cards={};h.type('yes\n');
  assert.equal(h.listeners.length,0);
  assert.match(h.log,/网络已改变/);
  h.type(command);assert.equal(h.listeners.length,0);
  h.cards={en0:[{...card,address:'10.2.3.4'}],'Wi-Fi':[card]};
  h.type('share\n2\n');
  assert.equal(h.listeners.length,0);
  h.type('yes\n');
  const [server]=h.listeners;
  assert.deepEqual(server.binds,[{host:card.address,port:local.port,exclusive:true}]);
  server.emit('error',{code:'EADDRINUSE'});
  assert.deepEqual(server.binds[1],{host:card.address,port:0,exclusive:true});
  assert.deepEqual(h.links,[]);
  server.ready(card.address,58013);
  assert.ok(h.log.includes('http://'+card.address+':58013/'));
  assert.deepEqual(h.links,['http://'+card.address+':58013/']);
  h.type(command);assert.equal(h.listeners.length,1);
  h.type('stop\nyes\n');
  assert.ok(server.closed&&server.disconnected);
  assert.equal(h.listeners.length,1);
  assert.deepEqual(h.links,['http://'+card.address+':58013/',null]);
  assert.deepEqual(h.modes,['terminal']);
});

test('host, origin, actual bound address and guest subnet gate room requests',t=>{
  const h=createTerminal(t);
  let sent=0;
  h.main.on('request',(req,res)=>{sent++;res.writeHead(200).end();});
  h.type(command);
  const [server]=h.listeners;
  assert.ok(server.connect().destroyed);
  server.ready();
  for(const address of ['127.0.0.1','203.0.113.1','192.168.13.2','::1'])
    assert.ok(server.connect(address).destroyed);
  assert.ok(server.connect(peer,'127.0.0.1').destroyed);
  const socket=server.connect(),host=card.address+':4288';
  assert.ok(!socket.destroyed);
  for(const headers of [{},{host:'localhost:4288'},{host:card.address+':4289'},{host,origin:'null'},
      {host,origin:'http://localhost:4288'},{host,origin:'https://'+host},{host,origin:''}])
    assert.equal(server.request(socket,headers).status,403);
  assert.equal(validHost({headers:{host},headersDistinct:{host:[host,host]}},card.address,4288),false);
  assert.equal(sent,0);
  assert.equal(server.request(socket,{host}).status,200);
  assert.equal(server.request(socket,{host,origin:'http://'+host}).status,200);
  assert.equal(sent,2);
  h.type('stop\n');
  assert.ok(socket.destroyed);
  assert.ok(server.connect().destroyed);
});

test('pending stops, bind failures and late callbacks never activate an old listener',t=>{
  const h=createTerminal(t);
  h.type(command+'stop\n'+command);
  const [cancelled,active]=h.listeners;
  cancelled.ready();cancelled.emit('error',{code:'EADDRINUSE'});
  assert.equal(cancelled.binds.length,1);
  assert.ok(cancelled.closed);
  active.ready('0.0.0.0');
  assert.ok(active.closed);
  h.type(command);
  const failed=h.listeners[2];
  failed.emit('error',{code:'EADDRINUSE'});failed.emit('error',{code:'EADDRINUSE'});
  assert.equal(failed.binds.length,2);
  assert.ok(failed.closed);
  assert.ok(!h.log.includes('同网分享已开启'));
  assert.ok(h.links.every(link=>link===null));
});

test('a new peer cannot enter through a stale adapter between automatic checks',t=>{
  const h=createTerminal(t);
  h.type(command);
  const [server]=h.listeners;
  server.ready();
  const guest=server.connect();
  h.cards={};
  assert.ok(server.connect().destroyed);
  assert.ok(guest.destroyed&&server.closed);
  assert.equal(h.links.at(-1),null);
});

test('network changes and terminal EOF remove all guest sockets',async t=>{
  const runs=[{}, {en0:[card]}, {'无线局域网':[{...card,address:'192.168.12.56'}]},
    {'无线局域网':[{...card,netmask:'255.255.255.128'}]},{'无线局域网':[{...card,mac:'02:00:00:00:00:02'}]}];
  const cases=runs.map(cards=>{
    const h=createTerminal(t);h.type(command);
    const [server]=h.listeners;
    server.ready();const socket=server.connect();h.cards=cards;
    return {h,server,socket};
  });
  const exit=createTerminal(t);
  exit.type(command);
  const [last]=exit.listeners;
  last.ready();const guest=last.connect();exit.end();
  await new Promise(resolve=>setTimeout(resolve,2040));
  assert.ok(last.closed&&guest.destroyed);
  assert.equal(exit.exits,1);
  assert.deepEqual(exit.links,['http://'+card.address+':4288/',null]);
  for(const {h,server,socket} of cases){
    assert.ok(server.closed&&server.disconnected&&socket.destroyed);
    assert.match(h.log,/网络已改变/);
    assert.deepEqual(h.links,['http://'+card.address+':4288/',null]);
  }
});

test('a real loopback host and a simulated guest share one room until stop', {timeout:8000}, async t=>{
  const handle=createVenueRoomHandler();
  const main=createServer((req,res)=>handle(req,res,new URL(req.url,'http://127.0.0.1')));
  const ctl=new AbortController();
  t.after(()=>{ctl.abort();main.close();main.closeAllConnections();});
  main.listen({host:'127.0.0.1',port:0,exclusive:true});
  await once(main,'listening');
  const port=main.address().port;
  const path='/arena-room/events?theme=football&capacity=6&scope=private:LAN123&requireHost=1&session=';
  const url='http://127.0.0.1:'+port+path+'1'.repeat(32)+'&hostKey='+'2'.repeat(32)+'&platform=stand&roomId=arena';
  const response=await fetch(url,{signal:ctl.signal,redirect:'error'});
  assert.equal(response.status,200);
  const stream=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let data='';
  async function snapshot(){
    while(!data.includes('\n\n')){
      const chunk=await stream.read();assert.ok(!chunk.done);
      data+=chunk.value;
    }
    const end=data.indexOf('\n\n'),event=data.slice(0,end);
    data=data.slice(end+2);
    return JSON.parse(event.split('data: ')[1]);
  }
  const host=await snapshot();
  assert.equal(host.players.length,1);
  const h=createTerminal(t,{},main);
  h.type(command);
  const [server]=h.listeners;
  server.ready();
  assert.deepEqual(h.links,['http://'+card.address+':'+port+'/']);
  const client=server.connect();
  const guest=server.request(client,{host:card.address+':'+port},path+'3'.repeat(32));
  assert.equal(guest.status,200);
  const joined=JSON.parse(guest.read().toString().split('data: ')[1]);
  assert.equal(joined.hostId,host.selfId);
  assert.equal(joined.invitationId,host.invitationId);
  assert.equal((await snapshot()).players.length,2);
  h.type('stop\n');
  assert.deepEqual((await snapshot()).players.map(p=>p.id),[host.selfId]);
  assert.equal(h.links.at(-1),null);
  assert.ok(main.listening);
});
