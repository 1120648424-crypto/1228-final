import {matchClock} from './match-clock.mjs'
import {gameAudioButton} from './game-audio.js'
import {mountCageHud} from './cage-hud.js'
import {knockoutBreak} from './cage-tactics.mjs'
import {mountCoach,fightAdvice} from './coach.js';
import {quickFight} from './quick-fight.js'
import {drill,sports,ballDuration,combatants,stamina,keeperX} from './minigame-rules.mjs';
import {assessAttempt,practiceHint} from './practice-feedback.mjs'
import {mountPractice} from './practice-hud.js'
import {initCourtHub} from './court-hub.js';

export function initMiniGameUI({action,arena,seatPending,quickProfile}){
 const teamCourt=initCourtHub(action,()=>venue,quickProfile);
 const el=id=>document.getElementById(id);
 const coach=mountCoach(el('matchOverlay'));
 const fightHud=mountCageHud(el);
 const buttons=[...document.querySelectorAll('[data-game-command]')];
 const meter=el('shotMeter'),cue=el('matchCue'),aimSpot=el('aimSpot');
 let practice
 const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
 let venue,returnTarget,joining=false;
 let room,active=false,revision=0,offset=0,frame=0,charge,aim=0,targetId;
 let message='',messageUntil=0,busy=false,observed=0,sound,submitted=false;
 gameAudioButton(el('matchOverlay'),'matchAudio',()=>active&&!document.querySelector('dialog[open],aside:not([hidden])'),audio)
 const arrows=new Set();
 let buffered=0;
 const direct=quickFight({
  quickProfile,
  open(state){
   if(!arena)return direct.finish('当前浏览器无法初始化 3D 场景')
   revision++;room=state;observed=0;targetId=undefined;messageUntil=0
   sync();focus();void send('join')
  },
  update(state){room=state;sync()},
  receive(game){room={...room,game};sync()},
  close(){
   revision++;joining=false;el('gameReturn').disabled=false
   leaveView()
   cancelAnimationFrame(frame);frame=0;room=venue
   el('gameHud').hidden=true
   if(room)sync()
  }
 });
 const localHit=()=>{
  const hits=room.game?.impacts
  return hits?.length?hits.findLast(h=>h.actor===room.selfId||h.target===room.selfId):room.game?.impact
 }
 const meters=el('fightBoard').querySelectorAll('.fighterMeter')
 function meterFor(node,p,label,now){
  const [name,health,hp,energy]=node.children
  if(p&&node.dataset.slot!==String(p.slot)){
   node.dataset.slot=p.slot
   node.style.setProperty('--team',['#ff9368','#40e1bc','#62cdff','#ffcc60'][p.slot])
  }
  text(name,label)
  text(health,(p?.hp??0)+' HP')
  hp.style.setProperty('--fill',(p?.hp??0)/100)
  energy.style.setProperty('--fill',p?stamina(p,now)/100:0)
  node.classList.toggle('low',!!p&&p.hp<30)
 }

 let previousTick=0,visibleScores={},scorePending=false;
 const sport=()=>sports[room?.theme];
 const me=()=>room?.game?.fighters.find(p=>p.id===room.selfId);
 const opponents=()=>combatants(room.game).filter(p=>p.id!==room.selfId&&p.hp);
 const shot=()=>room?.game?.balls[room.theme];
 const serverTime=()=>matchClock.now()+offset;
 const clamp=n=>Math.min(100,Math.max(-100,n));
 const round=()=>drill(room.theme,visibleScores[room.selfId]);
 const powerAt=now=>100-Math.abs(100-((now-charge.start)/charge.tempo)%200);

 function audio(){
  const Audio=window.AudioContext||window.webkitAudioContext
  if(!Audio||el('mute').getAttribute('aria-pressed')==='true')return
  try{
    sound??=new Audio()
    if(sound.state==='suspended')sound.resume()?.catch(()=>{})
  }catch{ /* Restricted audio must never prevent entering a match. */ }
 }
 function tone(freq,end,length,volume=.07){
  if(!sound||!active||document.hidden||el('mute').getAttribute('aria-pressed')==='true')return;
  const osc=sound.createOscillator(),gain=sound.createGain(),now=sound.currentTime;
  osc.type='triangle';osc.frequency.value=freq;
  osc.frequency.exponentialRampToValueAtTime(end,now+length);
  gain.gain.value=volume;gain.gain.exponentialRampToValueAtTime(.0001,now+length);
  osc.connect(gain).connect(sound.destination);osc.start();osc.stop(now+length);
 }
 function feedback(value){
  message=value;messageUntil=matchClock.now()+1350;
  text(el('gameStatus'),value);text(el('gameFeedback'),value);
  if(!frame)tick();
 }
 function hint(){
  if(sport()){
   if(active&&busy){
    if(shot()?.actor!==room.selfId)return '同伴出手 · 等待回球'
    if(!scorePending&&practice?.advice)return practice.advice
    return '球在空中'
   }
   return practiceHint(room.theme,round(),charge)
  }
  return me()?(fightHud.hint()||'快拳接重击 · 看准绿区格挡'):'加入八角笼，单人也有陪练';
 }
 function render(){
  if(!room)return;
  const s=sport(),p=me(),game=room.game;
  const fighters=game?.fighters||[],full=!p&&fighters.length>=4;
  const score=visibleScores[room.selfId];
  el('gameHud').hidden=room.status!=='joined';
  el('matchOverlay').hidden=!active;
  el('matchOverlay').classList.toggle('manyFighters',!s&&fighters.length>2)
  el('gameFight').hidden=el('hudFight').hidden=!!s;
  el('gameSports').hidden=el('hudSports').hidden=!s;
 el('gameAdjust').hidden=active;
  if(s)el('gameAdjust').textContent=room.theme==='basketball'?'篮球 2v2':'足球 3v3';
  el('gameFocus').textContent=s?'进入组队赛':'前往互动区';
  el('energyBar').hidden=!p||active;
  el('fightBoard').hidden=!!s||!active||!p;
  if(!s&&!p)fightHud.reset();
  el('cycleTarget').hidden=!p||opponents().length<2;
  el('gameReturn').textContent=typeof returnTarget==='function'?'返回探索':p?'退出八角笼':'返回看台';
  el('gameMode').textContent=s?'单人练习 · '+s.label:'八角笼 · 最多 4 人同场格斗';
  el('sportInstructions').textContent=hint()+'。也可以点一下开始蓄力，再点一下出手。';
  el('gameHudTitle').textContent=s?(room.theme==='football'?'点球挑战':'投篮挑战')+' · '+(score?.[room.theme]||0)+' 分'
    :p?'八角笼 · '+p.hp+' HP · '+p.score+' KO':'八角笼 · '+fighters.length+' / 4 人';
  el('matchKind').textContent=s?(room.theme==='football'?'PENALTY / 点球':'SHOOTING / 投篮'):game?.bot?'SPARRING / 单人陪练':'OCTAGON / 多人对战';
  el('matchScore').textContent=s?'连中 '+(score?.streak||0)+'  ·  最佳 '+(score?.best||0):'';
  for(const b of buttons){
   const cmd=b.dataset.gameCommand;
   if(cmd==='kick'||cmd==='shoot'){
    b.hidden=cmd!==s?.command;
    b.disabled=busy;
    if(!b.hidden)text(b,!active&&b.closest('#hudSports')?(cmd==='kick'?'点球练习':'投篮练习'):busy?'回球中…':charge?.latched?'点按出手':charge?'松手出球':('按住'+s.label+' '+s.key.toUpperCase()));
   }else if(cmd==='join'){
    b.hidden=!!p?.hp;
    b.disabled=full||busy;
    text(b,full?'八角笼已满':p?'重新加入八角笼':'加入八角笼');
   }else b.hidden=cmd==='leave'?!p:!p?.hp;
  }
  el('playBall').disabled=busy;
  meter.hidden=!s||!active||busy;
  if(s&&active){
   practice??=mountPractice(el,change=>{
    if(!active||!sport()||busy||submitted)return
    aim=clamp(aim+change)
    if(charge)charge.aim=clamp(charge.aim+change)
    setInput(charge?powerAt(matchClock.now()):0)
   })
   const review=busy&&!scorePending&&shot()?.actor===room.selfId?shot():null
   practice.render(room.theme,s.points,score,round(),busy,review)
  }
  const lines=s?Object.values(visibleScores).sort((a,b)=>b[room.theme]-a[room.theme]).map(x=>x.name+' · '+x[room.theme]+' 分 · 最佳连中 '+x.best)
   :fighters.map(x=>x.name+(x===p?'（你）':'')+' · '+x.hp+' HP · '+x.score+' KO');
  el('gameRoster').replaceChildren(...lines.map(value=>{const li=document.createElement('li');li.textContent=value;return li;}));
  if(!lines.length)el('gameRoster').textContent=s?'本房间还没有出手记录。':'当前无人上场，加入即可开始练习。';
  text(el('gameFeedback'),active?hint():'');
  if(!active&&busy&&s)text(el('gameFeedback'),'球在空中，稍等回球');
 }
 function show(value,toneName=''){
  text(cue,value);
  if(cue.dataset.tone!==toneName)cue.dataset.tone=toneName;
 }
 function contest(now,p){
  const others=opponents();
  const target=others.find(x=>x.id===targetId)||others[0];
  targetId=target?.id;
  if(!p.hp||!target)messageUntil=0;
  const energy=stamina(p,now);
  el('energyBar').firstElementChild.style.transform='scaleX('+energy/100+')';
  text(el('matchScore'),(target?'对手 '+target.name+'  ·  '+target.hp+' HP':'等待对手')+'  /  体力 '+Math.floor(energy));
  let threat;
  for(const other of others){
   if(other.attack?.target===p.id&&(!threat||other.attack.at<threat.attack.at))threat=other;
  }
  coach.update(()=>fightAdvice(p,target,energy,threat,now));
  const defeated=combatants(room.game).find(x=>x.id!==p.id)
  const rival=target||defeated
  // In a duel the bars follow the onscreen corners, including the second client.
  const right=room.game.fighters.length===2&&room.game.fighters[1]===p
  meterFor(meters[right?1:0],p,'你 · '+p.score+' KO',now)
  meterFor(meters[right?0:1],rival,rival?.name||'等待对手',now)
  show(...fightHud.update(room.game,p,now,target,energy,localHit(),threat,arena));
 }
 function court(now,dt){
  const s=sport(),ball=shot(),elapsed=ball?serverTime()-ball.at:Infinity;
  const power=charge?powerAt(now):0;
  const change=practice?.repeat(now,dt)||0
  let sight
  if(!busy&&(charge||arrows.size||change)){
   aim=clamp(aim+change+dt*.2*(Number(arrows.has('arrowright'))-Number(arrows.has('arrowleft'))));
   if(charge&&change)charge.aim=clamp(charge.aim+change)
   sight=setInput(power);
  }
  if(elapsed<ballDuration){
   if(elapsed<s.flight)return show(ball.actor===room.selfId?'出手！':ball.name+' 出手');
   if(observed!==ball.id){
    observed=ball.id;
    if(ball.scored)tone(570,1140,.28);
    else tone(175,65,.17);
   }
   const words={left:'偏左',right:'偏右',early:room.theme==='football'?'力度不足':'出手偏早',late:room.theme==='football'?'高出横梁':'出手偏晚',saved:'被扑出',perfect:room.theme==='football'?'漂亮进球':'空心入网',good:'命中'};
   const streak=ball.actor===room.selfId?visibleScores[room.selfId]?.streak:0
   const points=ball.scored?'  +'+s.points+(streak>1?' · '+streak+' 连中':''):''
   return show(words[ball.result]+points,ball.scored?'good':'warn');
  }
  if(!charge||!sight)return show('');
  const d=round()
  if(!sight.aligned)return show(aim<d.target?'向右调整 →':'← 向左调整','warn')
  if(sight.blocked)return show('门将封住了 · 稍等','warn')
  if(sight.scored)return show(charge.latched?'再点一次！':'松手！','good')
  show(power<d.power?'蓄力中':'力度过大')
 }
 function setInput(power=0){
  if(!active||!sport())return;
  const d=round();
  arena?.gameInput({aim,power,busy,tapping:!!charge?.latched,target:d.target,tolerance:d.tolerance});
  if(busy)return
  const value=Math.round(power)
  const sight=assessAttempt(room.theme,d,value,Math.round(aim),keeperX(serverTime()))
  meter.style.setProperty('--charge',power/100);
  meter.dataset.power=value
  meter.dataset.ready=String(sight.powered)
  aimSpot.style.setProperty('--ring',1+Math.min(.76,Math.abs(power-d.power)/35))
  aimSpot.dataset.ready=String(sight.scored)
  aimSpot.dataset.aligned=String(sight.aligned)
  aimSpot.dataset.blocked=String(!!charge&&sight.aligned&&sight.blocked)
  return sight
 }
 function isBusy(){
  return sport()?!!shot()&&serverTime()-shot().at<ballDuration:me()?.hp===0&&serverTime()-me().koAt<knockoutBreak;
 }
 function tick(){
  frame=0;
  if(!room)return;
  if(matchClock.paused){frame=requestAnimationFrame(tick);return;}
  if(scorePending&&serverTime()-shot().at>=sport().flight){
   visibleScores=room.game.scores;scorePending=false;render();
  }
  if(busy!==isBusy()){busy=isBusy();render();setInput();}
  const now=matchClock.now();
  if(active){
   if(sport())court(now,Math.min(50,now-previousTick));
   else if(me())contest(serverTime(),me());
   else show('观战中');
   previousTick=now;
   text(el('gameFeedback'),now<messageUntil?message:hint());
  }else if(!busy&&now>=messageUntil)text(el('gameFeedback'),'');
  if(active||busy||now<messageUntil)frame=requestAnimationFrame(tick);
 }
 function sync(){
  offset=(room.game?.serverTime??Date.now())-matchClock.now();
  busy=isBusy();
  // The server resolves a shot immediately. Reveal the score at contact.
  scorePending=!!shot()&&serverTime()-shot().at<sport().flight;
  if(!scorePending)visibleScores=room.game?.scores||{};
  if(busy)charge=null;
  const hit=sport()?null:localHit();
  if(active&&hit)coach.fight(room.game.impacts||[hit],room.selfId);
  if(hit&&observed!==hit.id&&serverTime()-hit.at<180){
   observed=hit.id;
   if(hit.blocked){
    tone(hit.parried?1080:380,hit.parried?645:140,.13,.075)
    tone(185,68,.095,.11)
   }else if(!hit.dodged){
    tone(hit.type==='heavy'?155:235,42,.16,.16)
    tone(hit.ko?95:385,60,.085,.082)
   }else tone(415,124,.11,.046);
  }
  arena?.syncGame(room.game,room.players,room.selfId);
  render();setInput();
  if(!frame)tick();
 }
 function allowed(){
  if(room?.status!=='joined')return false;
  const state=arena?.state();
  if(state?.seatedSeat&&!returnTarget&&!active&&el('gamesPanel').hidden)return false;
  if(direct.active())return true;
  if(seatPending()||state?.destination||(state?.transitioning&&!state.cameraTransition)){feedback('请先停止自动入座。');return false;}
  return true;
 }
 function focus(){
  if(!allowed())return;
  el('gamesPanel').hidden=true;
  if(active)return;
  audio();active=true;document.body.classList.add('playing');
  el('matchOverlay').dataset.theme=room.theme;
  arena?.focusGame(room.theme);
  arena?.syncGame({...room.game,serverTime:serverTime()},room.players,room.selfId);
  render();setInput();
  if(!frame)tick();
 }
 function leaveView(){
  try{sound?.close()?.catch(()=>{})}catch{}
  sound=undefined
  fightHud.reset();coach.reset();
  clearTimeout(buffered);buffered=0;
  charge=null;arrows.clear();active=false;aim=0;targetId=undefined;
  document.body.classList.remove('playing');
  el('matchOverlay').hidden=aimSpot.hidden=el('shotTarget').hidden=true;
  arena?.exitGame();
  const back=returnTarget;
  returnTarget=null;
  if(back&&venue){
   selectActivity(venue.theme);
   if(typeof back==='function')back();
  }else render();
 }
 async function send(command,fields={}){
  if(!room||command!=='leave'&&!allowed())return;
  const attempt=revision;
  if(command==='join'){
   if(joining)return;
   audio();joining=true;el('gameReturn').disabled=true;
  }
  const fieldsOut={activity:room.theme,command,...fields}
  const status=await (direct.active()?direct.send(fieldsOut):action('game',fieldsOut));
  if(attempt!==revision)return;
  if(command==='join'){joining=false;el('gameReturn').disabled=false;}
  submitted=false;
  if(status===204){
   if(command==='join'){
    if(!allowed()){void send('leave');return;}
    focus();
   }
   if(command==='leave'){if(direct.active())direct.finish();else leaveView();}
  }else if(direct.active()&&command==='join'&&!me()){direct.finish(status===409?'八角笼已满':'加入失败，请重试')}
  else if(status===429)feedback('动作恢复中');
  else if(status===422)feedback('体力不足，稍等恢复');
  else if(status===409)feedback(sport()?'同伴正在出手，请稍候':'等待对手或角色恢复');
  else feedback('操作未完成，请重试。');
 }
 function begin(source,x){
  if(!sport()||!allowed()||busy||submitted)return;
  focus();
  if(charge?.latched){release();return;}
  if(charge)return;
  charge={source,start:matchClock.now(),tempo:round().tempo,x,aim};
  render();
 }
 function release(){
  if(!charge)return;
  const power=Math.round(powerAt(matchClock.now()));
  charge=null;submitted=true;render();
  tone(125,43,.12);
  void send(sport().command,{power,aim:Math.round(aim)});
 }
 function finish(source){
  if(!charge||charge.source!==source||charge.latched)return;
  if(matchClock.now()-charge.start<190){charge.latched=true;render();}
  else release();
 }
 // Accept one slightly early follow-up. Never carry it across a target
 // switch, knockout, lost focus, room change or exit.
 function fightCommand(command){
  const p=me()
  clearTimeout(buffered);buffered=0
  if(!['punch','heavy','dodge','guard'].includes(command))return send(command,{target:targetId||''})
  if(!p?.hp||!opponents().length)return
  const delay=p.readyAt-serverTime()
  const target=targetId,gen=revision
  if(delay>0&&delay<=175){
   buffered=setTimeout(()=>{
    buffered=0
    if(gen===revision&&room&&me()?.hp&&targetId===target&&!document.hidden)
      void send(command,{target:target||''})
   },delay+10)
   return
  }
  if(delay>175){feedback('收招中');return}
  return send(command,{target:target||''})
 }
 function cancel(){
  clearTimeout(buffered);buffered=0
  arrows.clear();
  if(charge){charge=null;render();setInput();}
 }
 for(const b of [...buttons,el('playBall')]){
  const command=b.dataset.gameCommand;
  if(command&&!['kick','shoot'].includes(command)){
   b.onclick=()=>fightCommand(command);continue;
  }
  b.onpointerdown=e=>{
   if(e.button!==0||!e.isPrimary)return;
   e.preventDefault();b.setPointerCapture(e.pointerId);begin(e.pointerId,e.clientX);
  };
  b.onclick=e=>{if(!e.detail&&!e.pointerType){begin('assist');finish('assist');}};
  b.oncontextmenu=e=>e.preventDefault();
 }
 window.addEventListener('pointermove',e=>{
  if(sport()&&charge?.source===e.pointerId&&!charge.latched)
   aim=clamp(charge.aim+(e.clientX-charge.x)*100/Math.min(165,innerWidth*.32));
 });
 // Tap the pitch to pick a side between attempts or while the meter is running.
 el('stage').addEventListener('pointerdown',e=>{
  if(!active||!sport()||busy||e.target.tagName!=='CANVAS'||e.button!==0)return;
  const bounds=el('stage').getBoundingClientRect();
  const x=e.clientX-bounds.left-bounds.width/2;
  aim=clamp(arena?.aimAt(2*x/bounds.width)??x*100/Math.min(bounds.width*.2,bounds.height*.24));
  setInput(charge?powerAt(matchClock.now()):0);
 });
 window.addEventListener('pointerup',e=>finish(e.pointerId));
 window.addEventListener('pointercancel',e=>{if(charge?.source===e.pointerId)cancel();});
 window.addEventListener('blur',cancel);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()})
 matchClock.listen(held=>{if(held)cancel()})
 el('gameReturn').onclick=()=>{
  clearTimeout(buffered);buffered=0
  if(direct.active())return direct.finish()
  return me()?send('leave'):leaveView()
 };
 el('gameAdjust').onclick=()=>{if(sport()&&!active){teamCourt.open(room.theme);return;}focus();};
 el('gameFocus').onclick=()=>{if(sport()&&!active){teamCourt.open(room.theme);return;}focus();};
 el('cycleTarget').onclick=()=>{
  clearTimeout(buffered);buffered=0
  const list=opponents();
  if(!list.length)return;
  targetId=list[(list.findIndex(p=>p.id===targetId)+1)%list.length]?.id;
 };
 document.addEventListener('keydown',e=>{
  if(!active&&el('gamesPanel').hidden)return;
  if(!room||document.body.classList.contains('watch-focus')||e.repeat||e.ctrlKey||e.metaKey||e.altKey||document.body.classList.contains('seat-cinema')||
   e.target.closest('input,textarea,select,[contenteditable]')||document.querySelector('#home:not([hidden]),dialog[open]'))return;
  const key=!sport()&&e.code?.startsWith('Key')?e.code.slice(3).toLowerCase():e.key.toLowerCase();
  if(key==='escape'&&active&&!document.querySelector('aside:not([hidden])')){e.preventDefault();el('gameReturn').click();return;}
  if(document.querySelector('aside:not([hidden]):not(#gamesPanel)'))return;
  if(active&&sport()&&['arrowleft','arrowright'].includes(key)){e.preventDefault();arrows.add(key);return;}
 if(sport()?.key===key){e.preventDefault();if(!active){teamCourt.open(room.theme);}else{begin(key);}return;}
  if(active&&!sport()&&key==='r'&&me()?.hp===0&&!busy){e.preventDefault();void send('join');return;}
  if(!me()?.hp)return;
  if(key==='q'){e.preventDefault();el('cycleTarget').click();return;}
  const space=e.code==='Space'||key===' ';
  if(space&&e.target.closest('button:not([data-game-command]),a'))return;
  const command=space?'guard':({j:'punch',k:'heavy',l:'dodge',i:'guard'})[key];
  if(command){e.preventDefault();void fightCommand(command);}
 });
 document.addEventListener('keyup',e=>{const key=e.key.toLowerCase();arrows.delete(key);finish(key);});
 function clear(){
  teamCourt.close();
  revision++;cancelAnimationFrame(frame);frame=0;
  joining=false;el('gameReturn').disabled=false;
  scorePending=false;visibleScores={};
  venue=returnTarget=room=undefined;message='';messageUntil=0;busy=submitted=false;observed=0;
  leaveView();
  el('gameHud').hidden=el('playBall').hidden=true;
  text(el('gameStatus'),'');text(el('gameFeedback'),'');
 }
 function selectActivity(kind){
  revision++;charge=null;submitted=false;observed=0;messageUntil=0;
  visibleScores={};arrows.clear();aim=0;
  // The last activity snapshot may predate a completed shot. Keep the room clock.
  room={...venue,theme:kind,game:{...venue.games[kind],serverTime:serverTime()}};
  sync();
 }
 return {
  open(kind,back,practice=false){
   if(!practice&&(kind==='basketball'||kind==='football'))return teamCourt.open(kind,back);
 if(active||!arena||venue?.status!=='joined'||!venue.games?.[kind])return false;
   returnTarget=back;
   if(!allowed()){returnTarget=null;return false;}
   selectActivity(kind);
   focus();
   if(kind==='esports'&&!me()&&room.game.fighters.length<4)void send('join');
   return true;
  },
  update(next){
   if(direct.active())return;
   if(venue&&(venue.theme!==next.theme||venue.capacity!==next.capacity||venue.scope!==next.scope||venue.selfId!==next.selfId))clear();
   venue=next;
   const kind=returnTarget?room.theme:next.theme;
   room={...next,theme:kind,game:next.games?.[kind]??next.game};sync();
  },
 receive(game){
  if(game?.court){teamCourt.receive(game.court);return;}
  if(!venue||direct.active())return;
   const kind=game.activity??venue.theme;
   if(venue.games)venue.games[kind]=game;
   if(kind===room.theme){room={...room,game};sync();}
  },
  clear,
 };
}
