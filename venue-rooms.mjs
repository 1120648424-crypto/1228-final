import {validRate} from './dist/film-time.mjs';
import {teams} from './dist/team-kits.mjs';
import {localFilmId, localFilmInfo, normalizeLiveRoom, validPublicSource} from './dist/room-entry.mjs';
import {wornGear} from './dist/fan-gear.mjs';
import {createFanHub,fanReaction} from './fan-room.mjs';
import {advanceFight,nextFightEvent,createMiniGame,gameSnapshot,applyMiniGame,removeFighter} from './dist/minigame-rules.mjs';
import {courtAction,leaveCourt} from './court-session.mjs';
import {avatarOptions} from './dist/avatar-options.mjs';
import {randomUUID} from 'node:crypto';
import {isAtSeatApproach, isWalkable, ROOM_CAPACITIES, seatsForRoom} from './dist/venue-layout.mjs';
import {DEFAULT_THEME, VENUE_THEMES} from './dist/venue-themes.mjs';

import {reactionTypes} from './dist/reaction-types.mjs';

function sendEvent(response, event, data) {
  if(response.destroyed||response.writableEnded)return;
  if(event==='room')response.pendingPositions?.clear();
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function openStream(response) {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
}

function appearanceFrom(params) {
  const team = params.get('team');
  const jersey = params.get('jersey');
  return {
    ...avatarOptions(Object.fromEntries(params)),
    ...wornGear(params),
    gender:params.get('gender')==='female'?'female':'male',
    hair:['none','buzz','short','long','spiky'].includes(params.get('hair'))?params.get('hair'):'short',
    hairColor:/^#[\da-f]{6}$/i.test(params.get('hairColor')||'')?params.get('hairColor'):'#1a1a1a',
    hat:['none','cap','beanie','bucket'].includes(params.get('hat'))?params.get('hat'):'none',
    backName:(params.get('backName')||'').slice(0,8),
    faction: params.get('faction') === 't' ? 't' : 'ct',
    team: Object.hasOwn(teams,team) || /^[a-z\d .-]{1,40}$/i.test(team || '') ? team : '自由配色',
    jersey: /^#[\da-f]{6}$/i.test(jersey || '') ? jersey : '#ff8038',
  };
}

// Encode once per room. A slow connection needs the latest position, not a
// backlog of stale frames. Reliable events keep their normal delivery order.
function broadcast(room, event, data) {
  const packet='event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n';
  for (const {response} of room.members.values()){
    if(response.destroyed||response.writableEnded)continue;
    if(event==='move'&&response.writableNeedDrain){
      if(!response.pendingPositions){
        const latest=response.pendingPositions=new Map();
        response.once('drain',()=>{
          response.pendingPositions=null;
          if(latest.size&&!response.destroyed&&!response.writableEnded)response.write([...latest.values()].join(''));
        });
      }
      response.pendingPositions.set(data.id,packet);
    }else response.write(packet);
  }
}

// Voice notes travel only on the current room stream. No recording in URLs or history.
const voiceFormats = new Map([
  ['audio/webm', b => b.readUInt32BE(0) === 0x1a45dfa3],
  ['audio/ogg', b => b.toString('ascii',0,4) === 'OggS'],
  ['audio/mp4', b => b.toString('ascii',4,8) === 'ftyp'],
  ['audio/wav', b => b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WAVE'],
]);
async function postVoice(request,response,room,session,member,label) {
  const mime = request.headers['content-type']?.split(';')[0].toLowerCase();
  const valid = voiceFormats.get(mime);
  const reject = status => {request.resume();response.writeHead(status).end();};
  const limit = 256 * 1024;
  if (!valid) return reject(415);
  if (+request.headers['content-length'] > limit) return reject(413);
  if (member.recording || Date.now() < member.nextNote) return reject(429);
  member.recording = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > limit) return reject(413);
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (size < 48 || !valid(bytes)) return reject(400);
    if (room.members.get(session) !== member) return reject(403);
    member.nextNote = Date.now() + 1200;
    broadcast(room,'voiceNote',{
      id:member.player.id,name:member.fan?.name||member.player.name,
      message:['我 Chovy','Niceee！','我的欢呼','我的加油声'].includes(label) ? label : '语音消息',
      audio:'data:'+mime+';base64,'+bytes.toString('base64')
    });
    response.writeHead(204).end();
  } catch {
    if (!response.headersSent) response.writeHead(400).end();
  } finally {
    member.recording = false;
  }
}

