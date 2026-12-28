import {formats,parseUpdate,validScore,percentages} from './forecast.mjs';

// Scenarios use a disposable copy. They never change a linked score or settle a pick.
export function scenario(text,state){
 if(!/假如|如果|假设|要是|模拟/.test(text))return;
 const clean=text.replace(/假如|如果|假设|要是|模拟|预测|谁能赢|胜率|[？?]/g,'');
 const patch=parseUpdate(clean,state);
 if(patch?.error)return patch;
 const s={...state,...patch,final:false};
 if(!patch||!('a' in patch)){
   if(/追平|扳平/.test(text))s.a=s.b=Math.max(s.a,s.b);
   else if(/进|得分|拿下|再赢/.test(text)){
     const side=text.includes(state.right)||/右队/.test(text)?'b':text.includes(state.left)||/左队/.test(text)?'a':null;
     if(!side)return;
     s[side]+=s.format==='basketball'?(/3分|三分/.test(text)?3:/罚球|1分/.test(text)?1:2):1;
   }else if(!patch)return;
 }
 return validScore(s)?s:{error:'这个假设和当前赛制不符，请核对时间和比分。'};
}

export function matchLog(){
 let updates=0,largest=null,last=null,right=0,wrong=0;
 return {
   record(old,next){
     if(old.a===next.a&&old.b===next.b&&old.minute===next.minute)return;
     if(next.a<old.a||next.b<old.b||next.minute<old.minute){
       updates=0;largest=last=null;right=wrong=0;
       return;
     }
     if(old.a===next.a&&old.b===next.b)return;
     const now=percentages(next),before=percentages(old);
     const side=Math.abs(now[0]-before[0])>=Math.abs(now[2]-before[2])?0:2;
     const diff=now[side]-before[side];
     updates++;
     last=old.a+'∶'+old.b+' → '+next.a+'∶'+next.b;
     if(diff&&(!largest||Math.abs(diff)>Math.abs(largest.diff))){
       largest={diff,text:last+'，'+(side?next.right:next.left)+'估算胜率'+(diff>0?'上升':'下降')+Math.abs(diff)+' 个百分点'};
     }
   },
   settle(ok){if(ok)right++;else wrong++;return '本场竞猜，你 '+right+' ∶ '+wrong+' 阿橙。';},
   summary(){
     const lines=[];
     if(updates)lines.push('记录到 '+updates+' 次比分更新，最近一次 '+last+'。');
     if(largest)lines.push('胜率变化最大的一次是 '+largest.text+'。');
     if(right+wrong)lines.push('竞猜 '+(right+wrong)+' 次，你猜中 '+right+' 次。');
     return lines.join('\n')||'还没有连续的比分记录，我会从下一次变化开始记。';
   }
 };
}

const directions=['左','中','右'];
export function penalties(random=Math.random,plan=''){
 if(plan&&!/^[左中右]{10}$/.test(plan))throw Error('点球战术无效');
 let goals=0,saves=0,turn=0;
 const rounds=[],shots=[0,0,0],dives=[0,0,0];
 return direction=>{
   const index=directions.indexOf(direction);
   if(index<0||turn>=10)return;
   const other=plan?directions.indexOf(plan[turn]):Math.floor(random()*3);
   const attack=turn%2===0,goal=index!==other;
   (attack?shots:dives)[index]++;
   if(attack&&goal)goals++;
   if(!attack&&!goal)saves++;
   rounds.push((attack?'第'+(turn/2+1)+'轮  你射':'你扑')+direction+'，阿橙'+(attack?'扑':'射')+directions[other]+(goal?'（进）':'（扑出）'));
   turn++;
   const theirs=Math.floor(turn/2)-saves,done=turn===10;
   const event=attack?'你踢'+direction+'，我扑'+directions[other]+(goal?'，进啦！':'，被我扑到了！'):
     '我踢'+directions[other]+'，你扑'+direction+(goal?'，球进了。':'，好扑救！');
   const prompt=done?(goals===theirs?'平局！':goals>theirs?'你赢啦！':'这局我赢了！')+'你进了 '+goals+' 球，扑出 '+saves+' 球。':
     '第 '+(Math.floor(turn/2)+1)+' 轮，'+(attack?'你守门，往哪扑？':'你射门，往哪踢？');
   const title='点球大战 · 你 '+goals+' ∶ '+theirs+' 阿橙';
   const counts=values=>values.map((n,i)=>directions[i]+n).join('、');
   const summary=title+'\n你的射门 · '+counts(shots)+'，进 '+goals+' 球。\n你的扑救 · '+counts(dives)+'，扑出 '+saves+' 球。';
   const report=summary+'\n'+rounds.map((r,i)=>r+(i%2?'\n':'  /  ')).join('').trim();
   return {report,summary,text:event+' 你 '+goals+' ∶ '+theirs+' 阿橙。\n'+prompt,done};
 };
}

export function gameplayHelp(text){
 if(!/怎么玩|操作|按键|怎么投|怎么扣|怎么抢|怎么踢|怎么扑|怎么打|连招|教学|怎么封盖|怎么上篮/.test(text))return;
 if(/篮球|投篮|上篮|扣篮|篮板|封盖/.test(text))return '方向键移动，Shift 加速。换球权先出黄线。S 传球或要球，E 假投，左右加 E 变向，Q 后撤。D 蓄满自动出手，近筐快投可上篮，冲近篮下可扣篮。F 抢断，A 封盖或抢板，抢到进攻篮板可点 D 补篮。';
 if(/足球|踢球|守门|扑救/.test(text))return '方向键或 WASD 移动，Shift 加速，C 冲刺。E 传球后斜插，空位按 E 要球。Q 变向或抢断。按住空格左右瞄准，绿区松开或按满大力射门。门将用方向加空格侧扑，E 定向出球，Q 快发，持球 8 秒自动出球。';
 if(/八角笼|格斗|打架|连招|格挡|反击/.test(text))return '按 J 快拳试探，命中后按 K 接重击。对手出拳时按 L 闪避，或在绿区按空格精准格挡，再按 J 反击。多人按 Q 切换对手。';
}

export function ended(s){
 if(s.final)return true;
 const {duration,max}=formats[s.format];
 return duration?s.minute===duration:Math.max(s.a,s.b)===max;
}

// A friendly pick, separate from the win-probability model. Use only observed
// scoring events, never team names, and give both sides the same tie-break rule.
export function roomPick(session,events=[]){
 const recent=events.slice(-5);
 const bias=recent.reduce((n,side)=>n+(side==='red'?1:-1),0);
 let seed=0;
 for(const c of String(session))seed=(seed*31+c.charCodeAt(0))>>>0;
 const side=bias?bias>0?'red':'blue':(seed+events.length)%2?'red':'blue';
 const reason=!recent.length?'还没记录到得分，先盲猜':!bias?'近期得分次数相同，盲猜一边':
   '最近 '+recent.length+' 次得分里，这边占了 '+recent.filter(t=>t===side).length+' 次';
 return {side,reason};
}
