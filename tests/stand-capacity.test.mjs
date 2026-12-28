// Run with: node --test tests/stand-capacity.test.mjs
// Real SSE readers and HTTP actions. No public listener, credentials or media.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';

import {createVenueRoomHandler} from '../venue-rooms.mjs';
import {seatsForRoom} from '../dist/venue-layout.mjs';

const token=()=>randomBytes(16).toString('hex');
const reel={platform:'stand',roomId:'arena'};
const all=(items,fn)=>Promise.all(items.map(fn));
const seated=players=>players.filter(p=>p.seated).length;

async function openService(t){
  const handler=createVenueRoomHandler();
  const server=createServer((req,res)=>{
    if(!handler(req,res,new URL(req.url,'http://127.0.0.1')))res.writeHead(404).end();
  });
  const controllers=[];
  t.after(()=>{
    for(const c of controllers)c.abort();
    server.close();
    server.closeAllConnections();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/arena-room/';

  // Consume individual packets, including packets coalesced in one TCP read.
  async function connect(hall,host=false){
    const {theme,capacity,scope,privateRoom}=hall;
    const params={theme,capacity,scope,session:token()};
    if(privateRoom)params.requireHost=1;
    if(host)params.hostKey=token();
    if(!privateRoom||host)Object.assign(params,reel);
    const ctl=new AbortController();
    controllers.push(ctl);
    const response=await fetch(base+'events?'+new URLSearchParams(params),{signal:ctl.signal});
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/^text\/event-stream/);
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer='';
    async function packet(){
      for(;;){
        const at=buffer.indexOf('\n\n');
        if(at<0){
          const {value,done}=await reader.read();
          if(done){assert.equal(buffer,'');return null;}
          buffer+=value;
          continue;
        }
        const [event,line]=buffer.slice(0,at).split('\n');
        buffer=buffer.slice(at+2);
        if(event.startsWith(':'))continue;
        assert.match(event,/^event: /);
        assert.match(line,/^data: /);
        return {type:event.slice(7),data:JSON.parse(line.slice(6))};
      }
    }
    const first=await packet();
    if(first.type!=='room'){
      assert.deepEqual(first.data,{theme,capacity});
      assert.equal(await packet(),null);
      return {type:first.type};
    }
    const id=first.data.selfId;
    const address={theme,capacity,scope,session:params.session,selfId:id};
    const checkRoom=({players,selfId,...state})=>{
      assert.equal(selfId,id);
      assert.equal(state.scope,scope);
      assert.equal(state.theme,theme);
      assert.equal(state.capacity,capacity);
      assert.ok(players.length<=capacity && players.some(v=>v.id===id));
      assert.equal(new Set(players.map(v=>v.id)).size,players.length);
      const seats=players.map(v=>v.seatId).filter(Boolean);
      assert.equal(new Set(seats).size,seats.length,'duplicate chair assignment');
      for(const p of players){
        if(!p.seatId){assert.equal(p.seated,false);continue;}
        const seat=hall.layout.get(p.seatId);
        assert.ok(seat);
        if(p.seated){
          assert.equal(p.position.x,seat.approachX);
          assert.equal(p.position.z,seat.approachZ);
        }
      }
      if(privateRoom){
        assert.equal(state.invitation,'active');
        assert.deepEqual(state.source,reel);
        assert.equal(state.hostId,host?id:hall.owner.id);
      }else{
        assert.equal(state.hostId,undefined);
        assert.equal(state.playback,null);
      }
    };
    checkRoom(first.data);
    async function next(type,accept=()=>true){
      for(;;){
        const e=await packet();
        if(!e){
          assert.equal(type,null,'premature close waiting for '+type);
          return;
        }
        if(e.type==='room')checkRoom(e.data);
        if(type===e.type&&accept(e.data))return e.data;
        // No unrelated room may inject a clock, reaction or terminal event.
        assert.ok(['room','move','fan'].includes(e.type),'unexpected '+e.type+' while waiting for '+type);
      }
    }
    async function post(action,args={},expected=204){
      const q=new URLSearchParams({...address,action,...args});
      const r=await fetch(base+'action?'+q,{method:'POST'});
      const allowed=Array.isArray(expected)?expected:[expected];
      assert.ok(allowed.includes(r.status),scope+' '+capacity+' '+action+': '+r.status);
      return r.status;
    }
    return {id,type:first.type,initial:first.data,next,post};
  }

  async function foyer(halls){
    const r=await fetch(base+'foyer');
    assert.equal(r.status,200);
    assert.equal(r.headers.get('cache-control'),'no-store');
    const expected=halls.filter(h=>!h.privateRoom&&h.users.length).map(h=>({
      theme:h.theme,capacity:h.capacity,online:h.users.length,
      occupied:h.users.filter(u=>u.seat).map(u=>u.seat.label).sort(),
    }));
    // Exact keys only: private invitation codes, names and IDs do not belong here.
    assert.deepEqual(await r.json(),{halls:expected});
  }
  return {connect,foyer};
}

async function settle(u){
  const seatId=u.seat.label;
  await u.post('move',{x:u.seat.approachX,z:u.seat.approachZ,yaw:0,seq:1});
  await u.post('sit',{seatId});
}

async function consensus(hall,accept){
  const expected=hall.users.map(u=>[u.id,u.seat?.label??null]).sort();
  await all(hall.users,async u=>{
    const state=await u.next('room',s=>accept(s.players));
    assert.deepEqual(state.players.map(v=>[v.id,v.seatId]).sort(),expected);
    if(hall.clock){
      assert.equal(state.playback.seq,hall.clock.seq);
      assert.equal(state.playback.time,hall.clock.time);
      assert.equal(state.playback.paused,true);
    }
  });
}

async function syncReel(hall){
  const {users,capacity}=hall;
  const stamp={duration:22,time:capacity+.5,paused:true,seq:1};
  await users.at(-1).post('playback',stamp,403);
  if(!hall.privateRoom)return;
  await hall.owner.post('playback',{...stamp,paused:false,time:stamp.duration});
  const live=await all(users,u=>u.next('playback'));
  for(const sample of live){
    assert.deepEqual(sample,live[0]);
    assert.equal(sample.paused,false);
    assert.equal(sample.loop,true);
    assert.ok(sample.time>=0&&sample.time<stamp.duration);
  }
  await hall.owner.post('playback',{...stamp,seq:2});
  await hall.owner.post('playback',stamp,409);
  const held=await all(users,u=>u.next('playback'));
  hall.clock=held[0];
  assert.equal(hall.clock.time,stamp.time);
  assert.equal(hall.clock.paused,true);
  assert.ok(hall.clock.seq>live[0].seq);
  for(const sample of held)assert.deepEqual(sample,hall.clock);
}

for(const theme of ['esports','football','basketball']){
  test(theme+' | 44 concurrent viewers across public and private 6/16-seat halls',
    {timeout:25000},async t=>{
    const {connect,foyer}=await openService(t);
    const halls=[false,true].flatMap(privateRoom=>[6,16].map(capacity=>({
      theme,capacity,privateRoom,users:[],
      scope:privateRoom?'private:BOX'+capacity:'public:stand:arena',
      layout:new Map(seatsForRoom(capacity).map(s=>[s.label,s])),
    })));
    const batch=fn=>all(halls,fn);
    await foyer(halls);
    await batch(async h=>{
      const leader=await connect(h,h.privateRoom);
      if(h.privateRoom)h.owner=leader;
      h.users=[leader,...await all(Array.from({length:h.capacity-1}),()=>connect(h))];
      assert.ok(h.users.every(u=>u.type==='room'));
    });
    assert.equal(new Set(halls.flatMap(h=>h.users.map(u=>u.id))).size,44);
    await foyer(halls);

    // The same physical label is contested simultaneously in all four rooms.
    await batch(async h=>{
      const seat=h.layout.get('B04');
      const results=await all(h.users,u=>u.post('reserve',{seatId:seat.label},[204,409]));
      assert.equal(results.filter(status=>status===204).length,1);
      assert.equal(results.filter(status=>status===409).length,h.capacity-1);
      const winner=h.users[results.indexOf(204)];
      winner.seat=seat;
      await consensus(h,v=>v.some(p=>p.seatId===seat.label));
      // A reservation cannot complete before the player reaches the chair.
      await winner.post('sit',{seatId:seat.label},409);
    });
    await foyer(halls);
    await batch(async h=>{
      const spare=[...h.layout.values()].filter(s=>s.label!=='B04');
      await all(h.users.filter(u=>!u.seat),async(u,i)=>{
        u.seat=spare[i];
        await u.post('reserve',{seatId:u.seat.label});
      });
      await all(h.users,settle);
      await consensus(h,v=>seated(v)===h.capacity);
      assert.equal((await connect(h)).type,'full');
      const first=h.users[0];
      await first.post('reaction',{type:'cheer'});
      await all(h.users,async u=>assert.deepEqual(await u.next('reaction'),{id:first.id,type:'cheer'}));
      await syncReel(h);
    });
    await foyer(halls);

    // Standing frees the chair, not a connection. Only leaving admits a substitute.
    await batch(async h=>{
      const u=h.users.at(-1);
      h.free=u.seat;
      await u.post('release',{seatId:h.free.label});
      u.seat=null;
      await consensus(h,v=>seated(v)===h.capacity-1);
      assert.equal((await connect(h)).type,'full');
    });
    await foyer(halls);
    await batch(async h=>{
      const old=h.users.pop();
      await old.post('leave');
      await old.next(null);
      await consensus(h,v=>v.length===h.capacity-1);
    });
    await foyer(halls);
    await batch(async h=>{
      const candidates=await Promise.all([connect(h),connect(h)]);
      assert.deepEqual(candidates.map(c=>c.type).sort(),['full','room']);
      const admitted=candidates.find(c=>c.type==='room');
      if(h.privateRoom){
        assert.equal(admitted.initial.playback.time,h.clock.time);
        assert.equal(admitted.initial.playback.seq,h.clock.seq);
        assert.equal(admitted.initial.playback.paused,true);
      }
      h.users.push(admitted);
      admitted.seat=h.free;
      await admitted.post('reserve',{seatId:h.free.label});
      await settle(admitted);
      await consensus(h,v=>seated(v)===h.capacity);
    });
    await foyer(halls);

    // End each genuine invitation normally, then check every reader reaches EOF.
    await all(halls.filter(h=>h.privateRoom),async h=>{
      await h.owner.post('leave');
      await all(h.users,async u=>{
        if(u!==h.owner)assert.deepEqual(await u.next('ended'),{});
        await u.next(null);
      });
      assert.equal((await connect(h)).type,'missing');
      h.users=[];
    });
    await foyer(halls);
    await all(halls.filter(h=>!h.privateRoom),async h=>{
      await all(h.users,async u=>{await u.post('leave');await u.next(null);});
      h.users=[];
    });
    await foyer(halls);
    t.diagnostic('44 seated, 4 winners + 40 reservation conflicts, 12 full notices, 4 substitutes, 20 guest terminations');
  });
}