// Activities share spectators and their seats, but each has its own clock and scores.
function activity(room,kind){
  room.activities??={};
  return room.activities[kind]??=createMiniGame();
}
function snapshot(room,kind){
  return {...gameSnapshot(activity(room,kind)),activity:kind};
}
function scheduleFight(room) {
  clearTimeout(room.fightTimer);
  const game=room.activities?.esports;
  if(!game)return;
  const due=nextFightEvent(game);
  if(!Number.isFinite(due))return;
  room.fightTimer=setTimeout(()=>{
    advanceFight(game);
    broadcast(room,'game',snapshot(room,'esports'));
    scheduleFight(room);
  },Math.max(1,due-Date.now()));
  room.fightTimer.unref();
}

function sourceFrom(params) {
  const platform=params.get('platform'), roomId=params.get('roomId');
  return roomId && normalizeLiveRoom(platform,roomId)===roomId ? {platform,roomId} : null;
}

// Only an actual media command changes the anchor. Seat updates, late joins
// and periodic resyncs sample that same clock, including across loop points.
function sampleClock(room) {
  const clock=room.playback;
  if(!clock)return null;
  const {duration,loop,seq,rate=1}=clock;
  const progress=clock.time+(clock.paused?0:(performance.now()-clock.at)*rate/1000);
  const paused=clock.paused||(!loop&&progress>=duration);
  const time=loop&&!paused ? progress%duration : Math.min(progress,duration);
  return {time,duration,paused,loop,seq,rate,serverTime:Date.now()};
}

// Local copies stop at their own end, including if the host tab is asleep.
// One deadline covers both the 5-second resync and the final partial interval.
function syncClock(room,clock) {
  if(room.playback!==clock)return;
  const sample=sampleClock(room);
  if(sample.paused&&!clock.paused){
    clock.time=clock.duration;
    clock.paused=true;
    clock.seq=sample.seq=++room.clockSeq;
  }
  if(clock.loop||(!room.share&&!room.cast))broadcast(room,'playback',sample);
  if(sample.paused)return;
  const delay=clock.loop?5:Math.min(5,(clock.duration-sample.time)/sample.rate);
  room.syncTimer=setTimeout(()=>syncClock(room,clock),Math.max(1,Math.ceil(delay*1000)));
  room.syncTimer.unref();
}

function changeSource(room,source,reselect=false) {
  if(!reselect&&source && source.platform===room.source?.platform && source.roomId===room.source.roomId)return;
  if(source?.platform==='stand'&&localFilmInfo(source.roomId))room.copyRound=(room.copyRound||0)+1;
  for(const member of room.members.values())member.prepared=false;
  room.source=source;
  room.playback=null;
  clearTimeout(room.syncTimer);
}

function controlScreen(room,member,params) {
  if(member.player.id!==room.hostId || params.get('selfId')!==member.player.id)return 403;
  // Share ordering between seeks and source switches. A delayed seek from a
  // previous visit to the built-in channel must not overwrite the current one.
  const seq=Number(params.get('seq'));
  if(!Number.isSafeInteger(seq)||seq<=0)return 400;
  if(seq<=(member.controlSeq||0))return 409;
  if(params.get('action')==='source'){
    const roomId=params.get('roomId');
    const local=params.get('platform')==='stand'&&localFilmInfo(roomId);
    if(local&&(!member.strict||!room.hostKey||!room.scope.startsWith('private:')))return 403;
    if(local&&(room.share||room.cast))return 409;
    const source=local?{platform:'stand',roomId}:sourceFrom(params);
    if(!source)return 400;
    member.controlSeq=seq;
    changeSource(room,source,!!local);
    publishSeats(room);
  }else{
    if(room.source?.platform!=='stand')return 409;
    const duration=Number(params.get('duration')), time=Number(params.get('time')), paused=params.get('paused');
    const rate=Number(params.get('rate')??1);
    if(!validRate(rate))return 400;
    if(!Number.isFinite(duration)||duration<=0||duration>604800||!params.get('time')?.trim()||
       !Number.isFinite(time)||time<0||time>duration||!['true','false'].includes(paused))return 400;
    const loop=room.source.roomId==='arena';
    if(!loop){
      const film=localFilmInfo(room.source.roomId);
      if(room.share||room.cast||!film||localFilmId(film.bytes,duration)!==room.source.roomId)return 409;
    }
    member.controlSeq=seq;
    room.clockSeq=(room.clockSeq||0)+1;
    room.playback={duration,time,loop,rate,paused:paused==='true'||(!loop&&time===duration),seq:room.clockSeq,at:performance.now()};
    clearTimeout(room.syncTimer);
    syncClock(room,room.playback);
  }
  return 204;
}

