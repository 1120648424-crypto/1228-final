// Browser-only transport. The fight, court, movement and fan rules below are
// imported from this very checkout. No sockets, room codes or profiles leave it.
import {matchClock} from './match-clock.mjs'
import {courtAction,leaveCourt} from '../court-session.mjs';
import {createFanHub,fanReaction} from '../fan-room.mjs';
import {createMiniGame,gameSnapshot,applyMiniGame,advanceFight,nextFightEvent} from './minigame-rules.mjs';
import {isAtSeatApproach,seatsForRoom} from './venue-layout.mjs';
import {VENUE_THEMES} from './venue-themes.mjs';

export function createVenueRoom({update,receive,quickProfile}){
  let current;
  const fans=createFanHub();
  const kinds=Object.keys(VENUE_THEMES);
  const activity=(r,kind)=>({...structuredClone(gameSnapshot(r.games[kind],matchClock.timestamp())),activity:kind});
  function publish(r){
    if(r!==current)return;
    const games=Object.fromEntries(kinds.map(k=>[k,activity(r,k)]));
    const player=structuredClone(r.member.player);
    update({status:'joined',theme:r.theme,capacity:r.capacity,scope:r.scope,
      selfId:player.id,players:[player],games,game:games[r.theme]});
  }
  function schedule(r){
    clearTimeout(r.fightTimer);
    if(matchClock.paused)return;
    const due=nextFightEvent(r.games.esports);
    if(!Number.isFinite(due))return;
    r.fightTimer=setTimeout(()=>{
      if(current!==r)return;
      advanceFight(r.games.esports,matchClock.timestamp());
      receive('game',activity(r,'esports'));
      schedule(r);
    },Math.max(1,due-matchClock.timestamp()));
  }
  function leave(){
    if(!current)return;
    const r=current;
    current=null;
    clearTimeout(r.fightTimer);
    r.unsubscribe();
    leaveCourt(r,r.member);
    r.members.clear();
    fans.leave(r,r.member);
  }
  async function join({theme,capacity,scope}){
    leave();
    const player={id:crypto.randomUUID(),name:'观众 1',position:null,appearance:null,seatId:null,seated:false};
    const member={player,number:1};
    const r=current={theme,capacity,scope:scope?.startsWith('quick:')?scope:'solo',member,
      seats:seatsForRoom(capacity),members:new Map([[player.id,member]]),
      games:Object.fromEntries(kinds.map(kind=>[kind,createMiniGame()]))};
    r.isPaused=()=>matchClock.paused;
    r.unsubscribe=matchClock.listen(()=>schedule(r));
    // Keep server-side mutation isolated from the renderer, just as the room
    // event stream does. The builder replaces the network writer with send().
    member.send=(type,data)=>{if(current===r)receive(type,structuredClone(data));};
    const profile=quickProfile?.();
    if(profile)await fans.action(r,member,profile);
    await Promise.resolve();
    publish(r);
  }
  async function action(type,fields={}){
    const r=current;
    if(!r)return 503;
    const {member}=r,{player}=member;
    switch(type){
      case 'court':
        return courtAction(r,member,new URLSearchParams(fields));
      case 'fan':
        return fans.action(r,member,fields);
      case 'game':{
        const kind=fields.activity??r.theme;
        if(!kinds.includes(kind))return 400;
        const game=r.games[kind],before=game.seq;
        const code=applyMiniGame(game,player,kind,fields.command,fields,matchClock.timestamp());
        if(code===204||game.seq!==before){
          receive('game',activity(r,kind));
          if(kind==='esports')schedule(r);
        }
        return code;
      }
      case 'move':
        if(!player.seated)player.position={x:+fields.x,z:+fields.z,yaw:+fields.yaw};
        return 204;
      case 'appear':
        player.appearance={...fields};
        break;
      case 'reserve':
        if(!r.seats.some(s=>s.label===fields.seatId))return 400;
        player.seatId=fields.seatId;player.seated=false;
        break;
      case 'sit':{
        const seat=r.seats.find(s=>s.label===fields.seatId);
        if(!seat||player.seatId!==seat.label||!player.position||
           !isAtSeatApproach(player.position.x,player.position.z,seat.index,r.seats))return 409;
        player.seated=true;
        break;
      }
      case 'release':
        if(player.seatId===fields.seatId){player.seatId=null;player.seated=false;}
        break;
      case 'reaction':
        fanReaction(r,member);return 204;
      case 'chat':
        receive('chat',{id:player.id,name:player.name,message:fields.message,voice:fields.voice});
        return 204;
      case 'voiceNote':{
        const audio=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result);
          reader.onerror=()=>reject(reader.error);
          reader.readAsDataURL(fields.blob);
        });
        if(current!==r)return 409;
        receive('voiceNote',{id:player.id,name:player.name,message:fields.label||'语音消息',audio});
        return 204;
      }
      default:return 400;
    }
    // The original network completes a room update after the caller returns.
    // Preserve this order for seat reservations, appearance and sync callbacks.
    queueMicrotask(()=>publish(r));
    return 204;
  }
  return {join,action,leave};
}
