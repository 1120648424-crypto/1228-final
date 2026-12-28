import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {EventEmitter,once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {createVenueRoomHandler} from '../venue-rooms.mjs';
import {livePlatform,localFilmId,localFilmInfo,normalizeLiveRoom,parseRoomEntry} from '../dist/room-entry.mjs';
import {seatsForRoom} from '../dist/venue-layout.mjs';

const token=()=>randomBytes(16).toString('hex');
const channel={platform:'stand',roomId:'arena'};
const invite={scope:'private:BOX123',theme:'esports',capacity:6,requireHost:1};
const hostOptions=()=>({...channel,hostKey:token()});
const paused={paused:true,time:9.5,duration:21.75};
const options={timeout:8000};

// Use the real handler on an ephemeral loopback port. There is no external
// media or fan feed: the only clock input is the host's local media position.
async function serve(t){
  const handler=createVenueRoomHandler();
  const server=createServer((req,res)=>handler(req,res,new URL(req.url,'http://127.0.0.1')));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/arena-room/';
  const clients=[];
  t.after(()=>{
    for(const controller of clients)controller.abort();
    server.closeAllConnections();
    server.close();
  });
  return async (fields={},expected=200)=>{
    const params={...invite,session:token(),...fields};
    const controller=new AbortController();
    clients.push(controller);
    const stream=await fetch(base+'events?'+new URLSearchParams(params),{signal:controller.signal});
    assert.equal(stream.status,expected);
    if(!stream.ok){await stream.body?.cancel();return;}
    const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer='';
    async function event(type,accept=()=>true){
      for(;;){
        while(!buffer.includes('\n\n')){
          const chunk=await reader.read();
          assert.ok(!chunk.done,'expected '+type+' before close');
          buffer+=chunk.value;
        }
        const end=buffer.indexOf('\n\n');
        const [name,data]=buffer.slice(0,end).split('\n');
        buffer=buffer.slice(end+2);
        if(!name.startsWith('event: '))continue;
        const payload=JSON.parse(data.slice(6));
        if(!type)return {type:name.slice(7),data:payload};
        if(name==='event: '+type&&accept(payload))return payload;
      }
    }
    const {type,data}=await event();
    const address={scope:params.scope,session:params.session,theme:data.theme,capacity:data.capacity,selfId:data.selfId};
    const send=async (action,fields={},body)=>{
      const response=await fetch(base+'action?'+new URLSearchParams({...address,action,...fields}),{method:'POST',body});
      return response.status;
    };
    const foyer=async(path='')=>(await fetch(base+'foyer'+path)).json();
    return {type,data,event,send,foyer,params,close:()=>controller.abort()};
  };
}

test('stand is an explicit built-in channel and never an official site URL',()=>{
  for(const mode of ['host','public']){
    const entry=parseRoomEntry({mode,...channel,room:'box123',theme:'basketball',capacity:16});
    assert.equal(entry.platform,'stand');
    assert.equal(entry.roomId,'arena');
    assert.equal(entry.theme,'basketball');
    assert.equal(entry.capacity,16);
    assert.equal(entry.room,mode==='host'?'BOX123':undefined);
  }
  const visitor=parseRoomEntry({mode:'guest',room:'box123',...channel});
  assert.equal(visitor.platform,undefined);
  assert.equal(visitor.roomId,undefined);
  assert.equal(livePlatform('https://stand/arena'),null);
  for(const value of ['','ARENA','other','arena?x=1','https://stand/arena'])
    assert.equal(normalizeLiveRoom('stand',value),null);
});

test('strict invitations cannot create a phantom room, change authority or capture a public screen',options,async t=>{
  const connect=await serve(t);
  assert.equal((await connect()).type,'missing');
  const waiting=await connect({requireHost:0});
  assert.equal(waiting.data.invitation,'waiting');
  assert.equal((await connect()).type,'missing');
  const owner=await connect(hostOptions());
  assert.equal(owner.data.players.length,2);
  assert.equal(owner.data.hostId,owner.data.selfId);
  assert.equal((await waiting.event('room')).invitation,'active');
  const impostor=await connect({...hostOptions(),theme:'basketball',capacity:16});
  assert.equal(impostor.type,'conflict');
  const legacy=await connect({...hostOptions(),requireHost:0,platform:'huya',roomId:'123'});
  assert.equal(legacy.data.hostId,owner.data.selfId);
  assert.deepEqual(legacy.data.source,channel);
  const open=await connect({scope:'public:stand:arena',requireHost:0,...channel});
  assert.equal(open.data.hostId,undefined);
  assert.equal(open.data.playback,null);
  for(const visitor of [legacy,waiting,open]){
    assert.equal(await visitor.send('playback',{...paused,seq:1}),403);
    assert.equal(await visitor.send('source',{platform:'huya',roomId:'660000',seq:2}),403);
  }
  assert.equal(await owner.send('leave'),204);
  const ended=await waiting.event('room',s=>s.invitation==='ended');
  assert.equal(ended.hostId,null);
  assert.equal(ended.source,null);
  assert.equal((await connect()).type,'ended');
  const back=await connect({...owner.params,session:token()});
  assert.equal(back.data.hostId,back.data.selfId);
  assert.deepEqual((await waiting.event('room',s=>s.invitation==='active')).source,channel);
});

test('late joins, seat changes, pauses and source swaps observe one looping host clock',options,async t=>{
  const connect=await serve(t);
  const owner=await connect({...hostOptions(),theme:'football',capacity:16});
  const guest=await connect();
  assert.equal(guest.data.theme,'football');
  assert.equal(guest.data.capacity,16);
  assert.equal(guest.data.hostId,owner.data.selfId);
  assert.deepEqual(guest.data.source,channel);
  assert.equal(guest.data.playback,null);
  assert.equal(await guest.send('playback',{...paused,seq:1}),403);
  assert.equal(await guest.send('source',{platform:'huya',roomId:'1',seq:1}),403);
  for(const fields of [{duration:'NaN'},{duration:0},{time:''},{time:-1},{time:30},{paused:'no'},{seq:0}])
    assert.equal(await owner.send('playback',{seq:1,...paused,...fields}),400);
  assert.equal(await owner.send('playback',{...paused,seq:1}),204);
  const frozen=await owner.event('playback');
  assert.deepEqual(await guest.event('playback'),frozen);
  assert.equal(frozen.time,paused.time);
  assert.equal(frozen.duration,paused.duration);
  assert.equal(frozen.paused,true);
  const late=await connect();
  assert.equal(late.data.playback.time,paused.time);
  assert.equal(late.data.playback.seq,frozen.seq);
  assert.equal(await owner.send('playback',{...paused,seq:3,time:paused.duration,paused:false}),204);
  const start=await guest.event('playback');
  assert.equal(start.paused,false);
  assert.ok(start.time<1);
  assert.equal(await owner.send('playback',{...paused,seq:2}),409);
  await delay(65);
  assert.equal(await late.send('reserve',{seatId:seatsForRoom(16)[0].label}),204);
  const seated=await guest.event('room',s=>s.playback?.seq===start.seq);
  const playing=(await connect()).data.playback;
  for(const sample of [seated.playback,playing]){
    assert.equal(sample.seq,start.seq);
    assert.ok(sample.time>0.04);
    assert.ok(Math.abs(sample.time-start.time-(sample.serverTime-start.serverTime)/1000)<0.015);
  }
  assert.equal(await owner.send('source',{platform:'stand',roomId:'unknown',seq:4}),400);
  assert.equal(await owner.send('source',{platform:'huya',roomId:'660000',seq:4}),204);
  const switched=await guest.event('room',s=>s.source?.platform==='huya');
  assert.equal(switched.playback,null);
  assert.equal(await owner.send('playback',{...paused,seq:5}),409);
  assert.equal(await owner.send('source',{...channel,seq:6}),204);
  assert.equal((await guest.event('room',s=>s.source?.platform==='stand')).playback,null);
  assert.equal(await owner.send('playback',{...paused,seq:5}),409);
  assert.equal(await owner.send('playback',{seq:7,paused:true,time:3.8,duration:15.5}),204);
  const back=await guest.event('playback');
  assert.equal(back.time,3.8);
  assert.equal(back.duration,15.5);
  assert.ok(back.seq>start.seq);
  assert.equal(await owner.send('leave'),204);
  assert.deepEqual(await guest.event('ended'),{});
  assert.equal((await connect()).type,'missing');
  const reopened=await connect(hostOptions());
  assert.notEqual(reopened.data.invitationId,guest.data.invitationId);
  const stale=await connect({...guest.params,invitationId:guest.data.invitationId});
  assert.equal(stale.type,'ended');
  assert.equal((await connect()).data.players.length,2);
  assert.equal(await reopened.send('leave'),204);
});

test('short disconnect releases seats and activities and restores only the current source and clock',options,async t=>{
  const connect=await serve(t);
  const owner=await connect(hostOptions());
  const guest=await connect();
  assert.equal(await owner.send('reserve',{seatId:'B04'}),204);
  assert.equal(await owner.send('game',{activity:'basketball',command:'shoot',power:74,aim:0}),204);
  assert.equal(await owner.send('playback',{...paused,seq:1}),204);
  const sample=await guest.event('playback');
  owner.close();
  const gone=await guest.event('room',s=>s.invitation==='reconnecting');
  assert.equal(gone.players.length,1);
  assert.equal(gone.games.basketball.scores[owner.data.selfId],undefined);
  assert.equal(await guest.send('reserve',{seatId:'B04'}),204);
  const back=await connect(owner.params);
  assert.notEqual(back.data.selfId,owner.data.selfId);
  assert.equal(back.data.hostId,back.data.selfId);
  assert.equal(back.data.playback.time,sample.time);
  assert.equal(back.data.playback.seq,sample.seq);
  assert.equal(back.data.players.find(p=>p.seatId==='B04').id,guest.data.selfId);
  assert.equal(await back.send('reserve',{seatId:'B04'}),409);
  assert.equal(await owner.send('leave'),403);
  assert.equal(await owner.send('playback',{seq:2,...paused}),403);
  const live={platform:'huya',roomId:'765'};
  assert.equal(await back.send('source',{...live,seq:2}),204);
  await guest.event('room',s=>s.source?.platform==='huya');
  back.close();
  await guest.event('room',s=>s.invitation==='reconnecting');
  const resumed=await connect(owner.params);
  assert.deepEqual(resumed.data.source,live);
  assert.equal(resumed.data.playback,null);
  resumed.close();
  await guest.event('room',s=>s.invitation==='reconnecting');
  assert.equal(await resumed.send('leave'),204);
  assert.deepEqual(await guest.event('ended'),{});
});

test('a full room admits the same session once and a host refresh cannot split the hall',options,async t=>{
  const connect=await serve(t);
  const owner=await connect(hostOptions());
  const first=await connect(), second=await connect();
  for(let n=0;n<3;n++)await connect();
  assert.equal((await connect()).type,'full');
  const results=await Promise.all([first,second].map(viewer=>viewer.send('reserve',{seatId:'B04'})));
  assert.deepEqual([...results].sort(),[204,409]);
  const winner=results[0]===204?first:second;
  const next=await connect(winner.params);
  assert.equal(next.data.players.length,6);
  assert.equal(next.data.selfId,winner.data.selfId);
  assert.equal(next.data.players.filter(p=>p.seatId==='B04').length,1);
  const reloaded=await connect({...owner.params,session:token(),capacity:16,theme:'football'});
  assert.equal(reloaded.type,'room');
  assert.equal(reloaded.data.capacity,6);
  assert.equal(reloaded.data.theme,'esports');
  assert.equal(reloaded.data.players.length,6);
  assert.equal(reloaded.data.hostId,reloaded.data.selfId);
  assert.equal(await owner.send('playback',{seq:1,...paused}),403);
  assert.equal((await connect()).type,'full');
  next.close();
  const released=await reloaded.event('room',s=>s.players.length===5);
  assert.ok(released.players.every(p=>!p.seatId));
  const newcomer=await connect();
  assert.equal(newcomer.data.players.length,6);
  assert.equal(await newcomer.send('reserve',{seatId:'B04'}),204);
  assert.equal(await reloaded.send('leave'),204);
});

function simulatedRoom(){
  const handle=createVenueRoomHandler();
  return function viewer(fields={}){
    const args={...invite,session:token(),...fields};
    const packets=[];
    const stream=Object.assign(new EventEmitter(),{
      writeHead(){return this},
      write(wire){if(wire.startsWith('event: '))packets.push([wire.split('\n')[0].slice(7),JSON.parse(wire.split('\n')[1].slice(6))]);},
      end(){this.writableEnded=true;this.emit('close');},
    });
    handle({method:'GET',headers:{}},stream,new URL('http://localhost/arena-room/events?'+new URLSearchParams(args)));
    const selfId=packets[0][1].selfId;
    return {stream,packets,send(action,fields={}){
      const result={writeHead(status){assert.equal(status,204);return this;},end(){}};
      const query=new URLSearchParams({...args,selfId,action,...fields});
      handle({method:'POST',headers:{}},result,new URL('http://localhost/arena-room/action?'+query));
    }};
  };
}

test('server resync, abandoned seat, settled seat and reconnect expiry use distinct deadlines',t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const viewer=simulatedRoom();
  const owner=viewer(hostOptions()), guest=viewer();
  owner.send('playback',{...paused,paused:false,seq:1});
  const sampleCount=()=>guest.packets.filter(([type])=>type==='playback').length;
  assert.equal(sampleCount(),1);
  t.mock.timers.tick(5000);
  assert.equal(sampleCount(),2);
  owner.send('playback',{...paused,seq:2});
  guest.send('reserve',{seatId:'B04'});
  t.mock.timers.tick(45000);
  assert.equal(sampleCount(),3);
  assert.ok(guest.packets.at(-1)[1].players.every(p=>p.seatId===null));
  guest.send('reserve',{seatId:'B04'});
  const seat=seatsForRoom(6).find(s=>s.label==='B04');
  guest.send('move',{x:seat.approachX,z:seat.approachZ,yaw:0});
  guest.send('sit',{seatId:'B04'});
  t.mock.timers.tick(46000);
  assert.ok(guest.packets.at(-1)[1].players.some(p=>p.seated&&p.seatId==='B04'));
  owner.stream.end();
  t.mock.timers.tick(6999);
  assert.equal(guest.packets.at(-1)[1].invitation,'reconnecting');
  t.mock.timers.tick(1);
  assert.equal(guest.packets.at(-1)[0],'ended');
  assert.equal(guest.stream.writableEnded,true);
  const count=guest.packets.length;
  t.mock.timers.tick(90000);
  assert.equal(guest.packets.length,count);
});

