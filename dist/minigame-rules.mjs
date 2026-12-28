import {guardWindow,counterWindow,practiceBreak,knockoutBreak,fightStats,defence,readRhythm,sparringMove,sparringWindup,sparringPause} from './cage-tactics.mjs';
import {assessAttempt} from './practice-feedback.mjs'
export const sports = {
 football: {command:'kick',key:'f',label:'射门',points:1,power:66,window:17,flight:680},
 basketball: {command:'shoot',key:'g',label:'投篮',points:2,power:74,window:9,flight:940},
};
export const ballDuration=1900;
// The same drill is projected on court and adjudicated from server-owned attempts.
export function drill(theme,score){
 const n=score?.attempts||0,level=Math.min(3,1+Math.floor(n/3));
 const football=theme==='football';
 const target=football?[-76,64,-48,79,-68,52][n%6]:[10,-14,42,-58,24,-38,66,-46][n%8];
 const power=football?[66,78,58,74,63,81][n%6]:[74,76,71,83,65,79,73,84][n%8];
 const tolerance=(football?24:19)-3*(level-1);
 return {level,target,power,tolerance,window:sports[theme].window-(level-1),tempo:12-level};
}
export const keeperX=now=>1.29*Math.sin(now/790);
export const combatants=game=>game.bot?[...game.fighters,game.bot]:game.fighters;
export const stamina=(p,now)=>Math.min(100,p.energy+Math.max(0,now-p.last-350)*.03);
export const moves={
 punch:{cost:13,windup:155,recovery:340,damage:12},
 heavy:{cost:32,windup:535,recovery:910,damage:24},
 dodge:{cost:18,windup:0,recovery:320},
 guard:{cost:10,windup:0,recovery:660},
};

export function createMiniGame(){return {fighters:[],scores:{},balls:{},impact:null,impacts:[],seq:0};}
export function gameSnapshot(game,now=Date.now()){return {...game,serverTime:now};}
function fighter(player,slot){
 return {id:player.id,name:player.name,hp:100,energy:100,last:0,readyAt:0,slot,score:0,stats:fightStats()};
}
function matchPlayers(game,now,nextRound=false){
 // A third or fourth player can enter or leave during a punch. Only a
 // transition to or from sparring, or the end of the room, clears the ring.
 if(game.fighters.length>=2&&!game.bot){game.seq++;return;}
 for(const p of game.fighters){
  delete p.attack; delete p.move; delete p.contactAt;
  delete p.comboTarget;delete p.counterTarget;
  p.dodgeUntil=p.guardUntil=p.comboUntil=p.counterUntil=p.stunnedUntil=0;
 }
 game.impacts=[];
 game.impact=null;
 game.bot=null;
 if(game.fighters.length===1){
  const hero=game.fighters[0];
  const previous=nextRound&&game.sparring;
  const level=previous?Math.max(1,Math.min(3,previous.level+(previous.won?1:-1))):1;
  if(previous)game.fighters[0]={...fighter(hero,hero.slot),score:hero.score};
  game.sparring={round:previous?previous.round+1:1,level,startedAt:now};
  game.bot=fighter({id:'practice',name:'陪练'},(hero.slot+2)%4);
  game.bot.next=now+2000;
  game.bot.turn=0;
  game.bot.defendedAt=now-2000;
 }else delete game.sparring;
 game.seq++;
}
export function removeFighter(game,id,now=Date.now()){
 const index=game.fighters.findIndex(p=>p.id===id);
 if(index<0)return;
 // Disconnections bypass applyMiniGame. A strike whose contact time has
 // already passed still counts, just as it does before a normal exit.
 if(game.fighters.length>1)advanceFight(game,now);
 game.fighters.splice(index,1);
 for(const p of game.fighters){
  if(p.attack?.target===id){
   // Void only this windup. Keep the stamina regeneration clock and every
   // resolved hit, and let the attacker choose another opponent immediately.
   p.energy=Math.min(100,p.energy+moves[p.attack.type].cost);
   p.stats.thrown--;
   p.readyAt=now;
   delete p.attack;delete p.move;delete p.contactAt;
  }
  if(p.comboTarget===id){delete p.comboTarget;p.comboUntil=0;}
  if(p.counterTarget===id){delete p.counterTarget;p.counterUntil=0;}
 }
 game.impacts=game.impacts.filter(hit=>hit.actor!==id&&hit.target!==id);
 game.impact=game.impacts.at(-1)??null;
 matchPlayers(game,now);
}
function startMove(game,p,type,now,targetId){
 if(!Object.hasOwn(moves,type))return 400;
 const move=moves[type];
 const defending=type==='dodge'||type==='guard';
 const others=combatants(game).filter(t=>t!==p&&t.hp>0);
 // A delayed offensive command for a player who left or was knocked out
 // must never fall through to a different human. Defence has no target.
 const target=targetId&&!defending&&!game.bot?others.find(t=>t.id===targetId):others[0];
 if(!target)return 409;
 if(now<p.readyAt||p.attack)return 429;
 const available=stamina(p,now);
 if(available<move.cost)return 422;
 p.energy=available-move.cost;
 p.last=now;p.readyAt=now+move.recovery;p.move=type;
 // A new action closes the former defence; a player cannot strike while invulnerable.
 p.dodgeUntil=p.guardUntil=0;
 if(defending){
  if(type==='dodge')p.dodgeUntil=now+(game.bot&&p!==game.bot?760:455);
  else p.guardUntil=now+guardWindow;
  if(p===game.bot)p.defendedAt=now;
 }else{
  const counter=now<(p.counterUntil||0)&&p.counterTarget===target.id;
  const combo=!counter&&type==='heavy'&&now<(p.comboUntil||0)&&p.comboTarget===target.id;
  p.contactAt=now+(p===game.bot?sparringWindup(game.sparring.level,type):move.windup);
  p.attack={target:target.id,type,at:p.contactAt,damage:move.damage+(counter?10:combo?6:0),counter,combo};
  p.counterUntil=p.comboUntil=0;
  p.stats.thrown++;
  if(game.bot)readRhythm(game,p,type,now);
 }
 game.seq++;
 return 204;
}

