import {exposedBall} from './court-skills.mjs';
import {passingLane,footballOutlet} from './football-tactics.mjs'
import {passLead} from './football-motion.mjs'
import {toRim} from './hoops-play.mjs'
// Session-only, one anonymous report. No identifiers or gameplay video.
let lastReport='';
export const previousGame=()=>lastReport;
export function trainingLog(){
 let attempts=0,full=0,passes=0,lastFlight,hit=0,dodge=0,taken=0,blocks=0,parries=0,lastImpact;
 return {
   court(g,me){
     const f=g.ball.flight;
     if(!f||f.from!==me.slot||f.start===lastFlight)return;
     lastFlight=f.start;
     if(f.kind==='pass')passes++;
     if(['kick','shot','layup','dunk'].includes(f.kind)){
       attempts++;
       if(me.release?.perfect)full++;
     }
   },
   fight(events,id){
     for(const e of events){
       if(lastImpact!=null&&e.id<=lastImpact)continue;
       lastImpact=e.id;
       if(e.actor===id&&!e.dodged&&!e.blocked)hit++;
       if(e.target===id){
         if(e.dodged)dodge++;
         else if(e.blocked){blocks++;if(e.parried)parries++;}
         else taken++;
       }
     }
   },
   summary(sport){
     if(sport==='fight')return '本次记录到命中 '+hit+' 次，成功闪避 '+dodge+' 次，受击 '+taken+' 次。'+(blocks?'格挡 '+blocks+' 次，其中精准格挡 '+parries+' 次。':'')+(taken>hit?'下一轮先练 L 闪避再按 J 反击。':'下一轮试试 J 命中后接 K。');
     const bb=sport==='basketball';
     return '本次记录到传球 '+passes+' 次，'+(bb?'出手 ':'射门 ')+attempts+' 次。'+
       (bb&&attempts?'其中满蓄力 '+full+' 次。':'')+
       (!passes&&attempts>=2?'下一轮多试一次分球，找空位再出手。':bb?'练习先出黄线，找空位按住 D 蓄满。':'观察边路接应，靠近禁区再射门。');
   }
 };
}