test('a silent Wi-Fi drop releases the seat and capacity while acknowledged streams stay active',t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const viewer=simulatedRoom();
  const owner=viewer({...hostOptions(),pulse:1}), visitor=viewer({pulse:1});
  const seat=seatsForRoom(6)[0];
  visitor.send('reserve',{seatId:seat.label});
  visitor.send('move',{x:seat.approachX,z:seat.approachZ,yaw:0});
  visitor.send('sit',{seatId:seat.label});
  for(let i=0;i<4;i++){
    t.mock.timers.tick(15000);
    owner.send('pulse');
  }
  assert.equal(visitor.packets.filter(([type])=>type==='pulse').length,3);
  assert.equal(visitor.stream.writableEnded,true);
  assert.equal(owner.packets.at(-1)[1].players.length,1);
  owner.send('reserve',{seatId:seat.label});
  owner.send('leave');
});

test('local copy markers are canonical and deliberately excluded from all launch URLs',()=>{
  const marker=localFilmId(18000000003,8503.992731);
  assert.equal(marker,'local-18000000003-8503993');
  assert.deepEqual(localFilmInfo(marker),{bytes:18000000003,duration:8503.993});
  assert.equal(localFilmId(2**40,604800),'local-1099511627776-604800000');
  assert.equal(localFilmId(1,0.001),'local-1-1');
  for(const bytes of [0,-2,0.5,NaN,Infinity,'55',2**40+1])assert.equal(localFilmId(bytes,10),null);
  for(const duration of [0,-2,0.00004,NaN,Infinity,'4',604800.01])assert.equal(localFilmId(450,duration),null);
  for(const value of [null,'arena','local-1-0','local-0-1','local-1-00033','local-03-2','local-1-3.txt',
      'local-1-3\n','local-1099511627777-33','local-123-604800001','local-12.5-1222'])
    assert.equal(localFilmInfo(value),null);
  assert.equal(normalizeLiveRoom('stand',marker),null);
  for(const mode of ['host','public']){
    assert.equal(parseRoomEntry({mode,room:'ABCD',platform:'stand',roomId:marker}),null);
  }
  assert.equal(parseRoomEntry({mode:'guest',room:'ABCD',platform:'stand',roomId:marker}).roomId,undefined);
});