function publishSeats(room) {
  const players = Array.from(room.members.values(), member => member.player);
  if(!players.length)return;
  const games=Object.fromEntries(Object.keys(VENUE_THEMES).map(kind=>[kind,snapshot(room,kind)]));
  const invitation=room.scope.startsWith('private:')?
    (room.reconnect?'reconnecting':room.hostId?'active':room.hostId===null?'ended':'waiting'):undefined;
  const copyStatus=room.source?.platform==='stand'&&localFilmInfo(room.source.roomId)?
    {round:room.copyRound,ready:[...room.members.values()].filter(m=>m.prepared).length}:undefined;
  const playback=room.playback?.loop===false&&(room.share||room.cast)?null:sampleClock(room);
  for (const {response, player} of room.members.values()) {
    sendEvent(response, 'room', {theme: room.theme, capacity: room.capacity, scope:room.scope, hostId:room.hostId, source:room.source, invitation, invitationId:room.invitationId, playback, copyStatus, games, game:games[room.theme], selfId: player.id, players});
  }
}

function refuse(response,reason,room) {
  openStream(response);
  sendEvent(response,reason,{theme:room.theme,capacity:room.capacity});
  response.end();
}

function join(room, session, response,{host,strict,pulse},disconnect) {
  const existing = room.members.get(session);
  const limit=room.capacity-(room.reconnect&&!host?1:0);
  if (!existing && room.members.size >= limit) {
    return refuse(response,'full',room);
  }

  openStream(response);
  const numbersInUse = new Set(Array.from(room.members.values(), ({number}) => number));
  const number = Array.from({length: room.capacity}, (_, i) => i + 1)
    .find(value => !numbersInUse.has(value));
  const member = existing ?? {
    number,
    player: {id: randomUUID(), name: `观众 ${number}`, seatId: null, seated: false, appearance: null, position: null},
    lastReaction: 0,
  };
  if(host){
    const resumed=existing&&existing.player.id===room.hostId || room.reconnect?.session===session;
    clearTimeout(room.reconnect?.timer);
    room.reconnect=null;
    room.hostKey=host.key;
    room.invitationId??=randomUUID();
    room.hostId=member.player.id;
    if(!resumed){
      changeSource(room,host.source);
      room.share=null;room.cast=null;
    }
  }
  const previous=member.response;
  member.strict=strict;
  member.response = response;
  room.members.set(session, member);
  previous?.end();

  // A vanished Wi-Fi device can leave its TCP socket half open. New private
  // clients acknowledge heartbeats, older viewers only expect SSE comments.
  member.missed=0;
  const heartbeat = setInterval(() => {
    if(room.members.get(session)?.response!==response)return;
    if(!pulse)return response.write(': heartbeat\n\n');
    if(member.missed>=3)return disconnect(room,session);
    member.missed++;
    sendEvent(response,'pulse',{});
  },15000);
  heartbeat.unref();
  response.on('close', () => {
    clearInterval(heartbeat);
    if (room.members.get(session)?.response !== response) return;
    disconnect(room,session);
  });
  publishSeats(room);
}