// The room wakes only for a pending hit, a practice move or a respawn.
export function nextFightEvent(game){
 let due=Infinity;
 for(const p of combatants(game))if(p.attack)due=Math.min(due,p.attack.at);
 if(game.bot&&game.fighters[0].hp>0)due=Math.min(due,game.bot.next);
 return due;
}
function resolveHit(game,p,target,attack,now){
 const response=defence(target,attack.at);
 const dodged=response==='dodge',parried=response==='parry',blocked=parried||response==='guard';
 const damage=dodged||parried?0:blocked?Math.ceil(attack.damage*.25):attack.damage;
 if(response){
  p.stats.chain=0;
  target.dodgeUntil=target.guardUntil=0;
  if(dodged)target.stats.dodges++;
  else target.stats.blocks++;
  if(parried){
   target.stats.parries++;
   p.stunnedUntil=now+450;
   p.readyAt=Math.max(p.readyAt,p.stunnedUntil);
  }
  if(dodged||parried){
   target.counterUntil=now+counterWindow;
   target.counterTarget=p.id;
   target.readyAt=now;
   if(target===game.bot)target.next=now+230;
  }else target.readyAt=Math.min(target.readyAt,now+160);
 }else{
  target.stats.chain=0;
  const stats=p.stats;
  stats.landed++;
  stats.chain=now-stats.landedAt<1750?stats.chain+1:1;
  stats.landedAt=now;
  stats.best=Math.max(stats.best,stats.chain);
  if(attack.combo)stats.combos++;
  if(attack.counter)stats.counters++;
  if(attack.type==='punch'){p.comboUntil=now+800;p.comboTarget=target.id;}
 }
 target.hp=Math.max(0,target.hp-damage);
 if(!target.hp){
  target.koAt=now;p.score++;delete target.attack;
  target.dodgeUntil=target.guardUntil=0;
  if(game.bot){
   game.sparring.won=target===game.bot;
   game.sparring.finishedAt=now;
   if(target===game.bot)target.next=now+practiceBreak;
  }
 }
 game.impact={...attack,id:++game.seq,actor:p.id,at:now,damage,dodged,blocked,parried,ko:!target.hp};
 game.impacts=[...(game.impacts||[]).filter(hit=>now-hit.at<1100).slice(-3),game.impact];
}
export function advanceFight(game,now=Date.now()){
 const roster=combatants(game);
 // Resolve attacks by their contact time even if the timer was delayed.
 const due=roster.filter(p=>p.attack&&p.attack.at<=now).sort((a,b)=>a.attack.at-b.attack.at);
 for(const p of due){
  const attack=p.attack;
  if(!attack||attack.at>now)continue;
  delete p.attack;
  const target=roster.find(t=>t.id===attack.target);
  if(target?.hp&&p.hp)resolveHit(game,p,target,attack,now);
 }
 const bot=game.bot;
 if(!bot||!game.fighters[0].hp||now<bot.next)return;
 if(!bot.hp){matchPlayers(game,now,true);return;}
 const move=sparringMove(game,now,stamina(bot,now));
 const status=startMove(game,bot,move,now);
 if(status===204)bot.turn++;
 bot.next=status===204?now+sparringPause(bot,game.sparring.level,move):Math.max(now+480,bot.readyAt);
}

export function applyMiniGame(game,player,theme,command,fields={},now=Date.now()){
 if(theme==='esports'){
  if(command==='leave'){removeFighter(game,player.id,now);return 204;}
  advanceFight(game,now);
  const me=game.fighters.find(p=>p.id===player.id);
  if(command==='join'){
   if(me){
    if(me.hp)return 204;
    if(now-me.koAt<knockoutBreak)return 409;
    const revived=fighter(player,me.slot);
    revived.score=me.score;
    game.fighters[game.fighters.indexOf(me)]=revived;
    if(game.bot)matchPlayers(game,now,true);
    else game.seq++;
   }else{
    if(game.fighters.length>=4)return 409;
    const slot=[0,2,1,3].find(i=>!game.fighters.some(p=>p.slot===i));
    if(game.bot){
     // Start a fresh duel when a real opponent takes the practice slot.
     const solo=game.fighters[0];
     game.fighters[0]=fighter(solo,solo.slot);
    }
    game.fighters.push(fighter(player,slot));
    matchPlayers(game,now);
   }
   return 204;
  }
  if(!me?.hp)return 409;
  return startMove(game,me,command,now,fields.target);
 }
 const sport=sports[theme];
 if(!sport||sport.command!==command)return 400;
 if(game.balls[theme]&&now-game.balls[theme].at<ballDuration)return 409;
 const power=Number(fields.power),aim=Number(fields.aim);
 if(!Number.isFinite(power)||!Number.isFinite(aim)||power<0||power>100||aim< -100||aim>100)return 400;
 const challenge=drill(theme,game.scores[player.id]);
 const keeper=keeperX(now);
 const {scored,result}=assessAttempt(theme,challenge,power,aim,keeper);
 game.balls[theme]={id:++game.seq,actor:player.id,name:player.name,at:now,power,aim,scored,result,keeper};
 const score=game.scores[player.id]??={name:player.name,[theme]:0,streak:0,attempts:0,best:0};
 score.attempts++;
 score.streak=scored?score.streak+1:0;
 score.best=Math.max(score.streak,score.best);
 if(scored)score[theme]+=sport.points;
 return 204;
}