test('local film is only selectable by an admitted private host, never by the initial stream URL',options,async t=>{
  const connect=await serve(t);
  const film={platform:'stand',roomId:localFilmId(12345678,9600.1)};
  await connect({...hostOptions(),...film},400);
  await connect({...film,scope:'public:stand:'+film.roomId,requireHost:0},400);
  await connect({scope:'public:stand:'+film.roomId,requireHost:0},400);
  const legacy=await connect({...hostOptions(),scope:'private:OTHER1',requireHost:0});
  const shared=await connect({...channel,scope:'public:stand:arena',requireHost:0});
  const owner=await connect(hostOptions());
  const guest=await connect();
  await connect(film,400);
  for(const other of [legacy,shared,guest])assert.equal(await other.send('source',{...film,seq:1}),403);
  for(const roomId of ['local-001-456','local-0-0','local-recording.mp4','local-1-Infinity'])
    assert.equal(await owner.send('source',{platform:'stand',roomId,seq:1}),400);
  assert.equal(await owner.send('source',{...film,seq:1}),204);
  const selected=await guest.event('room');
  assert.deepEqual(selected.source,film);
  assert.equal(selected.playback,null);
  assert.equal(selected.invitationId,guest.data.invitationId);
  assert.equal(await owner.send('leave'),204);
});

