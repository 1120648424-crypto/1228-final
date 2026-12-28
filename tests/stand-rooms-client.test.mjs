import assert from 'node:assert/strict';
import test from 'node:test';
import {createVenueRoom,standPosition} from '../dist/venue-room.js';

const source={platform:'stand',roomId:'arena'};
const invitation={theme:'football',capacity:6,scope:'private:FA1234',requireHost:true};
const clock={time:12.75,duration:13.25,paused:false,serverTime:1,seq:8};

function setup(t,{available=true}={}){
  const states=[],events=[],requests=[],streams=[];
  const original=globalThis.EventSource;
  t.mock.timers.enable({apis:['setTimeout']});
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(options.method==='POST'){
      requests.push({fields:Object.fromEntries(new URL(url).searchParams),options});
      return {status:204};
    }
    return {ok:available,headers:new Headers({'X-Venue-Rooms':'1'})};
  });
  globalThis.EventSource=class extends EventTarget{
    constructor(url){super();this.url=new URL(url);streams.push(this);}
    close(){this.readyState=2;}
    emit(name,data={}){this.dispatchEvent(new MessageEvent(name,{data:JSON.stringify(data)}));}
    fail(){this.close();this.onerror();}
  };
  const client=createVenueRoom({update:s=>states.push(s),receive:(type,data)=>events.push({type,data})});
  t.after(()=>{
    client.leave();
    if(original)globalThis.EventSource=original;
    else delete globalThis.EventSource;
  });
  return {client,states,events,requests,streams};
}

test('sample interpolation uses elapsed local time, respects pause and wraps at the measured end',()=>{
  const playing={...clock,receivedAt:1200};
  assert.equal(standPosition(playing,1000),12.75);
  assert.equal(standPosition(playing,1700),0);
  assert.equal(standPosition(playing,15950),1);
  assert.equal(standPosition({...playing,paused:true},16000),12.75);
  assert.equal(standPosition(null),0);
  assert.equal(standPosition({...playing,duration:0}),0);
});

test('strict guest uses the authoritative hall and ignores stale or unrelated screen samples',async t=>{
  const {client,states,events,streams,requests}=setup(t);
  await client.join(invitation);
  const first=streams[0];
  assert.equal(first.url.searchParams.get('requireHost'),'1');
  const snapshot={theme:'basketball',capacity:16,hostId:'owner',selfId:'guest',source,playback:clock};
  first.emit('room',snapshot);
  const joined=states.at(-1);
  assert.equal(joined.status,'joined');
  assert.equal(joined.capacity,16);
  assert.ok(Number.isFinite(joined.playback.receivedAt));
  await client.action('reserve',{seatId:'B04'});
  assert.equal(requests[0].fields.theme,'basketball');
  assert.equal(requests[0].fields.capacity,'16');
  first.emit('playback',{...clock,seq:9,time:2});
  first.emit('playback',{...clock,seq:8});
  assert.deepEqual(events.map(e=>e.type),['playback']);
  assert.equal(events[0].data.time,2);
  assert.ok(Number.isFinite(events[0].data.receivedAt));
  first.emit('room',{...snapshot,source:{platform:'huya',roomId:'111'},playback:null});
  first.emit('playback',{...clock,seq:10});
  assert.equal(events.length,1);
  first.fail();
  assert.equal(states.at(-1).status,'connecting');
  assert.equal(states.at(-1).theme,'basketball');
  assert.equal(states.at(-1).capacity,16);
  t.mock.timers.tick(1000);
  const second=streams[1];
  assert.equal(second.url.searchParams.get('session'),first.url.searchParams.get('session'));
  second.emit('room',snapshot);
  first.emit('ended');
  first.emit('playback',{...clock,seq:10});
  assert.equal(states.at(-1).status,'joined');
  assert.equal(events.length,1);
  second.emit('ended');
  assert.equal(states.at(-1).status,'ended');
  assert.equal(await client.action('chat',{message:'hello'}),503);
  client.leave();
  assert.equal(requests.length,1);
});

test('host shares one sequence across commands and sends exactly one explicit exit for the active membership',async t=>{
  const {client,events,requests,streams}=setup(t);
  await client.join({...invitation,...source,hostKey:'a'.repeat(32)});
  streams[0].emit('room',{hostId:'a',selfId:'a',source});
  assert.equal(await client.action('playback',{...clock,seq:0}),204);
  assert.equal(await client.action('source',{...source,seq:0}),204);
  streams[0].emit('playback',clock);
  assert.equal(events.length,1);
  streams[0].fail();
  client.leave();
  client.leave();
  t.mock.timers.tick(20000);
  assert.equal(streams.length,1);
  assert.deepEqual(requests.map(r=>r.fields.action),['playback','source','leave']);
  assert.deepEqual(requests.map(r=>r.fields.seq),['1','2',undefined]);
  assert.ok(requests.every(r=>r.fields.selfId==='a'&&r.fields.session===streams[0].url.searchParams.get('session')));
  assert.ok(requests.every(r=>!r.fields.hostKey));
  assert.equal(requests.at(-1).options.keepalive,true);
});