// Only send one anonymized snapshot when the player explicitly asks for advice.
export function courtAdvice(g,me,touch=false,charging=false){
 const hoops=g.sport==='basketball',owner=g.players[g.ball.owner]
 const ours=owner?.team===me.team,keeper=me.role==='keeper'
 const nearest=Math.min(...g.players.filter(p=>p.team!==me.team).map(p=>Math.hypot(p.x-me.x,p.z-me.z)))
 const tight=nearest<1.8,fl=g.ball.flight,lead=g.score[me.team]-g.score[1-me.team]
 const finished=Number.isInteger(g.winner)
 const control=(keys,pad)=>touch?pad:keys
 function liveTip(){
   if(finished)return g.winner===me.team?'赢下来了！点「复盘」看看下一局练什么。':'这局结束了，点「复盘」找找突破口。'
   if(g.reset>0)return g.finish?.points===0?'球门球，留意门将的第一传。':'趁重新开球看看站位，别和队友挤在一起。'
   if(hoops&&g.clearTeam!=null){
     if(g.clearTeam!==me.team)return '封住线外接球点，别跟着球挤进篮下。'
     return owner===me?'先出黄线，队友在线外就'+control('按 S 传给他。','点传球。'):'跑到黄线外，接应队友出线。'
   }
   if(keeper){
     if(owner===me)return control('按 E 定向出球，按 Q 抛给空位队友。','点出球定向传，点快发抛给空位队友。')
     if(ours)return '靠近球门中线，防对面突然反击。'
     return '跟着球横移，射门时'+control('方向加空格侧扑。','横推摇杆点扑救，完成侧扑。')
   }
   if(fl){
     if(fl.kind==='rebound')return '向黄色落点移动，'+control('按 A 争板。','点篮板起跳。')
     if(fl.loose)return '抢下第二落点，别让对手拿球反击。'
     if(fl.kind==='pass'){
       if(fl.from===me.slot)return hoops?'传出球后往篮下切，拉开防守。':'传球后斜插，跑到防守球员身后接应。'
       if(fl.to===me.slot)return hoops?'接稳就能快投，留意身前的防守。':'迎着传球跑，防止被拦截。'
       return '预判传球路线，抢先一步卡住身位。'
     }
     if(fl.kind==='kick')return g.players[fl.from]?.team===me.team?'留意门将出球，准备前场压迫。':'盯住门将身前的接应点。'
     if(fl.from===me.slot){
       if(fl.kind==='dunk')return '冲筐时机很好，落地后注意回防。'
       if(fl.kind==='layup')return fl.play==='putback'?'拿到进攻篮板，直接补篮。':'上篮后留在篮下争抢第二次机会。'
       if(me.release?.quick)return '快投抢出手空间，准备卡位争板。'
       return me.release?.perfect?'出手时机正好，准备退防。':'观察球的落点，准备争板。'
     }
     return '先卡住篮下位置，球弹框再'+control('按 A。','点篮板。')
   }
   if(!owner)return '先靠近球的落点，别急着冲刺。'
   if(owner===me&&charging){
     if(hoops)return '按住蓄满自动出手，有人封盖可以'+control('按 S 分球。','点传球。')
     return '看门将站位，瞄准空侧。绿区松开推射，按满打高球。'
   }
   if(me.energy<18)return '松开'+control(' Shift ','摇杆')+'恢复体力，先站住传球路线。'
   if(hoops){
     if(owner===me){
       if(me.pose==='pump')return '看对手是否起跳，绕过他再攻篮。'
       if(me.touch?.kind==='board'&&toRim(me)<2.12&&g.time-me.receivedAt<.52)return control('点 D 补篮。','点投篮补篮。')
       if(me.touch?.kind==='pass'&&!tight&&g.time-me.receivedAt<.55)return '接球空位，'+control('点 D 快投。','点投篮快投。')
       if(tight)return '有人贴防，'+control('按 E 假投或按 Q 后撤。','点假投或后撤，拉开空间。')
       return control('空位可以按住 D 蓄满，近筐按 D 上篮。','按住投篮蓄满，冲刺近筐有机会扣篮。')
     }
     if(ours)return '拉开到侧翼，给持球队友让出突破路线。'
     if(me.cool<=g.time&&exposedBall(g,me,owner)&&Math.hypot(me.x-owner.x,me.z-owner.z)<=1.55)return '球在触手可及的位置，'+control('按 F 尝试抢断。','点抢断。')
     return tight?'先守住身位，等对方出手时'+control('按 A 封盖。','点封盖。'):'回到篮筐和持球人之间，先封住突破路线。'
   }
   if(owner===me){
     const mate=footballOutlet(g,me)
     if(mate&&passingLane(g,me,passLead(me,mate)).lane<.54)return '传球路线被挡住了，横移再找队友。'
     if(tight)return control('按 Q 变向摆脱，也可以按 E 分给队友。','点变向摆脱，也可以传给队友。')
     return control('往前场推进，按住空格再左右瞄准。','往前场推进，按住射门再左右滑动。')
   }
   if(ours)return owner.id?'拉到边路给队友留出传球角度。':'跑到空位，'+control('按 E 向电脑队友要球。','点要球呼叫队友。')
   return '先封住中路，贴近持球人再'+control('按 Q。','点抢断。')
 }
 const advice=liveTip()
 const context=[hoops?'篮球半场':'足球',me.team?'橙队':'蓝队',keeper?'门将':'场上球员',
   '我方分差 '+lead,'体力 '+Math.round(me.energy),owner===me?'我控球':!owner?'球在空中或无人控球':ours?'队友控球':'对手控球',
   finished?'已结束':'进行中','此刻可用战术：'+advice].join('。');
 return {tip:advice,context,sport:g.sport,report:(hoops?'篮球':'足球')+' · 我方 '+g.score[me.team]+' ∶ '+g.score[1-me.team]+' 对方'+(finished?'（结束）':'（离场时）')};
}

export function fightAdvice(p,target,energy,threat,now){
 const advice=!p.hp?'等重新上场，先用快拳找节奏。':!target?'休整一下，下回合试试精准格挡。':
   threat?(p.dodgeUntil>=threat.attack.at?'等对手出拳落空，马上反击。':
    p.guardUntil>=threat.attack.at?'防守到位。精准格挡后，按 J 反击。':
    energy<10?'体力见底，下一拍再出招。':energy<18?'低体力时，等进度条进入绿区按空格格挡。':
    (threat.attack.type==='punch'?'快拳':'重击')+'来了，按 L 闪避或在绿区按空格格挡。'):
   p.counterUntil>now&&p.counterTarget===target.id?'抓住反击窗口，按 J 出拳。':
   energy<25?'停一拍回体力，给防守留余量。':
   target.guardUntil>now?'等对手放下拳套再打，避免被反击。':
   p.comboUntil>now&&p.comboTarget===target.id&&energy>=32?'快拳命中，等收招后按 K 追击。':
   target.hp<25?'对手血量低，先用 J 试探，别急着重击。':'用 J 试探，命中后接 K。绿区按空格可精准格挡。';
 const touch=globalThis.matchMedia?.('(pointer:coarse), (max-width:750px)').matches
 const tip=touch?
   advice.replace('按 L 闪避','点闪避').replace('按空格格挡','点格挡').replace('按空格','点格挡')
    .replace('按 J','点快拳').replace('用 J','用快拳').replace('按 K','点重击').replace('接 K','接重击'):advice
 return {tip,sport:'fight',report:'八角笼 · 离场时 '+p.hp+' HP',context:'八角笼，我方 HP '+p.hp+'，对手 HP '+(target?.hp??'未知')+'，体力 '+Math.round(energy)+'。J 快拳，K 重击，L 闪避，空格格挡。'+tip};
}