test('a long local copy seeks, stops at its end without host input, and can return to the looping reel',options,async t=>{
  const connect=await serve(t);
  const duration=8417.654321;
  const film={platform:'stand',roomId:localFilmId(18000000005,duration)};
  const owner=await connect(hostOptions()), guest=await connect();
  assert.equal(await owner.send('source',{...film,seq:1}),204);
  await guest.event('room',s=>s.source?.roomId===film.roomId);
  const sample={time:7902,duration,paused:true,loop:true,seq:2};
  assert.equal(await guest.send('playback',sample),403);
  assert.equal(await owner.send('playback',{...sample,duration:duration+0.01}),409);
  assert.equal(await owner.send('playback',sample),204);
  const paused=await guest.event('playback');
  assert.equal(paused.loop,false);
  assert.equal(paused.time,sample.time);
  assert.equal((await connect()).data.playback.time,sample.time);
  assert.equal(await owner.send('playback',{...sample,paused:false,time:duration-0.15,seq:3}),204);
  const playing=await guest.event('playback');
  assert.equal(playing.paused,false);
  const ended=await guest.event('playback');
  assert.equal(ended.time,duration);
  assert.equal(ended.paused,true);
  assert.equal(ended.loop,false);
  assert.ok(ended.seq>playing.seq);
  const after=(await connect()).data;
  assert.equal(after.playback.time,duration);
  assert.equal(after.playback.paused,true);
  assert.equal(await owner.send('playback',{...sample,paused:false,time:duration,seq:4}),204);
  assert.equal((await guest.event('playback')).paused,true);
  assert.equal(await owner.send('playback',{...sample,paused:false,time:duration-0.18,seq:5}),204);
  assert.equal((await guest.event('playback')).paused,false);
  assert.equal(await owner.send('source',{...channel,seq:6}),204);
  assert.equal((await guest.event('room',s=>s.source?.roomId==='arena')).playback,null);
  assert.equal(await owner.send('playback',{time:22,duration:22,paused:false,loop:false,seq:7}),204);
  const reel=await guest.event('playback');
  assert.equal(reel.loop,true);
  assert.ok(reel.time<1);
  await delay(250);
  assert.equal(await owner.send('playback',{time:3,duration:22,paused:true,seq:8}),204);
  assert.equal((await guest.event('playback')).time,3);
  assert.equal(await owner.send('leave'),204);
});

