import {roomPick} from './companion-play.mjs';
import {items} from './throwables.mjs';
import {refreshments} from './refreshments.js';
import {spectatorUI} from './spectator-ui.js';
import {roomSharing} from './room-sharing.js';
import {goods,slots} from './fan-gear.mjs';
import {hasFixedAppearance} from './avatar-options.mjs';
import {cinemaCat} from './orange-cat.js';
import {spatialVoice} from './fan-voice.js';
import {plaza,locations} from './fan-plaza.js';
import {ticketCard,recap} from './fan-ticket.js';
import {seatsForRoom} from './venue-layout.mjs';
import {boxSource,inviteURL,localHost,readSharing} from './stand-invite.mjs';

const el=id=>document.getElementById(id);
const text=(id,t)=>{el(id).textContent=t;};
const click=(id,fn)=>{el(id).onclick=fn;};
const value=id=>el(id).value.trim();
const line=(tag,t)=>{const node=document.createElement(tag);node.textContent=t;return node;};
function button(name,fn){const b=line('button',name);b.onclick=fn;return b;}
function card(host,title,info,...buttons){
 const node=line('div','');node.className='fan-card';
 node.append(line('b',title));
 if(info)node.append(line('p',info));
 node.append(...buttons);host.append(node);return node;
}
const sportLabel={football:'足球',basketball:'篮球',esports:'电竞'};
const defaults={points:20,gear:[],props:[],tickets:[],pals:{},reminders:[],persona:'专业解说',auto:true,cat:true,duel:false,speak:false};
const storage='arena.fan.v1';
function load(){
 let saved;
 try{saved=JSON.parse(localStorage.getItem(storage));}catch{}
 return {...defaults,...saved,token:saved?.token||[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('')};
}
const date=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const title=m=>m.left+'  '+m.a+' : '+m.b+'  '+m.right;
const team=(m,s)=>s==='red'?m?.left||'红方':s==='blue'?m?.right||'蓝方':'平局';
export function initFanHub({arena,companion,controls,crowd,media,join,equip,stopSmoke}){
 const data=load(),panel=el('fanPanel'),toggle=el('fanToggle');
 let room,people=[],online=[],match,board={},tab='match',map,feed,toastTimer,record,recognition,signalAudio,nearIndex=0;
 let followFrom=null,roundTick,loading=false,lastDuel=0,socialKey='',linkRequest;
 const peopleCards=new Map();
 const solo=document.documentElement.dataset.edition==='local';
 const socialTab=el('fanNav').querySelector('[data-tab-f="social"]');
 const identity=line('div',''),profileName=line('b','');
 identity.id='fIdentity';profileName.id='fProfileName';
 identity.append(profileName,button('修改昵称',()=>{visit('social');el('fName').focus();}));
 const ticketJump=button('我的纪念票',()=>{
   const dest=el('fTickets');
   (dest.previousElementSibling||dest).scrollIntoView({block:'start'});
   dest.querySelector('button')?.focus({preventScroll:true});
 });
 ticketJump.id='fTicketJump';
 el('fLevel').before(identity);el('fBadges').after(ticketJump);
 if(solo){
   // The local edition has a profile, but no connected friends or live feed.
   for(const id of ['fPeople','fFriends','fReminders']){
     const host=el(id);
     host.previousElementSibling.hidden=host.hidden=true;
   }
   const summary=card(el('f-social'),'本机球迷资料',
     '昵称、装扮和纪念票保存在当前浏览器。邀请好友和语音同看请使用联机版。',
     button('查看积分和装扮',()=>visit('me')));
   summary.id='fLocalCard';
 }
 el('fName').setAttribute('aria-label','球迷昵称');
 el('fName').addEventListener('keydown',event=>{
   if(event.key==='Enter'&&!event.isComposing){event.preventDefault();el('fRename').click();}
 });
 const save=()=>{try{localStorage.setItem(storage,JSON.stringify(data));}catch{notify('浏览器无法保存，请检查本地存储空间。');}};
 save();
 const me=()=>people.find(p=>p.id===room?.selfId);
 const side=()=>me()?.side||'';
 const drawCat=cinemaCat(el('seatCat'));
 el('seatCat').hidden=!data.cat;
 function notify(message,delay=3500){
   clearTimeout(toastTimer);text('fanToast',message);el('fanToast').hidden=false;
   toastTimer=setTimeout(()=>el('fanToast').hidden=true,delay);
 }
 function say(message){
   if(document.body.classList.contains('watch-focus')||!data.speak||!window.speechSynthesis||!message)return;
   speechSynthesis.cancel();
   const speech=new SpeechSynthesisUtterance(message.slice(0,165));
   speech.lang='zh-CN';speech.rate=data.persona==='激情球迷'?1.24:1;
   speechSynthesis.speak(speech);
 }
 function comment(message,pose='talk'){
   if(data.auto){
     companion.comment(message);notify(message,4600);
     say(message);
   }
   drawCat(pose);arena?.catAction(pose);
 }
 async function send(payload){
   if(room?.status!=='joined'){notify('正在等待多人房间连接。');return false;}
   const before=room.selfId;
   const result=await controls().fan(payload);
   if(before!==room?.selfId)return false;
   if(payload.kind==='toss'&&result===409)notify('请稍等一下，站稳后再扔。');
   else if(result!==204&&payload.kind!=='tap')notify(result===403?'本场由发起人控制。':result===409?'当前状态已更新，请重试。':'请检查比分、时间或操作条件。');
   return result===204;
 }
 const voice=spatialVoice(send,notify);
 const bar=refreshments({data,save,controls,arena,room:()=>room,stopSmoke});
 const positions=new Map();
 function viewPeer(id){
   open('social');
   // Opening the panel resets its scroll position in a MutationObserver.
   queueMicrotask(()=>{
     const row=peopleCards.get(id);
     if(!row||panel.hidden)return;
     row.scrollIntoView({block:'nearest'});
     row.focus({preventScroll:true});
   });
 }
 const spectators=spectatorUI({arena,controls,send,notify,effects,bar,
   area:()=>map?.area()||{zone:-2},owned:id=>data.props.includes(id),
   profile:viewPeer,
   shop(){filter='props';open('me');el('fStore').scrollIntoView({block:'start'});}
 });
 click('plazaWave',()=>map.celebrate('high'));
 click('plazaThrow',()=>{
  const tray=el('plazaTray');
  tray.hidden=!tray.hidden;
  if(!tray.hidden)tray.scrollIntoView({block:'nearest'});
 });
 function syncPlaza(){
  map?.sync(room?.selfId,room?.players||[],positions);
 }
 function talkToCat(){
  if(!data.cat)return;
  arena?.catAction('high');
  if(el('companionPanel').hidden)el('companionToggle').click();
  el('companionPanel').querySelector('[data-page=chat]').click();
  el('acInput').focus({preventScroll:true});
 }
 el('stage').addEventListener('orange-select',talkToCat);
 window.addEventListener('storage',event=>{
   if(event.key!==storage||!event.newValue)return;
   const saved=load();
   if(saved.token!==data.token)return;
   Object.assign(data,{gear:saved.gear,props:saved.props,points:saved.points,cups:saved.cups,smokes:saved.smokes});
   bar.update();spectators.tray.refresh();if(room?.selfId)void profile();
 });
 const share=roomSharing(media,send,notify);
 function voiceStatus(){
  const active=!!me()?.mic;
  el('roomMic').lastChild.textContent=active?'关闭语音':'开启语音';
  el('roomMic').setAttribute('aria-pressed',String(active));
  el('roomMenu').classList.toggle('mic-on',active);
  el('roomMenu').title=active?'更多功能 · 麦克风已开启':'更多功能';
 }
 click('roomMic',()=>voice.toggle());
 click('roomPredict',()=>companion.predict());
 function profile(){return send({kind:'profile',token:data.token,props:data.props,pals:Object.keys(data.pals),name:data.name});}
 function visit(page){
   tab=page;
   for(const b of el('fanNav').children){
     const on=b.dataset.tabF===page;
     b.setAttribute('aria-pressed',String(on));el('f-'+b.dataset.tabF).hidden=!on;
   }
   el('fanScroll').scrollTop=0;
   if(page==='match'){renderMatch();if((!feed||Date.now()-feed.loaded>60000)&&(!match||match.phase==='end'))void readFeed();}
   if(page==='team')renderTeam();
   if(page==='me')renderMe();
   if(page==='social'){renderPeople();delete toggle.dataset.ping;}
   if(page==='explore'){spectators.tray.disarm();ensureMap();}
   el('tryOn').hidden=true;
   map?.visible(page==='explore'&&!panel.hidden);
 }
 function ensureMap(){
   if(!map){
     map=plaza(el('fMap'),i=>{nearIndex=i;text('fVisit','进入'+locations[i]);},station,id=>{
       filter='charm';visit('me');
       el('fShop').querySelector('[data-item="'+id+'"] .try-gear').click();
     },(kind,n)=>{
       if(kind==='cat')return talkToCat();
       if(kind==='drink')return bar.single(true);
       if(kind==='dress')el('teamToggle').click();
       else if(kind==='trophy'){
         const title=['铜杯','银杯','冠军金杯','银杯','铜杯'][n-1];
         notify(title+' · 已收藏 '+data.tickets.length+' 张观赛纪念票');
         map.celebrate('cheer');
       }else el('fStation').querySelector('button')?.click();
     },{send:pose=>room?.selfId&&controls().fan({kind:'plaza',...pose}),
        cancel:()=>spectators.tray.disarm(),select:(id,point)=>spectators.choose(id,point)});
     syncPlaza();
     locations.forEach((name,i)=>el('fDestinations').append(button(name,()=>station(i))));
   }
 }
 function open(page){
   if(panel.hidden)toggle.click();
   visit(page);
 }
 for(const b of el('fanNav').children)b.onclick=()=>visit(b.dataset.tabF);
 new MutationObserver(()=>{if(panel.hidden)map?.visible(false);else visit(tab);}).observe(panel,{attributes:true,attributeFilter:['hidden']});
 click('plazaShortcut',()=>open('explore'));
 click('acToFan',()=>open('match'));
 click('fanToAc',()=>el('companionToggle').click());
 click('fanScore',()=>open('match'));
 click('seatCat',talkToCat);
 click('fDress',()=>el('teamToggle').click());
 click('fVisit',()=>station(nearIndex));
 click('fBack',()=>station(null));
 function station(i){
   map?.arrive(i);
   el('fBack').hidden=i===null;
   el('fVisit').hidden=el('fDestinations').hidden=i!==null;
   text('fPlace',i===null?'球迷广场':locations[i]);
   const hints=['点通道入场，点更衣柜换装','点椅子坐下，每杯 1 积分 · E 入座 / 起身，R 举杯',
     '点头饰试穿，点球衣换装','点奖杯查看收藏','点沙发坐下，茶几酒水每杯 1 积分',
    '点篮球场开始篮球2v2组队赛 · E 开始','点足球场开始足球3v3组队赛可当门将 · E 开始','点椅子入座，点电脑加入八角笼','点阿橙拍合影'];
   el('f-explore').querySelector('p').textContent=i===null?'点击展位进入 · 点地面或用 WASD、方向键走动':hints[i];
   el('fanScroll').scrollTop=0;
   const host=el('fStation');host.replaceChildren();
   if(i===null)return;
   const travel=(kind,practice=false)=>{
     const started=controls().play(kind,()=>{
       open('explore');
       el('fMap').querySelector('canvas').focus({preventScroll:true});
     },practice);
     if(started)panel.hidden=true;
     else notify('暂时无法进场，请检查房间连接或等待入座完成。');
   };
   let confirmLobby=false;
   const actions=[
     ()=>{map.celebrate(data.celebration||'cheer');effects('wave');notify('欢迎入场，'+(data.name||'球迷')+'！');},
     ()=>el('chatToggle').click(),
     ()=>{visit('me');el('fStore').scrollIntoView({block:'start'});},
     ()=>{visit('me');el('fTickets').scrollIntoView({block:'nearest'});},
     ()=>{const entry=window.ARENA_ENTRY,source=room.source||entry||{};
       const next=boxSource(source,confirmLobby||media.film()?.source.kind==='file');
       if(next.platform==='stand'&&next.roomId==='lobby'&&!confirmLobby){
         confirmLobby=true;
         const hint=row.querySelector('p');
         hint.setAttribute('role','status');
         hint.textContent='将离开当前厅。新包厢从选台开始，不带入本地影片或私人链接。';
         row.querySelector('button').textContent='确认新建包厢';
         return;
       }
       join({mode:'host',room:crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,'0').toUpperCase(),
         theme:room.theme,capacity:6,...next});},
     ()=>travel('basketball'),()=>travel('football'),()=>travel('esports'),()=>map.photo()
   ];
    const labels=['播放入场动作','进入同房聊天','挑选装扮','查看纪念票','新建私人好友房','篮球 2v2','足球 3v3','加入八角笼','保存和阿橙的合影'];
   const row=card(host,locations[i],i===4?'将离开当前观赛厅，创建有独立邀请码的 6 人包厢。':'',button(labels[i],actions[i]));
   if(i===5||i===6){
     const practice=button(i===5?'投篮练习':'点球练习',()=>travel(i===5?'basketball':'football',true));
     practice.dataset.practice=i===5?'basketball':'football';
     row.append(practice);
   }

 }
 function effects(kind,red=true){
   const fx=el('fanLights');fx.replaceChildren();
   fx.style.setProperty('--fan-color',red?'#ff6947aa':'#4a9effbc');
   delete fx.dataset.fx;
   void fx.offsetWidth;fx.dataset.fx=kind;
   const symbols={flag:'⚑',wave:'🙌',sing:'♫',three:'+3',wipe:'ACE',round:'★',high:'🙌',hug:'🫂',cup:'🥂',goal:'✦'};
   if(kind!=='final')for(let i=0;i<15;i++){
     const star=line('i',symbols[kind]||'✦');
     star.style.cssText='left:'+i*6.7+'%;animation-delay:'+(kind==='wave'?i*.055:Math.random()*.4)+'s;color:'+(i%2?(red?'#ff765a':'#5eb9ff'):'#ffd766');
     fx.append(star);
     star.onanimationend=()=>star.remove();
   }
   if(!document.body.classList.contains('watch-focus')&&!el('mute').matches('[aria-pressed=true]')&&(kind==='final'||kind==='sing')){
     try{
       signalAudio??=new AudioContext();
       void signalAudio.resume();
       const notes=kind==='sing'?[392,392,523,494,440,392]:[85,65,85,65];
       notes.forEach((note,i)=>{
         const at=signalAudio.currentTime+i*.29,osc=signalAudio.createOscillator(),gain=signalAudio.createGain();
         osc.frequency.value=note;gain.gain.setValueAtTime(.045,at);gain.gain.exponentialRampToValueAtTime(.0001,at+.26);
         osc.connect(gain).connect(signalAudio.destination);osc.start(at);osc.stop(at+.27);
       });
     }catch{}
   }
 }
 function group(type){
   const action=type==='sing'?'clap':type==='hug'?'hug':type==='cup'?'toast':type==='high'?'high':'cheer';
   const id=room.selfId;
   people.forEach((p,i)=>setTimeout(()=>{if(id===room?.selfId)arena?.react(action,p.id,p.id===id);},type==='wave'?i*95:0));
   crowd.react(type==='sing'?'clap':'cheer');
 }
 function updateRoom(next){
   if(room&&(room.scope!==next.scope||room.capacity!==next.capacity||room.theme!==next.theme||next.status==='connecting'))leave();
   const changed=next.selfId&&next.selfId!==room?.selfId;
   room=next;
   share.room(next);
   toggle.hidden=false;
   if(changed){
     el('fSport').value=next.theme;
     el('fName').value=data.name||'';
     void profile();
     if(data.celebration){
       effects('wave');
       const id=next.selfId;
       setTimeout(()=>{if(id===room?.selfId)controls().send('reaction',{type:data.celebration});},460);
     }
   }
   followFriend();
   if(!panel.hidden&&tab==='social')renderPeople();
   syncPlaza();voice.sync(room,people);
 }
 function leave(){
   linkRequest?.abort();linkRequest=null;
   clearTimeout(gazeTimer);focusCat(false);
   bar.clear();share.clear();spectators.clear();voice.stop();recognition?.abort();window.speechSynthesis?.cancel();
   if(map)station(null);lastDuel=0;room=match=record=null;el('fStation').replaceChildren();el('fFinal').replaceChildren();el('fMvp').value=el('fPredName').value='';people=[];online=[];board={};followFrom=null;
   clearInterval(roundTick);clearTimeout(toastTimer);
   panel.hidden=toggle.hidden=el('fanScore').hidden=el('fanToast').hidden=true;
   el('fanLights').replaceChildren();el('fRequests').replaceChildren();delete toggle.dataset.ping;
   socialKey='';peopleCards.clear();delete socialTab.dataset.count;
   el('fPeople').replaceChildren();el('fFriends').replaceChildren();el('fShareFallback')?.remove();
   positions.clear();map?.visible(false);syncPlaza();tab='match';
   voiceStatus();companion.unlink();
 }
 function receive(msg){
   if(msg.type==='playback'){share.playback(msg);return;}
   if(msg.type==='plaza'){
    if(msg.id===room?.selfId)return;
    if(positions.has(msg.id)!==!!msg.pose)arena?.away(msg.id,!!msg.pose);
    if(msg.pose)positions.set(msg.id,msg.pose);else positions.delete(msg.id);
    syncPlaza();return;
   }
   if(['flight','land','gesture','cage','cageResult'].includes(msg.type)){spectators.receive(msg);return;}
   if(msg.type==='screenSignal'){share.signal(msg);return;}
   if(msg.type==='signal'){voice.signal(msg);return;}
   if(msg.type==='online'){online=msg.ids;renderPeople();return;}
   if(msg.type==='board'){
     const old=match;
     board=msg;people=msg.people;match=msg.match;
     for(const player of room.players){
       const p=people.find(p=>p.id===player.id);
       if(p)player.name=p.name;
     }
     voiceStatus();
     arena?.refreshNames?.();
     for(const id of positions.keys())if(!people.some(p=>p.id===id))positions.delete(id);
     syncPlaza();
     spectators.update(room.selfId,people);
     for(const request of el('fRequests').querySelectorAll('[data-peer]')){
       if(!people.some(p=>p.id===request.dataset.peer)){request.remove();requestBadge();}
     }
     share.sync(msg.share,room.selfId,people,msg.cast);
     voice.sync(room,people);
     if(match&&(!old||old.session!==match.session)){
       record={session:match.session,started:Date.now(),botHits:0,botTotal:0,events:[],botPick:roomPick(match.session).side,botWinner:'',highlight:'',final:false};
       if(match.phase==='pre')record.botWinner=roomPick(match.session+'赛果').side;
       if(match.phase==='end')record.final=true;
       el('fMvp').value=el('fPredName').value='';
     }
     if(match&&(!old||old.session!==match.session||old.a!==match.a||old.b!==match.b||old.clock!==match.clock||old.phase!==match.phase||msg.event==='wipe'||msg.event==='half'||old.updated!==match.updated)){
       for(const [id,n] of [['fA',match.a],['fB',match.b],['fMinute',Math.floor(match.seconds/60)]])el(id).value=n;
       companion.sync(match);
       liveEvent(msg,old?.session===match.session?old:null);
     }else if(!match&&old)companion.unlink();
     followFriend();
     if(msg.event==='roundEnd'){
       const diff=msg.round.red-msg.round.blue;
       notify(diff===0?'应援挑战平局！':(diff>0?'红方':'蓝方')+'赢得应援挑战！');
       effects('round',diff>0);
     }
     renderMatch();renderTeam();
     if(!panel.hidden&&tab==='social')renderPeople();
     return;
   }
   if(msg.type==='chant'){
     effects(msg.value,msg.side!=='blue');group(msg.value);
     notify(msg.from.name+' 发起了'+({wave:'人浪',flag:'挥旗',sing:'合唱'}[msg.value]));
     return;
   }
   social(msg);
 }
 function liveEvent(msg,old){
   const m=match;
   if(!old){if(m.phase!=='end')comment('一起看 '+m.left+' 对 '+m.right+'！'+(m.source==='演示'?'这是演示赛。':''));return;}
   const event=msg.event,score=msg.side,red=score==='red',own=!side()||side()===score;
   const duration=m.sport==='basketball'?48:90;
   if(m.sport!=='esports'&&m.phase==='live'&&m.seconds>=(duration-1)*60&&old.seconds<(duration-1)*60){
     effects('final');comment('常规时间最后一分钟，盯紧每次球权！');
   }
   if(m.a!==old.a||m.b!==old.b){
     if(score){
       record.botTotal++;if(score===record.botPick)record.botHits++;
       record.events.push(score);
       record.botPick=roomPick(m.session,record.events).side;
     }
     const desc=m.metric==='kills'?'击杀数更新':msg.clutch?'关键领先':msg.overturn?'逆转领先':event==='three'?'三分命中':m.sport==='football'?'进球':m.sport==='esports'?'拿下一局':'得分';
     const fact=(score?team(m,score)+' '+desc:'比分更新')+'，'+m.a+' 比 '+m.b+'！';
     const weight=msg.clutch?4:msg.overturn?3:event==='three'?2:1;
     if(!record.highlight||weight>=(record.weight||0)){record.highlight=m.clock+' · '+fact;record.weight=weight;}
     const phrase={'专业解说':'留意下一波攻防转换。','激情球迷':'全场站起来！','毒舌损友':'刚才谁说稳了？','温柔陪伴':'深呼吸，一起慢慢看。'}[data.persona];
     const duel=red?'阿橙：红方拿下！\n阿蓝：先别急着庆祝。':'阿蓝：蓝方漂亮！\n阿橙：下一波见。';
     comment(fact+' '+phrase,own?'cheer':'sad');
     if(data.auto&&data.duel&&score&&!msg.ended&&Date.now()-lastDuel>20000){
       lastDuel=Date.now();
       void companion.rivalry(fact).then(response=>{
         if(data.duel&&match?.session===m.session&&match.phase!=='end'&&m.a===match.a&&m.b===match.b)comment(response||duel);
       });
     }
     effects(event==='three'?'three':'goal',red);group('wave');
     if(m.sport==='football')crowd.react('flare');
   }
   if(event==='wipe'){effects('wipe');group('wave');comment('团灭！看看这波能换到多少地图资源。','cheer');}
   if(event==='half'||m.halftime&&!old.halftime)comment('中场休息，来应援页比一场十秒声浪吧！');
   if(msg.ended&&!record.final){
     record.final=true;
     if(record.botWinner){record.botTotal++;if(record.botWinner===(m.a===m.b?'draw':m.a>m.b?'red':'blue'))record.botHits++;}
     const ticket=recap(m,me(),people,record);
     if(!data.tickets.some(t=>t.session===m.session)){
       data.tickets.unshift(ticket);data.tickets.length=Math.min(data.tickets.length,60);
       data.points+=ticket.earned;save();bar.update();
       if(!panel.hidden&&tab==='me')renderCollection();
     }
     effects('round',m.result?m.result==='red':m.a>=m.b);
     comment('全场结束！'+title(m)+'。'+ticket.review+' 纪念票已保存。','cheer');
     if(data.auto)void companion.review(ticket).then(ok=>{
       if(!ok)return;save();
       if(el('fFinal').dataset.id===ticket.session){
         el('fFinal').replaceChildren();ticketCard(el('fFinal'),ticket);
       }
     });
   }
 }

 async function readFeed(){
   if(loading)return;
   loading=true;text('fFeedNote','正在读取 ESPN 英超和 NBA 赛程…');
   try{
     const res=await fetch('/arena-live');
     if(!res.ok)throw Error();
     feed=await res.json();feed.loaded=Date.now();
     const zone=el('fFeed');zone.replaceChildren();
     const order={live:0,pre:1,end:2};
     feed.games.sort((a,b)=>order[a.phase]-order[b.phase]||Date.parse(a.start)-Date.parse(b.start));
     for(const m of feed.games){
       const actions=[];
       if(m.phase!=='end'&&!m.stale)actions.push(button('全房跟看',()=>send({kind:'start',live:m.id})));
       if(m.phase==='pre'&&Date.parse(m.start)>Date.now()){
         actions.push(button('预约',()=>remind(m)));
         actions.push(button('约好友看',()=>{remind(m);open('social');notify('已预约，可在好友列表发出同看邀请。');}));
       }
       card(zone,m.phase==='pre'?m.left+' vs '+m.right:title(m),[m.league,date(m.start),m.clock,m.stale?'缓存':'',...m.stats].filter(Boolean).join(' · '),...actions);
     }
     text('fFeedNote','ESPN · '+feed.games.length+' 场 · 跟看后约 25 秒刷新一次。'+(feed.unavailable.length?feed.unavailable.join('、')+' 暂时不可用。':'')+' Dota 2 可在下方单独加载。');
   }catch{feed=null;text('fFeedNote','暂时无法读取赛程，可以手动记分或体验演示赛。');}
   finally{loading=false;}
 }
 function remind(m){
   if(!data.reminders.some(r=>r.id===m.id))data.reminders.push({id:m.id,start:m.start,name:m.left+' vs '+m.right});
   save();notify('已预约。保持页面打开，开赛前 5 分钟提醒你。');
 }
 setInterval(()=>{
   for(const r of data.reminders){
     const left=Date.parse(r.start)-Date.now();
     if(!r.done&&left<=300000&&left>=-60000){
       r.done=true;save();notify(r.name+' 即将开始！',10000);say(r.name+' 即将开始！');
     }
   }
 },15000);
 click('fRefresh',readFeed);
 click('fDota',async()=>{
   const zone=el('fDotaFeed');zone.replaceChildren(line('p','正在请求 OpenDota…'));
   try{
     const res=await fetch('/arena-esports'),d=await res.json();
     if(d.unavailable)throw Error();
     zone.replaceChildren();
     for(const m of d.games){
       const actions=m.stale?[]:[button('全房跟看',()=>send({kind:'start',live:m.id}))];
       card(zone,title(m),m.league+' · '+m.clock+' · '+(m.stale?'数据过期':'更新于 '+date(m.updated)),...actions);
     }
     if(!d.games.length)zone.append(line('p','目前没有双方具名的实时对局。'));
   }catch{zone.replaceChildren(line('p','OpenDota 暂时不可用，稍后可重试。'));}
 });

 function start(demo){
   const sport=value('fSport');
   void send({kind:'start',sport,demo,left:demo?'赤焰队':value('fLeft')||'红队',right:demo?'蓝鲸队':value('fRight')||'蓝队'});
 }
 click('fStart',()=>start(false));click('fDemo',()=>start(true));
 function score(event){
   if(match)void send({kind:'score',session:match.session,a:+value('fA'),b:+value('fB'),minute:+value('fMinute'),event,mvp:value('fMvp')});
 }
 for(const [id,event] of Object.entries({fUpdate:'',fHalf:'half',fWipe:'wipe',fStop:'stop',fEnd:'end'}))click(id,()=>score(event));
 function pick(key,value){
   void send({kind:'pick',session:match.session,key,value});
 }
 click('fPredMvp',()=>pick('mvp',value('fPredName')));
 function renderMatch(){
   const m=match,p=me();
   el('fanScore').hidden=!m||m.phase==='end';
   el('fGame').hidden=!m;el('fNew').hidden=!!m&&m.phase!=='end';
   if(!m||!p)return;
   const lastMinute=m.phase==='live'&&m.sport!=='esports'?(m.sport==='football'?5400:2880)-m.seconds:-1;
   const countdown=lastMinute>=0&&lastMinute<=60?' · 剩余 '+lastMinute+' 秒':'';
   text('fanScore',m.source+' · '+title(m)+' · '+m.clock+countdown+(m.stale?' · 数据延迟':''));
   if(panel.hidden||tab!=='match')return;
   const end=m.phase==='end';
   text('fScore',title(m));
   text('fSource',[m.source,m.league||sportLabel[m.sport],end?'完赛':m.clock+countdown,m.updated?'更新于 '+date(m.updated):'',m.stale?'数据延迟':''].filter(Boolean).join(' · '));
   text('fStats',m.stats?.join(' · ')||'');
   text('fOwner',end?'':m.owner===p.id?'你是本场发起人':'发起人 · '+(people.find(x=>x.id===m.owner)?.name||''));
   el('fManage').hidden=end||m.owner!==p.id;
   el('fManual').hidden=['ESPN','OpenDota'].includes(m.source);el('fWipe').hidden=m.sport!=='esports';el('fElapsed').hidden=m.sport==='esports';
   el('fPicks').hidden=end;
   const labels={winner:'胜负',next:m.metric==='kills'?'下次击杀':m.sport==='esports'?'下一局':'下次得分',mvp:'MVP'};
   for(const [slot,key] of [['fWinner','winner'],['fNext','next']]){
     el(slot).replaceChildren();
     if(p.guesses[key]||key==='winner'&&m.phase!=='pre')continue;
     el(slot).append(line('small',labels[key]));
     for(const t of key==='winner'&&m.sport==='football'?['red','draw','blue']:['red','blue']){
       const b=button(team(m,t),()=>pick(key,t));b.dataset.choice=t;el(slot).append(b);
     }
   }
   el('fMvpPick').hidden=['ESPN','OpenDota'].includes(m.source)||!!p.guesses.mvp;
   text('fMyPicks',Object.entries(p.guesses).map(([k,v])=>labels[k]+' · '+(k==='mvp'?v:team(m,v))).join(' / '));
   text('fBot','阿橙猜'+labels.next+'是'+team(m,record.botPick)+'。'+roomPick(m.session,record.events).reason+'。'+(record.botWinner?'开场盲猜赛果为'+team(m,record.botWinner)+'胜。':''));
   const list=el('fRanking');list.replaceChildren();
   const scores=people.map(n=>[n.name,n.points,n.hits,n.total]);
   scores.push(['阿橙',record.botHits*10,record.botHits,record.botTotal]);
   scores.sort((a,b)=>b[1]-a[1]).forEach(([name,points,hits,total],i)=>list.append(line('p',(i+1)+' · '+name+'　'+points+' 分　猜中 '+hits+'/'+total)));
   const final=el('fFinal');
   if(final.dataset.id!==m.session||end&&!final.children.length){
     final.replaceChildren();final.dataset.id=m.session;
     const ticket=data.tickets.find(t=>t.session===m.session);
     if(ticket)ticketCard(final,ticket);
   }
 }
 for(const [id,value] of [['fRed','red'],['fBlue','blue'],['fNeutral','']])click(id,()=>send({kind:'side',side:value}));
 for(const [id,value] of [['fWave','wave'],['fFlag','flag'],['fSing','sing']])click(id,()=>send({kind:'chant',value}));
 function renderTeam(){
   const {red=0,blue=0}=board.noise||{};
   text('fRed',match?.left||'红方');text('fBlue',match?.right||'蓝方');
   for(const [id,v] of [['fRed','red'],['fBlue','blue'],['fNeutral','']])el(id).setAttribute('aria-pressed',String(side()===v));
   text('fNoise','红方 '+red+'　/　蓝方 '+blue);
   el('fMeter').firstChild.style.width=(red+blue?100*red/(red+blue):50)+'%';
   clearInterval(roundTick);
   const tick=()=>{
     const r=board.round,left=Math.max(0,Math.ceil(((r?.until||0)-Date.now())/1000));
     text('fCounter',r?'红方 '+r.red+' · 蓝方 '+r.blue+'　'+(left?left+' 秒':'已结束'):'');
     text('fBattle',left?'点击应援 +1':'发起应援挑战');
     if(!left)clearInterval(roundTick);
   };
   if(board.round?.until>Date.now())roundTick=setInterval(tick,250);
   tick();
 }
 click('fBattle',()=>{
   if(!side()){notify('先选择红方或蓝方。');return;}
   void send({kind:board.round?.until>Date.now()?'tap':'round'});
 });
 el('fPersona').value=data.persona;
 el('fPersona').onchange=()=>{data.persona=value('fPersona');save();};
 for(const [id,key] of [['fSpeak','speak'],['fAuto','auto'],['fDuel','duel'],['fCat','cat']]){
   const label=el(id).textContent;
   function update(){text(id,label+' · '+(data[key]?'开':'关'));el(id).setAttribute('aria-pressed',String(!!data[key]));}
   update();
   click(id,()=>{
     data[key]=!data[key];save();update();
     if(key==='cat'){el('seatCat').hidden=!data.cat;arena?.catEnabled(data.cat);drawCat();}
     if(key==='speak'){
       if(data.speak)say('我在，今天一起看！');else window.window.speechSynthesis?.cancel();
     }
   });
 }
 arena?.catEnabled(data.cat);
 click('acListen',()=>{
   if(recognition){recognition.stop();return;}
   const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
   if(!Speech){notify('此浏览器不支持语音识别，仍可打字聊天。');return;}
   const input=new Speech();recognition=input;input.lang='zh-CN';
   input.onresult=e=>{if(input===recognition&&!el('companionPanel').hidden)void companion.ask(e.results[0][0].transcript);};
   input.onend=()=>{recognition=null;text('acListen','说话');};
   input.onerror=e=>{if(e.error!=='aborted')notify('没有听清，请检查语音权限和网络。');};
   text('acListen','停止');input.start();
 });
 new MutationObserver(()=>{if(el('companionPanel').hidden)recognition?.abort();}).observe(el('companionPanel'),{attributes:true,attributeFilter:['hidden']});

 el('nickname').value=data.name||'';
 function rename(name){
   data.name=name.slice(0,12);
   el('nickname').value=el('fName').value=data.name;
   save();
   if(room)void profile();
   notify(data.name?'昵称已更新为 '+data.name:'已恢复默认昵称');
 }
 el('nicknameForm').onsubmit=e=>{e.preventDefault();rename(value('nickname'));};
 click('fRename',()=>rename(value('fName')));
 click('fMic',()=>voice.toggle());
 click('fLink',async()=>{
   const entry=window.ARENA_ENTRY;
   if(!entry||solo||!room?.selfId)return;
   const session=room.selfId;
   linkRequest?.abort();
   const request=linkRequest=new AbortController();
   const local=localHost(location.hostname);
   const {share}=local?await readSharing(request):{};
   if(request!==linkRequest||session!==room?.selfId||window.ARENA_ENTRY!==entry||document.hidden)return;
   const url=inviteURL(entry,room,share);
   if(!url)return notify('暂时无法生成邀请链接，请重新入厅。');
   try{
     await navigator.clipboard.writeText(url);
     if(request!==linkRequest||session!==room?.selfId)return;
     el('fShareFallback')?.remove();
     notify(share?'已复制同网邀请链接。':local?'已复制本机链接。其他设备请先开启同网分享。':'已复制本房间链接。');
   }
   catch{
     if(request!==linkRequest||session!==room?.selfId)return;
     if(entry.room){el('standInvite').click();return;}
     let field=el('fShareFallback');
     if(!field){
       field=document.createElement('input');field.readOnly=true;
       field.id='fShareFallback';field.setAttribute('aria-label','公共厅邀请链接');
       el('fLink').parentElement.after(field);
     }
     field.value=url;field.focus();field.select();
     notify('已选中邀请链接，请按复制键或长按复制。');
   }
 });
 function sitNear(id){
   const current=arena?.state();
   if(!current){notify('3D 观赛开启后才能选座。');return false;}
   if(current.transitioning||current.destination||el('autoSeat').disabled){
     notify('等当前入座或离座结束后再试。');return false;
   }
   const seats=seatsForRoom(room.capacity);
   const occupied=new Set(room.players.map(p=>p.seatId));
   const other=room.players.find(p=>p.id===id);
   const target=seats.find(s=>s.label===other?.seatId);
   if(!target){notify('对方已离座，请重新邀请。');return false;}
   const near=seats.filter(s=>s.row===target.row&&Math.abs(s.column-target.column)===1);
   if(near.some(s=>s.label===current.seatedSeat)){
     panel.hidden=true;notify('你们已经坐在一起了。');return true;
   }
   if(!near.some(s=>!occupied.has(s.label))){
     notify('相邻座位已满，可稍后再试。');return false;
   }
   panel.hidden=true;controls().autoSeat(id);return true;
 }
 function followFriend(){
   if(!followFrom||!me()||!room.players.some(p=>p.id===followFrom&&p.seatId))return;
   const id=followFrom;followFrom=null;sitNear(id);
 }
 function addFriend(from){
   data.pals[from.uid]=from.name;save();void profile();
   renderPeople();
   notify('已和 '+from.name+' 成为好友。');
 }
 function requestBadge(){
   const n=el('fRequests').childElementCount;
   if(n)socialTab.dataset.count=n>9?'9+':String(n);
   else {delete socialTab.dataset.count;delete toggle.dataset.ping;}
 }
 function social(msg){
   const {type,from}=msg;
   if(type==='accept'){addFriend(from);return;}

   const message={friend:'请求添加你为好友',sit:'邀请你坐到旁边',invite:'邀请你一起看比赛',appointment:'邀请你一起预约比赛'}[type];
   if(!message)return;
   const key=type+'-'+from.id+(msg.game?.id||'');
   for(const row of el('fRequests').children)if(row.dataset.request===key)return;
   const remove=()=>{node.remove();requestBadge();};
   const accept=async()=>{
     if(type==='friend'){
       if(!await send({kind:'accept',target:from.id}))return;
       addFriend(from);
     }
     if(type==='sit'&&!sitNear(from.id))return;
     if(type==='invite'){
       if(people.some(p=>p.id===from.id)){if(!sitNear(from.id))return;}
       else {join(msg.entry);followFrom=from.id;}
     }
     if(type==='appointment')remind(msg.game);
     remove();
   };
   const node=card(el('fRequests'),from.name+' '+message,msg.game?msg.game.left+' vs '+msg.game.right+' · '+date(msg.game.start):'',button('接受',accept),button('忽略',remove));
   node.dataset.request=key;
   if(type==='friend'||type==='sit')node.dataset.peer=from.id;
   requestBadge();
   if(!panel.hidden&&tab==='social')notify(from.name+' '+message+'。');
   else {toggle.dataset.ping='';notify(from.name+' '+message+'，请在球迷中心的好友页查看。');}
 }
 function renderPeople(){
   if(solo||panel.hidden||tab!=='social'||!room)return;
   const latest=JSON.stringify([room.selfId,people.map(p=>[p.id,p.name,p.uid,p.mic,p.side]),
     room.players.map(p=>[p.id,p.seatId,p.seated]),data.pals,online,data.reminders]);
   if(socialKey===latest)return;
   socialKey=latest;peopleCards.clear();
   const area=el('fPeople'),friends=el('fFriends');
   area.replaceChildren();friends.replaceChildren();
   text('fMic',me()?.mic?'关闭空间语音':'开启空间语音');
   el('fMic').setAttribute('aria-pressed',String(!!me()?.mic));
   for(const p of people){
     if(p.id===room?.selfId)continue;
     const who=room.players.find(u=>u.id===p.id);
     const actions=[];
     if(!data.pals[p.uid]&&p.uid!==me()?.uid){
       const add=button('加好友',async()=>{if(await send({kind:'friend',target:p.id}))notify('已发送请求。');});
       add.className='fan-add';actions.push(add);
     }
     const near=button('邀坐身旁',async()=>{
       if(!arena?.state().seatedSeat){notify('先入座，再邀请好友。');return;}
       if(await send({kind:'sit',target:p.id}))notify('已发送邻座邀请。');
     });
     near.className='fan-near';actions.push(near);
     for(const value of ['击掌','拥抱','碰杯','八角笼'])actions.push(button(value==='碰杯'?'碰杯 · 2 积分':value,()=>spectators.act(p,value)));
     actions.push(button('扔东西',()=>spectators.choose(p.id)));
     const row=card(area,p.name,(who?.seatId||'过道')+(p.mic?' · 语音中':''),...actions);
     row.classList.add('fan-peer');row.tabIndex=-1;
     if(data.pals[p.uid])row.firstChild.append(line('small','好友'));
     peopleCards.set(p.id,row);
   }
   if(!area.children.length)area.append(line('p','还没有其他观众，复制链接邀请好友同看。'));
   for(const [uid,name] of Object.entries(data.pals)){
     const actions=[];
     const active=people.find(p=>p.uid===uid);
     if(online.includes(uid)){
       if(active)actions.push(button('查看名片',()=>viewPeer(active.id)));
       else actions.push(button('邀请同看',async()=>{if(await send({kind:'invite',uid}))notify('邀请已发送。');}));
       for(const r of data.reminders.filter(r=>Date.parse(r.start)>Date.now()).slice(0,3))
         actions.push(button('约 '+r.name,async()=>{if(await send({kind:'appointment',uid,live:r.id}))notify('已发送预约邀请。');}));
     }
     actions.push(button('移除',()=>{delete data.pals[uid];save();void profile();renderPeople();}));
     card(friends,active?.name||name,active?'同场在线':online.includes(uid)?'在线':'离线',...actions);
   }
   if(!friends.children.length)friends.append(line('p','双方确认后即可跨房间邀请。'));
 }
 let filter='all';
 const shopTabs={all:'全部',props:'投掷道具',...slots,owned:'已拥有'};
 for(const [key,label] of Object.entries(shopTabs)){
   const b=button(label,()=>{filter=key;el('tryOn').hidden=true;renderStore();el('fStore').scrollIntoView({block:'start'});});
   b.dataset.key=key;el('storeTabs').append(b);
 }
 el('tryOn').querySelector('button').onclick=()=>{el('tryOn').hidden=true;};
 function renderStore(){
   text('storePoints',data.points+' 积分');
   for(const b of el('storeTabs').children)b.setAttribute('aria-pressed',String(b.dataset.key===filter));
   const host=el('fShop');host.replaceChildren();
   const appearance=window.ARENA_APPEARANCE||{};
   for(const {id,name,cost,slot,icon} of goods){
     const owned=data.gear.includes(id);
     if(filter!=='all'&&(filter==='owned'?!owned:filter!==slot))continue;
     const action=slot==='celebration';
     const active=(action?data:appearance)[slot]===id;
     const row=line('div','');row.className='gear';row.dataset.item=id;
     const preview=button(icon,()=>{
       if(!action&&slot!=='charm'&&hasFixedAppearance(appearance.style)){
         notify('当前角色使用固定服装，请先切换为普通球迷。');return;
       }
       ensureMap();
       el('tryOn').hidden=false;
       map.preview(el('tryOn').querySelector('canvas'),action?appearance:{...appearance,[slot]:id},action?id:'stand');
       text('tryName',name);
       const apply=el('tryBuy');apply.textContent=buy.textContent;
       apply.onclick=()=>buy.click();
       el('tryOn').scrollIntoView({block:'center'});
     });
     preview.className='try-gear';
     preview.title=action?'预览动作':'试穿';preview.setAttribute('aria-label',preview.title+name);
     const buy=button(active?'卸下':owned?'装备':cost+' 积分兑换',()=>{
       if(!active&&!action&&slot!=='charm'&&hasFixedAppearance(appearance.style)){
         notify('当前角色使用固定服装，请先切换为普通球迷。');return;
       }
       if(!owned){
         if(data.points<cost){notify('积分不足，完赛和猜中比赛都可以获得积分。');return;}
         data.gear.push(id);data.points-=cost;bar.update();
       }
       if(action)data[slot]=active?'':id;
       else equip(slot,active?'':id);
       save();renderMe();el('tryOn').hidden=true;
       notify(name+(active?'已卸下':owned?'已装备':'已兑换并装备'));
     });
     buy.setAttribute('aria-pressed',String(active));
     row.append(buy,preview,line('strong',name));host.append(row);
   }
   for(const item of items){
     const owned=!item.cost||data.props.includes(item.id);
     if(!['all','props'].includes(filter)&&!(filter==='owned'&&owned))continue;
     const row=line('div','');row.className='gear';row.dataset.item='prop-'+item.id;
     const buy=button(owned?'使用':item.cost+' 积分解锁',async()=>{
       if(data.props.includes(item.id)||!item.cost){
        panel.hidden=true;spectators.tray.arm(item);return;
       }
       if(data.points<item.cost){notify('积分不足，完赛和猜中比赛可以获得积分。');return;}
       data.points-=item.cost;data.props.push(item.id);save();bar.update();
       spectators.tray.refresh();renderStore();
       await profile();notify(item.name+' 已永久解锁，之后投掷免费');
     });
     row.append(buy,line('span',item.icon),line('strong',item.name));host.append(row);
   }
   if(!host.children.length)host.append(line('p','兑换后，装扮会收藏在这里。'));
 }
 click('fRemember',()=>{data.club=value('fClub');data.star=value('fStar');save();notify('已更新阿橙的记忆。');});
 function renderMe(){
   el('fClub').value=data.club||'';el('fStar').value=data.star||'';
   renderStore();renderCollection();
 }
 function renderCollection(){
   const total=data.tickets.length;
   profileName.textContent=data.name||me()?.name||'看台球迷';
   ticketJump.hidden=!total;
   ticketJump.textContent='查看我的纪念票 · '+total+' 张';
   text('fLevel','LV '+(1+Math.floor(total/3))+'  /  '+(total>9?'金牌球迷':total>2?'看台常客':'新晋球迷'));
   text('fPoints',data.points+' 积分  ·  '+total+' 张纪念票');
   text('fBadges',[total?'首场纪念':'完赛领取首枚徽章',data.tickets.some(t=>t.hits)?'预言家':'',data.tickets.some(t=>t.cheers>=5)?'声浪担当':''].filter(Boolean).join('  ·  '));
   const tickets=el('fTickets');tickets.replaceChildren();
   for(const t of data.tickets){
     const row=card(tickets,t.title,date(t.started)+' · '+t.source);
     row.append(button('查看纪念票',()=>{if(!row.querySelector('canvas'))ticketCard(row,t);}));
   }
   if(!total)tickets.append(line('p','在比赛页完成一场跟看，自动收藏赛后报告。'));
   const reminders=el('fReminders');reminders.replaceChildren();
   for(const r of data.reminders)card(reminders,r.name,date(r.start),button('取消预约',()=>{data.reminders=data.reminders.filter(m=>m!==r);save();renderMe();}));
   if(!data.reminders.length)reminders.append(line('p','去比赛页预约，保持页面打开即可收到提醒。'));
 }
 let gazeTimer;
 function focusCat(active){arena?.catFocus(active);drawCat.focus(active);}
 companion.connect({
   listening(active){
     clearTimeout(gazeTimer);
     if(active)focusCat(true);
     else gazeTimer=setTimeout(()=>focusCat(false),2300);
   },
   prompt:()=>['解说风格：'+data.persona,data.club&&'喜欢的队：'+data.club,data.star&&'喜欢的球员：'+data.star,
     data.tickets.length&&'最近看过：'+data.tickets.slice(0,2).map(t=>t.title).join('、')].filter(Boolean).join('。'),
   answer:t=>{say(t);drawCat('talk');arena?.catAction('talk');},
   recall:t=>{
     if(/我叫什么|我的名字|我的昵称/.test(t))return data.name?'你的昵称是'+data.name+'。':'在首页「我的角色」里设置昵称，我就能认出你。';
     const pref=t.match(/^(?:记住[，,：:]?)?我(?:最)?喜欢的(球队|队伍|队|球员)(?:是|叫|为)\s*([^?？。！!，,]{1,24})[。！!]?$/);
     if(pref&&!/^(谁|哪支队|哪个)$/.test(pref[2].trim())){
       const key=pref[1]==='球员'?'star':'club';
       data[key]=pref[2].trim();el(key==='club'?'fClub':'fStar').value=data[key];save();
       return '记住啦，你喜欢的'+pref[1]+'是'+data[key]+'。';
     }
     if(/^(忘记|清除)(我的)?(喜好|偏好|喜欢的球队和球员)$/.test(t)){
       data.club=data.star=el('fClub').value=el('fStar').value='';save();return '已清除喜欢的球队和球员。';
     }
     if(/我喜欢的球员|我喜欢哪个球员/.test(t))return data.star?'你喜欢'+data.star+'！':'在球迷中心的「我的」里告诉我吧。';
     if(/我喜欢哪支队|我喜欢的球队|我喜欢的队/.test(t))return data.club?'你喜欢'+data.club+'！':'还没记下你最喜欢的球队。';
     if(/我看过|上次看了/.test(t))return data.tickets.length?'最近一起看了 '+data.tickets.slice(0,3).map(t=>t.title).join('、'):'一起看完第一场，我会留一张纪念票。';
   }
 });
 function pauseInteractions(){
   spectators.pause();
   clearTimeout(toastTimer);el('fanToast').hidden=true;
   el('fanLights').replaceChildren();
 }
 return {bar,quickProfile:()=>data.name?.trim()?{kind:'profile',token:data.token,name:data.name,pals:[]}:null,toss:()=>spectators.tray.arm(items[0]),room:updateRoom,leave,receive,side,choose:spectators.choose,pauseInteractions,move({id,position}){
   const p=room?.players.find(p=>p.id===id);if(p)p.position=position;voice.locate();
 },locate(pos){const p=room?.players.find(p=>p.id===room.selfId);if(p)p.position=pos;voice.locate();}};
}