export function mountCoach(root){
 const box=document.createElement('div');
 box.className=window.innerWidth<=580?'arena-coach compact':'arena-coach';
 box.innerHTML='<button class="coach-toggle" aria-expanded="true">阿橙</button><span></span><button class="coach-review" title="发送当前匿名战况给已选 API，可能产生费用">复盘</button>';
 root.append(box);
 const [toggle,line,review]=box.children;
 if(document.documentElement.dataset.models!=='on')review.title='查看本地训练记录';
 toggle.setAttribute('aria-expanded',String(!box.classList.contains('compact')));
 toggle.title='展开或收起实时陪练';
 let current,request,until=0,last=0,training=trainingLog();
 function reset(){
   if(current)lastReport=current.report+'。'+training.summary(current.sport);
   training=trainingLog();
   request?.abort();request=null;until=last=0;current=null;
   review.disabled=false;review.textContent='复盘';line.textContent='';
 }
 toggle.onclick=()=>{
   box.classList.toggle('compact');toggle.setAttribute('aria-expanded',String(!box.classList.contains('compact')));

   toggle.blur();
 };
 review.onclick=async()=>{
   review.blur();
   if(!current||request)return;
   if(until>performance.now()){until=0;delete line.dataset.provider;line.textContent=current.tip;review.textContent='复盘';return;}
   if(document.documentElement.dataset.models!=='on'){
     until=performance.now()+6500;
     line.textContent=current.report+'。'+training.summary(current.sport);
     review.textContent='实时';
     return;
   }
   const frame=current;
   const ctl=request=new AbortController(),snapshot=frame.context;
   const timer=setTimeout(()=>ctl.abort(),19000);
   review.disabled=true;line.textContent='正在分析刚才的局面…';
   try{
     const info=await (await fetch('/arena-companion',{signal:ctl.signal})).json();
     if(!info.cloud&&!info.local)throw Error('首页点「阿橙」→「模型设置」，启用 API 后可复盘。');
     const response=await fetch('/arena-companion',{method:'POST',signal:ctl.signal,
       headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:info.local?'local':info.provider,useCloud:info.cloud,context:snapshot,
       messages:[{content:'用一句口语解释给定战术的好处，限40字。不要提出其他动作、按键或技能，不猜测距离、命中率、对手意图或已经发生的动作，不用夸张或保证成功的词。'}]})});
     const result=await response.json();
     if(!response.ok||!result.reply)throw Error(result.fallback||'复盘暂时不可用');
     const advice=result.reply.trim();
     const extraKey=(advice.match(/\b[A-Z]\b|Shift|空格/gi)||[]).some(k=>!frame.tip.includes(k));
     const unavailable=frame.sport==='basketball'&&(
       (!frame.tip.includes('抢断')&&/抢断|掏球/.test(advice))||
       (!frame.tip.includes('投篮')&&!frame.tip.includes('上篮')&&/按住?\s*D|立刻投篮/.test(advice)));
     if(request===ctl){
       const safe=extraKey||unavailable||/成功率|命中率|[0-9]\.[0-9]/.test(advice);
       line.textContent=(safe?'操作提示':'刚才')+' · '+(safe?frame.tip:advice.slice(0,96));
       line.dataset.provider=safe?'rules':result.provider;
     }
   }catch(e){
     if(request===ctl)line.textContent=ctl.signal.aborted?'复盘超时，请稍后再试。':e.message;
   }finally{
     clearTimeout(timer);
     if(request===ctl){request=null;until=performance.now()+8500;review.disabled=false;review.textContent='实时';}
   }
 };
 return {reset,court:(g,me)=>training.court(g,me),fight:(hits,id)=>training.fight(hits,id),update(read){
   const now=performance.now();
   if(now-last<120&&current)return;
   last=now;current=read();
   if(!request&&now>=until&&line.textContent!==current.tip){delete line.dataset.provider;line.textContent=current.tip;review.textContent='复盘';}
 }};
}