test('local copy commands cannot interrupt an active cast or overwrite the existing shared-link clock',options,async t=>{
  const connect=await serve(t);
  const owner=await connect(hostOptions()), guest=await connect();
  const fan=(peer,data)=>peer.send('fan',{},JSON.stringify(data));
  for(const peer of [owner,guest])assert.equal(await fan(peer,{kind:'profile',name:'Viewer',pals:[],token:token()}),204);
  const film={platform:'stand',roomId:localFilmId(6765432,345)};
  assert.equal(await fan(owner,{kind:'cast',on:true,seq:1}),204);
  const cast=(await guest.event('fan',data=>data.cast)).cast;
  assert.equal(await owner.send('source',{...film,seq:1}),409);
  assert.equal(await fan(owner,{kind:'side',side:'red'}),204);
  assert.equal((await guest.event('fan',data=>data.cast)).cast.key,cast.key);
  assert.equal(await fan(owner,{kind:'cast',on:false,seq:2}),204);
  assert.equal(await owner.send('source',{...film,seq:2}),204);
  const sample={time:188,duration:345,paused:true};
  assert.equal(await owner.send('playback',{...sample,seq:3}),204);
  await guest.event('playback');
  assert.equal(await fan(owner,{kind:'share',href:'https://video.test/match.mp4'}),204);
  const link=(await guest.event('fan',data=>data.share)).share;
  assert.equal(await owner.send('playback',{...sample,seq:4}),409);
  assert.equal(await owner.send('source',{...film,seq:5}),409);
  assert.equal((await connect()).data.playback,null);
  assert.equal(await fan(owner,{kind:'playback',key:link.key,time:9,paused:true,seq:1}),204);
  const remote=await guest.event('fan',data=>data.type==='playback');
  assert.equal(remote.playback.time,9);
  assert.equal(remote.key,link.key);
  assert.equal(await fan(owner,{kind:'share',key:link.key,stop:true}),204);
  assert.equal(await owner.send('playback',{...sample,seq:6}),204);
  assert.equal((await guest.event('playback')).time,sample.time);
  assert.equal(await owner.send('leave'),204);
});