function applyAction(room, member, params) {
  const {player} = member;
  const seatId = params.get('seatId');

  switch (params.get('action')) {
    case 'pulse': return 204;
    case 'prepared': {
      if(!member.strict||params.get('selfId')!==player.id||!room.scope.startsWith('private:'))return 403;
      if(room.source?.platform!=='stand'||!localFilmInfo(room.source.roomId)||
         Number(params.get('round'))!==room.copyRound)return 409;
      const value=params.get('ready'),seq=Number(params.get('seq'));
      if(!['true','false'].includes(value)||!Number.isSafeInteger(seq)||seq<=0)return 400;
      if(seq<=(member.readySeq||0))return 409;
      member.readySeq=seq;
      const ready=value==='true';
      if(ready===member.prepared)return 204;
      member.prepared=ready;
      break;
    }
    case 'playback':
    case 'source':return controlScreen(room,member,params);
    case 'court': return courtAction(room,member,params);
    case 'reserve':
      if (!room.seats.some(seat => seat.label === seatId)) return 400;
      if (Array.from(room.members.values()).some(other => other !== member && other.player.seatId === seatId)) {
        return 409;
      }
      if (player.seatId === seatId) return 204;
      player.seatId = seatId;
      player.seated = false;
      // A cancelled walk or a dropped release must not reserve an empty seat forever.
      clearTimeout(member.reserveTimer);
      member.reserveTimer=setTimeout(()=>{
        if(!player.seated&&player.seatId===seatId){
          player.seatId=null;
          publishSeats(room);
        }
      },45000);
      member.reserveTimer.unref();
      break;
    case 'sit': {
      if (!seatId || player.seatId !== seatId) return 409;
      const seat = room.seats.find(position => position.label === seatId);
      if (!player.position || !isAtSeatApproach(player.position.x, player.position.z, seat.index, room.seats)) return 409;
      player.position = {
        x: seat.approachX,
        z: seat.approachZ,
        yaw: player.position.yaw,
      };
      player.seated = true;
      clearTimeout(member.reserveTimer);
      break;
    }
    case 'release':
      if (seatId !== player.seatId) return 204;
      clearTimeout(member.reserveTimer);
      player.seatId = null;
      player.seated = false;
      break;
    case 'appear':
      player.appearance = appearanceFrom(params);
      break;
    case 'move': {
      if (player.seated) return 204;
      const x = Number.parseFloat(params.get('x'));
      const z = Number.parseFloat(params.get('z'));
      const yaw = Number.parseFloat(params.get('yaw'));
      if (!isWalkable(x, z, room.seats, room.theme) || !Number.isFinite(yaw)) return 400;
      const seq=Number(params.get('seq'));
      if(Number.isSafeInteger(seq)&&seq>0){
        if(seq<=(member.moveSeq||0))return 204;
        member.moveSeq=seq;
      }
      player.position = {x, z, yaw};
      broadcast(room, 'move', {id: player.id, position: player.position});
      return 204;
    }
    case 'chat': {
      const message = (params.get('message') || '').trim().slice(0, 120);
      if (message) broadcast(room, 'chat', {id: player.id, name: member.fan?.name||player.name, message, voice: params.get('voice') === '1' ? '1' : '0'});
      return 204;
    }
    case 'game': {
      const kind=params.get('activity')??room.theme;
      if(!Object.hasOwn(VENUE_THEMES,kind))return 400;
      const game=activity(room,kind),before=game.seq;
      const status=applyMiniGame(game,player,kind,params.get('command'),Object.fromEntries(params));
      if(status===204||game.seq!==before){
        broadcast(room,'game',snapshot(room,kind));
        if(kind==='esports')scheduleFight(room);
      }
      return status;
    }
    case 'reaction': {
      const type = params.get('type');
      if (!reactionTypes.has(type)) return 400;
      const now = Date.now();
      if (now - member.lastReaction >= 300) {
        member.lastReaction = now;
        fanReaction(room,member);
        broadcast(room, 'reaction', {id: player.id, type});
      }
      return 204;
    }
    default:
      return 400;
  }

  publishSeats(room);
  return 204;
}