test('strict missing, conflict, full, ended and offline are terminal, never local preview',async t=>{
  const {client,states,streams}=setup(t);
  for(const reason of ['missing','conflict','full','ended','offline']){
    await client.join(invitation);
    const stream=streams.at(-1);
    stream.emit(reason);
    stream.fail();
    stream.emit('room',{selfId:'late'});
    t.mock.timers.tick(30000);
    assert.equal(states.at(-1).status,reason);
    assert.equal(streams.at(-1),stream);
    assert.equal(await client.action('playback',clock),503);
  }
  await client.join(invitation);
  t.mock.timers.tick(12000);
  assert.equal(states.at(-1).status,'offline');
  assert.equal(streams.at(-1).readyState,2);
  await client.join(invitation);
  for(let i=0;i<5;i++){
    streams.at(-1).fail();
    t.mock.timers.tick(2500);
  }
  assert.equal(states.at(-1).status,'offline');
  assert.ok(!states.some(s=>s.status==='local'));
});

test('static deployment preserves public viewing and does not simulate a private room',async t=>{
  const {client,states,streams}=setup(t,{available:false});
  await client.join(invitation);
  assert.equal(states.at(-1).status,'offline');
  await client.join({...invitation,scope:'public:stand:arena',...source});
  assert.equal(states.at(-1).status,'local');
  assert.equal(await client.action('reserve',{seatId:'B04'}),204);
  assert.equal(await client.action('playback',clock),503);
  assert.equal(streams.length,0);
});

test('a silent stream retries with the original invitation ID and ignores stale heartbeats',async t=>{
  const {client,states,streams,requests}=setup(t);
  await client.join(invitation);
  const first=streams[0];
  assert.equal(first.url.searchParams.get('pulse'),'1');
  first.emit('room',{hostId:'owner',selfId:'visitor',invitationId:'session-one',source});
  t.mock.timers.tick(15000);
  first.emit('pulse');
  assert.equal(requests.at(-1).fields.action,'pulse');
  t.mock.timers.tick(39999);
  assert.equal(states.at(-1).status,'joined');
  t.mock.timers.tick(1);
  assert.equal(states.at(-1).status,'connecting');
  assert.equal(first.readyState,2);
  t.mock.timers.tick(500);
  assert.equal(streams[1].url.searchParams.get('invitationId'),'session-one');
  first.emit('pulse');
  assert.equal(requests.length,1);
  streams[1].emit('ended');
  assert.equal(states.at(-1).status,'ended');
});

test('a local copy stops at its measured end and never puts file details in the transport',async t=>{
  const sample={...clock,duration:8901,time:8900.8,loop:false,receivedAt:10};
  assert.equal(standPosition(sample,1100),8901);
  assert.equal(standPosition(sample,15000000),8901);
  assert.equal(standPosition({...sample,paused:true},1100),8900.8);
  const {client,requests,streams,states}=setup(t);
  const marker={platform:'stand',roomId:'local-25000000001-8901000'};
  const owner={...invitation,...source,hostKey:'c'.repeat(32)};
  await client.join({...owner,...marker});
  assert.equal(states.at(-1).status,'missing');
  assert.equal(streams.length,0);
  await client.join(owner);
  streams[0].emit('room',{hostId:'owner',selfId:'owner',source});
  const accidental={filename:'private.mp4',path:'/local/private.mp4',file:{toString(){throw Error('no serialization')}}};
  assert.equal(await client.action('source',{platform:'stand',roomId:'local-private.mp4'}),400);
  assert.equal(await client.action('source',{...marker,...accidental}),204);
  assert.equal(await client.action('playback',{...sample,...accidental}),204);
  assert.equal(requests.length,2);
  const common=['theme','capacity','scope','session','selfId','action','seq'];
  assert.deepEqual(Object.keys(requests[0].fields).sort(),[...common,'platform','roomId'].sort());
  assert.deepEqual(Object.keys(requests[1].fields).sort(),[...common,'time','duration','paused'].sort());
  assert.ok(requests.every(r=>r.options.body===undefined&&!JSON.stringify(r.fields).includes('private.mp4')));
});