test('foyer counts public viewers and reserved seats, never exposing invitation rooms or personal data',options,async t=>{
  const connect=await serve(t);
  const owner=await connect(hostOptions());
  const guest=await connect();
  assert.equal(owner.data.hostId,owner.data.selfId);
  assert.equal(guest.data.players.length,2);
  assert.deepEqual(await owner.foyer('?scope=private:BOX123&capacity=6&theme=esports'),{halls:[]});
  const publicOptions={...channel,scope:'public:stand:arena',requireHost:0};
  const a=await connect(publicOptions),b=await connect(publicOptions);
  assert.equal(a.type,'room');
  assert.equal(await a.send('reserve',{seatId:'B04'}),204);
  assert.deepEqual(await b.foyer(),{halls:[{theme:'esports',capacity:6,online:2,occupied:['B04']}]});
  assert.equal(await a.send('release',{seatId:'B04'}),204);
  assert.equal(await b.send('leave'),204);
  assert.deepEqual(await owner.foyer(),{halls:[{theme:'esports',capacity:6,online:1,occupied:[]}]});
  assert.equal(await a.send('leave'),204);
  assert.deepEqual(await guest.foyer(),{halls:[]});
});


test('same-file readiness counts active members only and discards updates from earlier screenings',options,async t=>{
  const connect=await serve(t);
  const h=await connect(hostOptions()),g=await connect();
  const film={platform:'stand',roomId:localFilmId(831234,22)};
  const report={ready:true,round:1,seq:1};
  assert.equal(await g.send('prepared',report),409);
  assert.equal(await h.send('source',{...film,seq:1}),204);
  const empty=await g.event('room',s=>s.copyStatus);
  assert.deepEqual(empty.copyStatus,{ready:0,round:1});
  assert.equal(await g.send('prepared',{...report,ready:'filename'}),400);
  assert.equal(await g.send('prepared',report),204);
  assert.equal(await g.send('prepared',report),409);
  assert.equal(await h.send('prepared',report),204);
  await g.event('room',s=>s.copyStatus?.ready===2);
  assert.equal(await h.send('source',{...film,seq:2}),204);
  const next=await g.event('room',s=>s.copyStatus?.round===2);
  assert.equal(next.copyStatus.ready,0);
  assert.equal(await g.send('prepared',{...report,seq:2}),409);
  assert.equal(await g.send('prepared',{...report,round:2,seq:3}),204);
  assert.equal(await g.send('leave'),204);
  const alone=await h.event('room',s=>s.copyStatus?.round===2&&s.players.length===1);
  assert.equal(alone.copyStatus.ready,0);
  assert.equal(await h.send('source',{...channel,seq:3}),204);
  assert.equal(await h.send('prepared',{...report,round:2,seq:4}),409);
  assert.equal(await h.send('leave'),204);
});