export function createVenueRoomHandler() {
  const hub=createFanHub();
  const rooms = new Map(), hosted=new Map();

  function removeMember(room,session) {
    const member=room.members.get(session);
    room.members.delete(session);
    clearTimeout(member.reserveTimer);
    if(!member.response.destroyed&&!member.response.writableEnded)member.response.end();
    leaveCourt(room,member);
    hub.leave(room,member);
    for(const game of Object.values(room.activities||{})){
      removeFighter(game,member.player.id);
      delete game.scores[member.player.id];
    }
  }

  function refresh(room) {
    if(!room.members.size){
      room.activities={};
      if(!room.reconnect){
        clearTimeout(room.syncTimer);
        if(rooms.get(room.key)===room)rooms.delete(room.key);
        if(hosted.get(room.scope)===room)hosted.delete(room.scope);
      }
    }
    scheduleFight(room);
    publishSeats(room);
  }

  function finishHosting(room) {
    clearTimeout(room.reconnect?.timer);
    room.reconnect=null;
    room.hostId=null;
    room.invitationId=undefined;
    changeSource(room,null);
    // Legacy guest-only lobbies stay open for their original social features.
    // A confirmed invitation ends with the host instead of becoming a solo hall.
    for(const [session,member] of room.members){
      if(!member.strict)continue;
      sendEvent(member.response,'ended',{});
      removeMember(room,session);
    }
    refresh(room);
  }

  function disconnect(room,session,explicit=false) {
    const member=room.members.get(session);
    const host=room.hostId===member.player.id;
    if(host)room.cast=room.share=null;
    removeMember(room,session);
    if(host){
      if(explicit||!member.strict)return finishHosting(room);
      // Release the seat, player and all activities immediately. Only the
      // authority to resume the original screen survives a short network gap.
      const timer=setTimeout(()=>finishHosting(room),7000);
      timer.unref();
      room.reconnect={session,id:member.player.id,timer};
    }
    refresh(room);
  }

  return function handleVenueRoom(request, response, url) {
    if (!url.pathname.startsWith('/arena-room/')) return false;

    const {searchParams} = url;
    const theme = searchParams.get('theme') ?? DEFAULT_THEME;
    const capacity=Number(searchParams.get('capacity'));
    const scope=searchParams.get('scope')||'default';
    const valid=Object.hasOwn(VENUE_THEMES,theme)&&ROOM_CAPACITIES.includes(capacity)&&/^[\w:.-]{1,100}$/.test(scope);
    const key=`${scope}:${theme}:${capacity}`;
    const session = searchParams.get('session');
    const origin = request.headers.origin;
    const sameOrigin = !origin || ['http://', 'https://'].some(scheme => origin === scheme + request.headers.host);
    const room=rooms.get(key);
    let status = 404;

    if (!sameOrigin) {
      status = 403;
    } else if (url.pathname==='/arena-room/foyer' && request.method==='GET') {
      // A read-only board, not a spectator stream. Never look up a private room,
      // user profile, name, presence ID or source supplied by the caller.
      const halls=[];
      if(searchParams.get('view')==='public'){
        // Each platform channel has its own public seating. Show the total
        // across channels per decor, never the viewers' selected channels.
        const stats=new Map();
        for(const hall of rooms.values()){
          if(!hall.scope.startsWith('public:')||!hall.members.size)continue;
          const {theme,capacity}=hall,id=theme+':'+capacity;
          if(!stats.has(id))stats.set(id,{theme,capacity,online:0,occupied:[]});
          const group=stats.get(id);
          group.online+=hall.members.size;
          if(hall.scope==='public:stand:lobby'){
            for(const {player} of hall.members.values())if(player.seatId)group.occupied.push(player.seatId);
            group.occupied.sort();
          }
        }
        halls.push(...stats.values());
      }else for(const theme of Object.keys(VENUE_THEMES))for(const capacity of ROOM_CAPACITIES){
        const hall=rooms.get('public:stand:arena:'+theme+':'+capacity);
        if(!hall?.members.size)continue;
        const occupied=[];
        for(const {player} of hall.members.values())if(player.seatId)occupied.push(player.seatId);
        halls.push({theme,capacity,online:hall.members.size,occupied:occupied.sort()});
      }
      response.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      response.end(JSON.stringify({halls}));
      return true;
    } else if (!valid || !/^[a-f\d]{32}$/.test(session || '')) {
      status = 400;
    } else if (url.pathname === '/arena-room/events' && request.method === 'GET') {
      const strict=searchParams.get('requireHost')==='1';
      const hostKey=searchParams.get('hostKey');
      const source=sourceFrom(searchParams);
      if(!validPublicSource(scope,searchParams.get('platform'),searchParams.get('roomId'))||
          ((strict||hostKey!==null)&&!/^private:[A-Z0-9]{4,16}$/.test(scope))||
          (hostKey!==null&&(!/^[a-f0-9]{32}$/.test(hostKey)||!source))){
        response.writeHead(400).end();
        return true;
      }
      // Node can observe a destroyed socket shortly before its close callback.
      // Reclaim such streams before testing capacity or assigning a host slot.
      const current=hosted.get(scope)||room;
      if(current)for(const [id,member] of current.members){
        if(member.response.destroyed||member.response.writableEnded)disconnect(current,id);
      }
      let active=hosted.get(scope);
      // An automatic retry may only rejoin the original invitation. A new
      // host can legitimately reuse the human-readable code after an exit.
      const invitationId=searchParams.get('invitationId');
      if(strict&&invitationId&&invitationId!==active?.invitationId){
        refuse(response,'ended',{theme,capacity});
        return true;
      }
      const host=hostKey&&(!active||active.hostKey===hostKey)?{key:hostKey,source}:null;
      const ownerSession=active?.hostId&&active.members.get(session)?.player.id===active.hostId;
      if(!host&&((strict&&hostKey)||ownerSession)){
        refuse(response,'conflict',active);
        return true;
      }
      if(strict&&!host&&!active?.hostId){
        refuse(response,active?'ended':'missing',{theme,capacity});
        return true;
      }
      if(active&&host){
        const sameSession=active.reconnect?.session===session||ownerSession;
        // A page reload with the same host key replaces its previous stream
        // atomically, even when every place is taken. Old actions lose their ID.
        if(!sameSession){
          for(const [id,member] of active.members)if(member.player.id===active.hostId){
            sendEvent(member.response,'conflict',{});
            removeMember(active,id);
          }
          // Picker changes are allowed for a lone host, never for a formed hall.
          if(active.key!==key&&!active.members.size){
            finishHosting(active);
            active=undefined;
          }
        }
      }
      let target=active||rooms.get(key);
      if(!target){
        target={key,theme,capacity,scope,seats:seatsForRoom(capacity),members:new Map()};
        rooms.set(key,target);
      }
      const pulse=strict&&searchParams.get('pulse')==='1';
      join(target,session,response,{host,strict,pulse},disconnect);
      if(host&&target.hostKey===hostKey)hosted.set(scope,target);
      return true;
    } else if (!room) {
      status=400;
    } else if (url.pathname === '/arena-room/action' && request.method === 'POST') {
      const member = room.members.get(session);
      const selfId = searchParams.get('selfId');
      if(member&&member.player.id===selfId)member.missed=0;
      if(searchParams.get('action')==='leave'){
        // The SSE close and explicit keepalive POST can reach us in either order.
        if(member&&selfId===member.player.id)disconnect(room,session,true);
        else if(room.reconnect?.session===session&&room.reconnect.id===selfId)finishHosting(room);
        else {response.writeHead(403).end();return true;}
        response.writeHead(204).end();
        return true;
      }
      if(searchParams.get('action')==='voiceNote'){
        if(!member || selfId!==member.player.id) response.writeHead(403).end();
        else void postVoice(request,response,room,session,member,searchParams.get('label'));
        return true;
      }
      if(member&&selfId===member.player.id&&searchParams.get('action')==='fan'){
        void hub.post(request,response,room,member);
        return true;
      }
      status = member && (selfId === null || member.player.id === selfId)
        ? applyAction(room, member, searchParams)
        : 403;
    }

    response.writeHead(status).end();
    return true;
  };
}