test('only the host sets speed, late arrivals and the end deadline use the chosen speed',options,async t=>{
  const connect=await serve(t);
  const owner=await connect(hostOptions());
  const guest=await connect();
  const marker=localFilmId(34567890,5480);
  assert.equal(await owner.send('source',{platform:'stand',roomId:marker,seq:1}),204);
  await guest.event('room',s=>s.source?.roomId===marker);
  const base={time:4830,duration:5480,paused:true,rate:1.5,seq:2};
  for(const rate of ['NaN',0,.2,-1,5,''])assert.equal(await owner.send('playback',{...base,rate}),400);
  assert.equal(await guest.send('playback',base),403);
  assert.equal(await owner.send('playback',base),204);
  const frozen=await guest.event('playback');
  assert.equal(frozen.rate,1.5);
  assert.equal(frozen.time,4830);
  assert.equal((await connect()).data.playback.rate,1.5);
  assert.equal(await owner.send('playback',{...base,seq:3,paused:false,rate:2,time:5478.8}),204);
  const start=await guest.event('playback');
  assert.equal(start.rate,2);
  assert.equal(start.paused,false);
  const end=await guest.event('playback',e=>e.paused);
  assert.equal(end.time,5480);
  assert.equal(end.rate,2);
  assert.ok(end.serverTime-start.serverTime>=500&&end.serverTime-start.serverTime<1100);
  assert.ok(end.seq>start.seq);
});


test('live foyer combines public channels without disclosing channel names or private attendees',options,async t=>{
  const connect=await serve(t);
  const host=await connect(hostOptions());
  const lobby=await connect({platform:'stand',roomId:'lobby',scope:'public:stand:lobby',requireHost:0});
  const team=await connect({platform:'twitch',roomId:'onair',scope:'public:twitch:onair',requireHost:0});
  const other=await connect({platform:'youtube',roomId:'0123456789a',scope:'public:youtube:0123456789a',requireHost:0});
  // A six-person room has B04/B05, C04/C05 and D04/D05.
  assert.equal(await lobby.send('reserve',{seatId:'B03'}),400);
  assert.equal(await lobby.send('reserve',{seatId:'B04'}),204);
  assert.equal(await team.send('reserve',{seatId:'B04'}),204);
  assert.equal(await other.send('reserve',{seatId:'B05'}),204);
  assert.deepEqual(await host.foyer('?view=public'),{halls:[{theme:'esports',capacity:6,online:3,occupied:['B04']}]});
  assert.deepEqual(await other.foyer(),{halls:[]});
  for(const p of [lobby,team,other])assert.equal(await p.send('leave'),204);
  assert.deepEqual(await host.foyer('?view=public'),{halls:[]});
});

