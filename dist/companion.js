import {previousGame} from './coach.js';
import {scenario,matchLog,penalties,gameplayHelp,ended} from './companion-play.mjs';
import {refreshScores} from './schedule-sync.js';
import {angle,describe,isLive,wantsLive,formatOf,picks,scheduleQuery,renderPicks} from './match-picks.mjs';
import {initProvider} from './companion-provider.js';
import {formats, percentages, validScore, parseUpdate, watchPoint} from './forecast.mjs';

const el=id=>document.getElementById(id);
const fresh=(format,left='左队',right='右队')=>({format,left,right,a:0,b:0,minute:0,fav:''});
function snapshot(s){
  const {duration,label}=formats[s.format];
  return label+(duration?' 第 '+s.minute+' 分钟':'')+'，'+s.left+' '+s.a+' : '+s.b+' '+s.right;
}
function outlook(s){
  if(s.final)return '本场已结束，'+(s.a===s.b?'双方打平。':(s.a>s.b?s.left:s.right)+'获胜。');
  const {duration,max}=formats[s.format];
  const [a,draw,b]=percentages(s);
  const odds='估算：'+s.left+'胜 '+a+'%'+(s.format==='football'?'，平局 '+draw+'%':'')+'，'+s.right+'胜 '+b+'%。';
  const leader=s.a>s.b?s.left:s.right;
  let why;
  if(duration&&s.minute===duration) why=s.a!==s.b?leader+'领先结束常规时间。':s.format==='football'?'常规时间打平了！':'打平了，加时赛重新五五开。';
  else if(!duration&&Math.max(s.a,s.b)===max) why=leader+'已经拿下这轮系列赛！';
  else if(s.a===s.b) why='两边同分，按实力相当来算，暂时谁也不占优。';
  else if(!duration) why=leader+'还需要赢 '+(max-Math.max(s.a,s.b))+' 局，对手还需要 '+(max-Math.min(s.a,s.b))+' 局。';
  else why=leader+'领先 '+Math.abs(s.a-s.b)+(s.format==='football'?' 球':' 分')+'，常规时间还剩'+(s.synced?'约 ':' ')+(duration-s.minute)+' 分钟。';
  return why+'\n'+odds;
}

export function initCompanion(){
  const panel=el('companionPanel'),toggle=el('companionToggle'),log=el('acLog');
  const input=el('acInput'),bubble=el('acBubble'),fixtures=el('acFixtures');
  const controls={left:el('acLeft'),right:el('acRight'),a:el('acA'),b:el('acB'),minute:el('acMinute')};
  const buttons=panel.querySelectorAll('.ac-prompts button:not(#acPlay),#acForm button');
  let state,roomKey,request,pick,bubbleTimer,history=[],items=[],quiet=false;
  const provider=initProvider(()=>{cancel();history=[];});
  let journal=matchLog(),duel=null,shootout='',gameContext='',shootoutSummary='';
  function options(labels){
    log.querySelectorAll('.ac-choices').forEach(node=>node.remove());
    if(!labels.length)return;
    const row=document.createElement('div');
    row.className='ac-choices';
    for(const label of labels){
      const b=document.createElement('button');
      b.type='button';b.textContent=label;
      b.onclick=()=>{if(!request)void ask(label);};
      row.append(b);
    }
    log.append(row);log.scrollTop=log.scrollHeight;
  }
  let selected=null,hub,linked=null,commentary=null;
  const discussing=()=>selected&&!formatOf(selected);
  function showPage(page){
    panel.dataset.page=page;
    for(const button of panel.querySelectorAll('[data-page]'))button.setAttribute('aria-pressed',String(button.dataset.page===page));
    el('acPicks').hidden=page!=='picks';
    el('acConfig').hidden=page!=='api';
    if(page!=='api')provider.clearSecret();
    if(page==='picks')renderPicks(el('acCards'),picks(items,state),selectMatch);
    if(page==='chat')log.scrollTop=log.scrollHeight;
  }
  for(const button of panel.querySelectorAll('[data-page]'))button.onclick=()=>showPage(button.dataset.page);
  function scoreState(g){
    return {a:g.a,b:g.b,final:g.phase==='end',minute:Math.min(formats[g.sport].duration,Math.max(0,Math.floor((g.seconds||0)/60))),synced:true};
  }
  function selectMatch(match,format=formatOf(match)){
    if(!items.includes(match)){showPage('picks');return;}
    showPage('chat');
    if(selected===match){cancel();say(describe(match)+'\n'+angle(match));return;}
    if(!format){
      linked=null;
      cancel();
      endPick();
      history=[];
      selected=match;
      el('acDiscuss').hidden=false;
      el('acDiscuss').querySelector('span').textContent=match.left+' vs '+match.right;
      panel.classList.add('ac-discussing');
      log.replaceChildren();
    }else{
      const next=fresh(format,match.left.slice(0,24),match.right.slice(0,24));
      if(match.source==='ESPN'&&!match.stale)Object.assign(next,scoreState(match));
      reset(next,match);
      if(next.synced)linked={...match,session:'schedule:'+match.id};
    }
    say(describe(match)+'\n'+angle(match));
  }
  function deselect(){
    selected=null;
    el('acDiscuss').hidden=true;
    panel.classList.remove('ac-discussing');
    el('acDiscuss').querySelector('span').textContent='';
  }
  el('acDiscuss').querySelector('button').onclick=()=>reset(state);
  async function recommend(text){
    if(wantsLive(text)){
      const current=turn;
      const waiting=say('正在核对实时赛程…','lookup');
      await refreshScores();
      waiting.remove();
      if(current!==turn||!state||panel.hidden)return;
    }
    const matches=picks(items,state,text);
    if(!matches.length){say('首页暂时没有符合条件的比赛。点「比赛推荐」可以看全部对阵。');return;}
    const intro=say('从首页挑了 '+matches.length+' 场，点一场就能和我聊。');
    const list=document.createElement('div');
    list.className='ac-inline-picks';
    log.append(list);
    function show(){
      renderPicks(list,matches,selectMatch);
      log.scrollTop+=intro.getBoundingClientRect().top-log.getBoundingClientRect().top;
    }
    show();
    if(!provider.enabled()||!/推荐|值得|看哪|看什么/.test(text))return;
    const controller=new AbortController();
    request=controller;
    const schedule=items;
    busy(true);
    intro.textContent='阿橙正在从首页挑比赛…';
    try{
      const favorite=state.fav?state[state.fav]:'未指定';
      const res=await fetch('/arena-companion',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({
          ...provider.settings(),intent:'pick',context:'支持的队伍：'+favorite+'。理由只写一个具体的观赛观察点，不评价实力、历史和球队状态。',
          schedule:matches.map(m=>[describe(m),isLive(m)?m.clock:'',isLive(m)&&m.score?m.score.join(' 比 '):'',angle(m)].filter(Boolean).join('。').slice(0,150)),messages:[{content:text}]
        })});
      if(!res.ok)throw Error();
      const result=await res.json();
      if(request!==controller||items!==schedule)return;
      provider.showResult(result);
      if(!Number.isInteger(result.index)||!matches[result.index])return;
      const [choice]=matches.splice(result.index,1);
      matches.unshift(choice);
      const unsupported=(!isLive(choice)&&/正在进行|正在直播|进行中|正在打/.test(result.reason))||
        /实力|豪强|火力|历史|传统|交锋|状态|战绩|排名|连胜|连败|主场|客场|势均力敌/.test(result.reason);
      const reason=unsupported?angle(choice):result.reason;
      intro.textContent=(isLive(choice)?'正在进行 · ':'首推 · ')+choice.left+' vs '+choice.right+'。'+reason;
      intro.dataset.provider=result.provider;
      history=[...history,{content:text},{content:intro.textContent}].slice(-6);
      show();
    }catch{
      // Recommendations remain directly selectable even without a cloud response.
    }finally{
      if(intro.textContent.endsWith('…'))intro.textContent='按首页赛程为你挑了 '+matches.length+' 场。';
      if(request===controller){request=null;busy(false);}
    }
  }
  for(const [key,{label}] of Object.entries(formats)) el('acFormat').add(new Option(label,key));

  function reply(text){say(text);hub?.answer(text);}
  function say(text,kind=''){
    const line=document.createElement('p');
    line.textContent=text;
    line.className=kind;
    log.append(line);
    if(log.children.length>60) log.firstChild.remove();
    log.scrollTop=log.scrollHeight;
    return line;
  }
  function showBubble(text){
    if(!panel.hidden||quiet||!state)return;
    clearTimeout(bubbleTimer);
    bubble.textContent=text;
    bubble.hidden=false;
    bubbleTimer=setTimeout(()=>bubble.hidden=true,3400);
  }
  new MutationObserver(()=>{
    toggle.setAttribute('aria-expanded',String(!panel.hidden));
    if(panel.hidden)provider.clearSecret();
    if(!panel.hidden){
      bubble.hidden=true;
      log.scrollTop=log.scrollHeight;
    }
  }).observe(panel,{attributes:true,attributeFilter:['hidden']});
  el('acQuiet').onclick=()=>{
    quiet=!quiet;
    el('acQuiet').setAttribute('aria-pressed',String(quiet));
    el('acQuiet').textContent=quiet?'免打扰开':'免打扰';
    bubble.hidden=true;
  };
  function busy(value){
    panel.querySelector('.ac-header').classList.toggle('thinking',value);
    buttons.forEach(b=>b.disabled=value);
    input.placeholder=value?'阿橙正在想…':'和阿橙聊聊…';
  }
  function cancel(){
    commentary?.abort();commentary=null;
    request?.abort();
    request=null;
    log.querySelector('.pending')?.remove();
    busy(false);
  }
  function listFixtures(){
    fixtures.replaceChildren(new Option('选择对阵',''));
    items.forEach(({left,right,cat,cls},index)=>{
      const match=state.format.startsWith('bo') ? cls!=='sports'
        : cat===formats[state.format].label || (state.format==='football'&&cat==='体育');
      if(match)fixtures.add(new Option((items[index].source==='ESPN'?'ESPN · ':'')+left+' vs '+right,String(index)));
    });
    fixtures.hidden=fixtures.options.length===1;
    if(selected&&items.includes(selected))fixtures.value=String(items.indexOf(selected));
  }
  const guess=el('acGuess');
  const nextEvent=()=>state.format.startsWith('bo')?'下一局':state.format==='basketball'?'下次得分':'下一球';
  function endPick(){
    pick=null;
    guess.hidden=true;
    el('acPlay').setAttribute('aria-expanded','false');
  }
  el('acPlay').onclick=()=>{
    if(!guess.hidden){endPick();return;}
    guess.hidden=false;
    el('acPlay').setAttribute('aria-expanded','true');
    el('acGuessText').textContent=nextEvent()+'你选谁？我选另一边，记分后看结果。';
    el('acPickLeft').textContent=state.left;
    el('acPickRight').textContent=state.right;
    el('acPickLeft').hidden=el('acPickRight').hidden=false;
  };
  function choose(side){
    pick=side;
    el('acGuessText').textContent='你选'+state[side]+'，我选'+state[side==='left'?'right':'left']+'。等你更新比分！';
    el('acPickLeft').hidden=el('acPickRight').hidden=true;
  }
  el('acPickLeft').onclick=()=>choose('left');
  el('acPickRight').onclick=()=>choose('right');
  el('acCancelPick').onclick=endPick;
  function settle(old){
    journal.record(old,state);
    if(guess.hidden)return '';
    const a=state.a-old.a,b=state.b-old.b;
    if(!a&&!b&&!el('acPlay').disabled)return '';
    const side=a>0&&b===0?'left':b>0&&a===0?'right':null;
    const result=!pick?'':!side?'这次没法判断谁先得分，下次再猜！'
      :state[side]+'拿下了！'+(side===pick?'你猜中了，眼光真准！':'这次我猜对啦！')+journal.settle(side===pick);
    endPick();
    return result;
  }
  function render(){
    const {format,fav}=state;
    const {duration,max}=formats[format];
    el('acFormat').value=format;
    el('acClock').hidden=!duration;
    el('acPlay').textContent='猜'+nextEvent();
    el('acPlay').disabled=ended(state);
    el('acAddLeft').disabled=!validScore({...state,a:state.a+1})||(!duration&&el('acPlay').disabled);
    el('acAddRight').disabled=!validScore({...state,b:state.b+1})||(!duration&&el('acPlay').disabled);
    controls.minute.max=duration||0;
    controls.a.max=controls.b.max=max;
    for(const [key,field] of Object.entries(controls)) field.value=state[key];
    for(const [id,side] of [['acBackLeft','left'],['acBackRight','right']]){
      const active=fav===side;
      el(id).setAttribute('aria-pressed',String(active));
      el(id).textContent=active?'♥ 已支持':side==='left'?'支持左队':'支持右队';
    }
    panel.querySelector('.ac-forecast small').textContent=state.final?'最终结果':'胜率估算';
    const odds=percentages(state);
    panel.querySelectorAll('.ac-bar i').forEach((bar,i)=>bar.style.width=odds[i]+'%');
    const labels=['左胜','平局','右胜'];
    el('acOdds').replaceChildren(...odds.flatMap((n,i)=>{
      if(i===1&&format!=='football'&&!n)return [];
      const span=document.createElement('span');
      span.textContent=labels[i]+' '+n+'%';
      return [span];
    }));
  }
  function reset(next,match=null){
    journal=matchLog();duel=null;gameContext=shootout='';
    linked=null;
    deselect();
    selected=match;
    cancel();
    endPick();
    history=[];
    state=next;
    input.value='';
    log.replaceChildren();
    listFixtures();
    render();
    if(!match&&!next.synced){
      say('我是阿橙，今天一起看'+formats[state.format].label+'。在上面填好两边的队名和比分，我就能和你猜下一次得分、聊场上看点。');
      options(['怎么一起看？','怎么换座？','保存精彩时刻',...(previousGame()?['上局训练报告']:[])]);
    }
  }
  function update(patch){
    if(patch.error){render();say(patch.error);return;}
    gameContext='';
    if('a' in patch||'b' in patch||'minute' in patch)patch.reported=true;
    if(!('fav' in patch)||'left' in patch||'right' in patch){linked=null;patch.final=false;patch.synced=false;}
    cancel();
    const before=percentages(state);
    const old=state;
    state={...state,...patch};
    render();
    if('left' in patch||'right' in patch){
      journal=matchLog();
      endPick();
      history=[];
      deselect();
      fixtures.value='';
    }
    if('fav' in patch&& !('a' in patch)){
      say(state.fav?'记住了，你支持'+state[state.fav]+'！这场我和你一起给他们加油。':'好，那我们中立看球。');
    }else{
      const side=state.fav==='right'||(!state.fav&&state.b>old.b)?2:0;
      const diff=percentages(state)[side]-before[side];
      const change=diff&&old.left===state.left&&old.right===state.right?
        state[side?'right':'left']+'胜率'+(diff>0?'上升':'下降')+Math.abs(diff)+' 个百分点。\n':'';
      const result=('left' in patch||'right' in patch)?'':settle(old);
      say(change+outlook(state));
      if(result)say(result);
    }
  }
  for(const [key,field] of Object.entries(controls)){
    field.onfocus=()=>field.select();
    field.onchange=()=>{
      if(key==='left'||key==='right'){
        const name=field.value.trim();
        if(!name||name===state[key==='left'?'right':'left']){render();say('两边各填一个不同的队名吧。');return;}
        cancel();
        endPick();
        history=[];
        deselect();
        fixtures.value='';
        linked=null;state.final=state.synced=false;state[key]=name;journal=matchLog();
        render();
        return;
      }
      const patch={[key]:field.valueAsNumber};
      if(validScore({...state,...patch})) update(patch);
      else {render();say('这个数字和当前赛制不符，检查一下比分或时间吧。');}
    };
    field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)field.blur();};
  }
  el('acAddLeft').onclick=()=>update({a:state.a+1});
  el('acAddRight').onclick=()=>update({b:state.b+1});
  el('acBackLeft').onclick=()=>update({fav:state.fav==='left'?'':'left'});
  el('acBackRight').onclick=()=>update({fav:state.fav==='right'?'':'right'});
  el('acFormat').onchange=e=>{
    const format=e.target.value;
    const sameGame=state.format.startsWith('bo')&&format.startsWith('bo');
    reset(sameGame?{...fresh(format,state.left,state.right),fav:state.fav}:fresh(format),sameGame?selected:null);
  };
  fixtures.onchange=()=>{
    if(!fixtures.value){deselect();return;}
    selectMatch(items[fixtures.value],state.format);
  };
  // Keep live board values, training reports and game outcomes independent of generated text.
  async function analysisFor(kind,facts,question){
    const active=new AbortController();
    active.board=kind==='board';
    request=active;busy(true);
    const pending=say(kind==='plan'?'阿橙正在安排点球战术…':'阿橙正在分析…','pending');
    const timer=setTimeout(()=>active.abort(),20000);
    try{
      await provider.ready();
      if(request!==active)return false;
      if(!provider.enabled()){pending.remove();return;}
      const res=await fetch('/arena-companion',{method:'POST',signal:active.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({
          ...provider.settings(),intent:kind==='plan'?'penalty':kind==='review'?'penaltyAdvice':'chat',context:facts.slice(0,320),messages:[{content:question}]
        })});
      const result=await res.json();
      if(request!==active)return false;
      if(!res.ok||!result.reply)throw Error(result.fallback||'服务没有返回有效内容');
      provider.showResult(result);
      if(kind==='plan'){
        const moves=result.reply.trim().replace(/[\s，,、。]/g,'');
        if(!/^[左中右]{10}$/.test(moves))throw Error('点球战术格式不正确，请重新开局');
        pending.remove();
        return moves;
      }
      let answer=result.reply.trim();
      if(kind==='review'){
        const moves=answer.replace(/[\s，,、。]/g,'');
        if(!/^[左中右]{4}$/.test(moves))throw Error('未收到有效的战术建议');
        answer='下局试试第一轮射'+moves[0]+'、扑'+moves[1]+'，第二轮射'+moves[2]+'、扑'+moves[3]+'。换个节奏，别让对方摸准规律。';
      }
      if(kind==='board'){
        const supported=sentence=>{
          if(/我(?:正在|刚刚|刚才)?看(?:到|着)(?:了)?(?:直播|画面|镜头)|[0-9]+(?:\.[0-9]+)?[%％]/.test(sentence))return false;
          return [...sentence.matchAll(/(\d+)\s*[:：比]\s*(\d+)/g)].every(([pair,a,b])=>{
            const label=sentence.slice(0,sentence.indexOf(pair)).match(/(篮板|助攻|三分命中|射门|射正)(?:数|次数)?\s*$/)?.[1];
            return label?facts.includes(label+' '+a+' / '+b):facts.includes(' '+a+' : '+b+' ');
          });
        };
        answer=answer.split(/(?<=[。！？\n])/).filter(supported).join('').trim();
        if(!answer)throw Error('解读缺少可核对的依据，已保留原始记录');
      }
      pending.textContent=answer;
      pending.dataset.provider=result.provider;
      history=[{content:question},{content:answer}];
      hub?.answer(answer);
    }catch(err){
      if(request!==active)return false;
      pending.textContent=active.signal.aborted?'API 超时，请重试。':'API 解读未完成。'+err.message;
      return null;
    }finally{
      clearTimeout(timer);
      if(request===active){
        request=null;busy(false);pending.className='';log.scrollTop=log.scrollHeight;
      }
    }
  }
  async function boardInsight(review){
    const synced=linked?.source&&!linked?.stale;
    if(!synced&&!selected&&!state.reported&&!state.synced&&!state.a&&!state.b&&!state.minute&&state.left==='左队'&&state.right==='右队'){
      reply('还没有这场比赛的数据。选一场对阵、同步记分板，或告诉我当前比分和时间。');return;
    }
    if(linked?.stale||selected?.stale||selected?.example||linked?.source==='演示'){
      reply('这场没有可核实的最新赛况，换一场实时对阵再分析吧。');return;
    }
    if(selected&&!synced&&!state.a&&!state.b&&!state.minute&&!state.reported){
      reply('这条赛程没有同步比分。可以换到标有 ESPN 的对阵，或告诉我时间和比分。');return;
    }
    const past=state.final||ended(state);
    const facts=[linked?.source||'自填记分板',linked?.clock,snapshot(state),outlook(state),
      review?journal.summary():formats[state.format].method,(linked?.stats||[]).join(' ')].filter(Boolean).join('。');
    const prompt=(review||past?'根据本场实际记录复盘。解释可确认的变化或结果，没有过程记录就说明局限，不推测发生了什么。':
      '胜率与算法已由记分板解释。你只补充一个值得观察的战术细节，以“如果…就可能…”描述它怎样影响下一次攻防。不要再谈胜率、估算公式或剩余时间，不评价球队实力、手感或状态。')+
      '不要重复比分、百分比和时间，不编造事件。用两句简短口语。';
    const source=linked?.source?[linked.source,linked.clock].filter(Boolean).join(' · ')+'\n':'';
    const basis=!past&&!review&&state.format==='basketball'?'\n按双方实力相当估算。同样的分差，越到终场越难追。':'';
    reply(source+snapshot(state)+'\n'+(review?journal.summary()+'\n':'')+outlook(state)+basis);
    if(!provider.enabled()&&!past&&!review)reply(watchPoint(state));
    gameContext='';
    await analysisFor('board',facts,prompt);
  }
  let turn=0;
  async function ask(text){
    if(!text||request||!state)return;
    const current=++turn;
    hub?.listening(true);
    try{await respond(text);}
    finally{if(turn===current)hub?.listening(false);}
  }
  async function respond(text){
    commentary?.abort();
    if(input.value.trim()===text)input.value='';
    say(text,'mine');
    options([]);
    if(/怎么一起看|好友同看|如何开房|怎么邀请|加入好友房/.test(text)){
      reply(document.documentElement.dataset.edition==='local'?'打开联机版的「好友同看」，把邀请码交给朋友。这一版可以自己放视频、挑座、做书签。':'点「好友同看」建房，朋友打开同一个看台，输入房号就能来找你。房主可以暂停、回放，也可以在「片源」里选「同片放映」。');return;
    }
    if(/换座|选座|怎么入座|挑座|怎么坐下/.test(text)){
      reply('大厅里直接点椅子就能坐。入场后点「座位图」或按 K，换到任意空座。按 V 可以专注看大屏，再按 Esc 回座。');return;
    }
    if(/精彩时刻|纪念票|书签|怎么回看/.test(text)){
      reply('在回放或本地视频下方点书签，记下这一刻。打开票根图标「我的看台」，选时间回看，也能把自己的座位票存成图片。');return;
    }
    if(/^(你好|嗨|哈喽|hi|hello|帮助|你会什么|你能干什么)[!！?？。]*$/i.test(text)){
      reply('欢迎来我的看台。想一起看比赛，可以先记下比分，或者找个你喜欢的位置。');
      options(['怎么一起看？','怎么换座？','保存精彩时刻','看点']);return;
    }
    if(/^(陪我玩|来玩|玩什么)[？?！!。]*$/.test(text)){
      duel=null;
      reply('可以和我踢五轮点球、猜下一次得分，或者挑个游戏学操作。报分之后我还能复盘。');
      options(['点球大战',...(previousGame()?['上局训练报告']:[]),...(discussing()?[]:['猜'+nextEvent()]),'篮球操作','足球操作','八角笼连招']);return;
    }
    if(/^(?:再来一局|点球大战|踢点球|玩点球|来局点球)$/.test(text)){
      const currentRound=turn;
      duel=null;
      const plan=await analysisFor('plan',shootout||'首次点球对战，无用户历史。','你是与我进行五轮点球大战的阿橙。根据已有方向记录安排五轮战术，每轮你先扑球再射门。依次输出十个方向，只能用左、中、右三个汉字，不加标点、空格、序号或说明。');
      if(plan===false)return;
      if(plan===null){options(['再来一局']);return;}
      if(currentRound!==turn||!state)return;
      duel=penalties(Math.random,plan);
      history=[];shootout=gameContext='';
      reply((plan?(provider.settings().provider==='local'?'Qwen4 对战':'API 对战'):'练习模式')+' · 五轮点球，你先射我再射。第 1 轮，你往哪踢？');
      options(['左','中','右','结束点球']);return;
    }
    if(duel&&/^(结束点球|结束|不玩了|退出)$/.test(text)){duel=null;reply('收球！想再玩就喊我。');return;}
    if(duel&&/^(?:踢|扑|射|选|往)?[左中右](?:边|路)?$/.test(text)){
      const turn=duel(text.match(/[左中右]/)[0]);
      reply(turn.text);shootout=turn.report;shootoutSummary=turn.summary;if(turn.done){duel=null;gameContext=shootout;}
      options(duel?['左','中','右','结束点球']:['再来一局','点球复盘']);return;
    }
    if(/^点球复盘[？?。]*$/.test(text)||shootout&&gameContext===shootout&&text==='复盘'){
      if(!shootout){reply('先踢一局点球吧，结束后我会按每轮的方向复盘。');options(['点球大战']);return;}
      reply(shootoutSummary);
      gameContext=shootout;
      await analysisFor('review',shootout,'请按照这局实际射门与扑救记录，给玩家制定下一局前两轮的方向策略。每轮先射、再扑。只输出四个方向汉字。');
      return;
    }
    if(/^(上局训练报告|训练报告|上一局|复盘上局|刚才那局|上局复盘)[？?。]*$/.test(text)){
      reply(previousGame()||'先去打局篮球、足球或八角笼，退场后我会把这局的个人训练数据留在这里。');
      if(previousGame()){history=[];gameContext=previousGame();options(['上局怎么改进？']);}
      return;
    }
    const help=gameplayHelp(text);if(help){reply(help);return;}
    const memory=hub?.recall(text);
    if(memory){say(memory);hub.answer(memory);return;}
    if(scheduleQuery(text,items)){
      if(document.documentElement.dataset.schedule!=='on'){
        reply('可以直接看内置回放，或选择自己的视频。上面的记分板支持足球、篮球和电竞，自定义两边的队名就能一起猜比分。');
      }else await recommend(text);
      return;
    }
    if(discussing()&&linked?.metric==='kills'&&/比分|击杀|胜率|预测|谁.*赢/.test(text)){
      reply('当前击杀数是 '+linked.left+' '+linked.a+' ∶ '+linked.b+' '+linked.right+'。击杀不等于大比分，不能据此判定胜负。');return;
    }
    if(!discussing()){
      const sim=scenario(text,state);
      if(sim){reply(sim.error||'假设情景，记分板不变。\n'+snapshot(sim)+'\n'+outlook(sim)+'\n'+watchPoint(sim));return;}
      if(/^(?:帮我|来个|比赛)?(?:赛后)?复盘[！!。？?]*$/.test(text)){
        await boardInsight(true);return;
      }
      if(/^(?:看点|接下来看什么|下一步看什么)[？?。]*$/.test(text)){reply(watchPoint(state));return;}
      const choice=text.match(/^(?:我)?(?:猜|选|押)(?:下一球|下一局|下次得分)?\s*(.{1,24}?)[！!。]?$/);
      if(choice){
        const side=['left','right'].find(k=>state[k]===choice[1]||(k==='left'?/^左队?$/:/^右队?$/).test(choice[1]));
        if(side){
          if(ended(state))reply('这场已经结束，换一场再猜吧！');
          else if(pick)reply('已经选了'+state[pick]+'，先等这次结果吧。');
          else{if(guess.hidden)el('acPlay').click();choose(side);reply(el('acGuessText').textContent);}
          return;
        }
      }
      if(/^(猜下一球|猜下一局|猜下次得分)$/.test(text)){
        if(el('acPlay').disabled)say('这场已经结束，换一场再猜吧！');
        else if(guess.hidden)el('acPlay').click();
        else reply(el('acGuessText').textContent);
        return;
      }
      const patch=parseUpdate(text,state);
      if(patch){
        update(patch);
        if(!patch.error&&/谁.{0,3}赢|预测|胜率|看好谁/.test(text))await boardInsight(false);
        else if(!patch.error&&/战术|看点|接下来|怎么打/.test(text))reply(watchPoint(state));
        return;
      }
      if(/怎么算|依据|原理|算法|为什么.*(胜率|预测)|胜率.*为什么/.test(text)){reply(formats[state.format].method+' 只作观赛参考。');return;}
      if(!/假如|如果|假设|要是/.test(text)&&/谁.{0,3}赢|预测|胜率|看好谁|哪队能赢/.test(text)){await boardInsight(false);return;}
      if(/我支持谁|我支持哪/.test(text)){reply(state.fav?'你支持'+state[state.fav]+'！':'你还没选队，点一下比分下方的支持按钮吧。');return;}
      if(/现在.{0,4}比分|几比几|比分多少/.test(text)){reply((state.final?'最终比分，':linked?'同步记分板，':'按你面板上的记录，')+snapshot(state)+'。');return;}
    }
    const controller=new AbortController();
    request=controller;
    busy(true);
    const thinking=say('阿橙正在想…','pending');
    const timeout=setTimeout(()=>controller.abort(),19000);
    let failure='服务连接失败，请稍后再试。';
    const fixture=selected?'用户所选：'+describe(selected)+'。':'';
    const details=linked?'同房记分板 '+linked.source+' '+linked.clock+' '+(linked.stats||[]).join(' ')+'。':'';
    const practice=gameContext||previousGame()&&/上局|上一局|刚才那局|刚才那场|训练报告/.test(text)&&previousGame();
    const blank=!linked&&!selected&&!state.reported&&!state.a&&!state.b&&!state.minute&&state.left==='左队'&&state.right==='右队';
    const context=practice?'上一局游戏记录。'+practice:blank?'目前没有同步比赛。'+(hub?.prompt()||''):details+(discussing()?fixture+(linked?'只提供击杀和技术统计，不能推断赛果。':'只聊看点，未提供比分。'):fixture+'用户记录：'+snapshot(state)+'。'+(state.fav?'用户支持'+state[state.fav]+'。':'')+outlook(state))+'。'+(hub?.prompt()||'');
    const controlsHint=practice&&practice.startsWith('篮球')?'半场换球权先带球或传球出黄线。D 快投，长按到满格自动出手。E 假投，左右加 E 变向，Q 后撤，S 传球，A 封盖或篮板，F 抢断。':
      practice&&practice.startsWith('足球')?'E 传球或向电脑要球，Q 变向或抢断，长按空格瞄准射门。门将方向加空格侧扑，E 定向出球，Q 快发，8 秒自动出球。':
      practice&&practice.startsWith('八角笼')?'J 快拳命中接 K 重击，L 闪避，空格或 I 格挡。绿区精准格挡后接 J 反击。':'';
    const guidance=practice?'仅记录到本人参与的一小段，不能推断全局表现或个人命中率。只给一条具体练习建议，不评价整场。'+controlsHint:!discussing()&&/接下来|关注|战术|局势|形势|追分|翻盘|机会/.test(text)?' 参考看点：'+watchPoint(state):'';
    controller.board=!practice&&/比赛|比分|领先|落后|局势|追分|战术|球权|胜率|翻盘/.test(text);
    const messages=[...history.map(m=>({content:m.content.slice(0,200)})),{content:text}];
    try{
      await provider.ready();
      if(request!==controller)return;
      if(!provider.enabled()&&practice){thinking.textContent=practice;return;}
      if(!provider.enabled()){
        thinking.textContent='我能跟着你的记分板聊比赛。试试输入「现在比分」「看点」或「复盘」，也可以问我怎么换座。';
        options(['现在比分','看点','复盘','怎么换座？']);return;
      }
      const res=await fetch('/arena-companion',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({context:(context+guidance).slice(0,320),messages,...provider.settings()})});
      if(request!==controller)return;
      if(res.status===429){thinking.textContent='阿橙正在回答另一条消息，等几秒再问我吧。';return;}
      const result=await res.json();
      if(!res.ok){failure=result.fallback||failure;throw Error();}
      const {reply}=result;
      if(request!==controller||!reply)throw Error();
      // The board stays authoritative even when the provider extrapolates.
      const invented=/我(?:刚刚|刚才)?看到(?:了)?(?:画面|直播|镜头)|我正在看直播/.test(reply);
      const wrongScore=!practice&&!discussing()&&/比分|领先|落后|局势|追分|战术/.test(text)&&
        [...reply.matchAll(/(\d{1,3})\s*[:：比]\s*(\d{1,3})/g)].some(m=>+m[1]!==state.a||+m[2]!==state.b);
      const wrongControl=practice&&practice.startsWith('篮球')&&/松开|释放|松键|松手|松掉/.test(reply);
      const answer=wrongControl?controlsHint:invented||wrongScore?(practice|| (discussing()?angle(selected):snapshot(state)+'\n'+watchPoint(state))):reply;
      thinking.textContent=answer;
      if(answer===reply)thinking.dataset.provider=result.provider;
      hub?.answer(answer);
      history=[...messages,{content:answer}].slice(-6);
      provider.showResult(result);
      showBubble('回你啦，点我继续聊！');
    }catch{
      if(request!==controller)return;
      thinking.textContent=(controller.signal.aborted?'本次 API 请求超时。':failure)+' '+(discussing()?angle(selected):/战术|局势|形势|追分|翻盘/.test(text)?watchPoint(state):'仍可点「陪我玩」、报分或查看预测。');
      if(provider.enabled())el('acStatus').textContent='API 暂不可用';
    }finally{
      clearTimeout(timeout);
      if(request===controller){
        request=null;
        thinking.className='';
        busy(false);
        log.scrollTop=log.scrollHeight;
      }
    }
  }
  el('acForm').onsubmit=e=>{e.preventDefault();void ask(input.value.trim());};
  panel.querySelectorAll('.ac-prompts button:not(#acPlay)').forEach(b=>b.onclick=()=>void ask(b.textContent));
  function clear(){
    turn++;duel=null;gameContext=shootout='';journal=matchLog();
    cancel();
    endPick();
    for(const field of Object.values(controls))field.value='';
    el('acGuessText').textContent=el('acPickLeft').textContent=el('acPickRight').textContent='';
    deselect();
    showPage('chat');
    linked=null;state=roomKey=null;
    history=[];
    input.value='';
    log.replaceChildren();
    bubble.hidden=panel.hidden=el('acDock').hidden=true;
    bubble.textContent='';
    clearTimeout(bubbleTimer);
  }
  return {
    connect(value){hub=value;},ask,
    predict(game){
      if(!state)return;
      if(panel.hidden)toggle.click();
      showPage('chat');
      if(game){
       const next=fresh(game.sport,game.left,game.right);
       Object.assign(next,scoreState(game));
       reset(next);
       linked={...game,session:'schedule:'+game.id};
      }
      if(discussing()){say(angle(selected));return;}
      if(!request)void boardInsight(false);
    },
    comment(t){if(state)say(t);},
    unlink(){if(linked?.metric==='kills')deselect();linked=null;commentary?.abort();},
    async rivalry(fact){
      if(!linked||request||commentary||!provider.enabled())return;
      const active=new AbortController();
      commentary=active;
      const timer=setTimeout(()=>active.abort(),13000);
      try{
        const res=await fetch('/arena-companion',{method:'POST',signal:active.signal,headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...provider.settings(),context:linked.source+' 红方 '+linked.left+' 对蓝方 '+linked.right+'。'+fact,
            messages:[{content:'写两句友好的看台斗嘴，红方球迷阿橙先说，蓝方球迷阿蓝再接，格式为阿橙：… 阿蓝：… 每人一句，不复述比分，不编造事件。'}]})});
        if(!res.ok)return;
        const {reply}=await res.json();
        if(commentary!==active||!reply||!reply.includes('阿橙')||!reply.includes('阿蓝')||/主场|客场/.test(reply))return;
        return reply.slice(0,96);
      }catch{}finally{clearTimeout(timer);if(commentary===active)commentary=null;}
    },
    scoreboard(games){
      if(!state||!linked?.session?.startsWith?.('schedule:'))return;
      const game=games.find(g=>g.id===linked.id);
      if(!game||game.stale){if(request?.board)cancel();linked={...linked,stale:true};return;}
      const next={...state,...scoreState(game)};
      linked={...game,session:linked.session};
      if(!validScore(next)||(next.a===state.a&&next.b===state.b&&next.minute===state.minute&&next.final===state.final))return;
      if(request?.board){cancel();say('记分板刚刚更新，请按最新比分重新分析。');}
      const old=state;
      state=next;
      render();
      const result=settle(old);if(result)say(result);
    },
    sync(m){
      if(!state)return;
      if(m.metric==='kills'){
        if(linked?.session!==m.session){cancel();endPick();history=[];log.replaceChildren();}
        linked=m;
        selected={cat:'Dota 2',cls:'sports',event:'击杀 '+m.a+' 比 '+m.b,left:m.left,right:m.right,date:'对局时间',time:m.clock,platform:m.source};
        el('acDiscuss').hidden=false;
        el('acDiscuss').querySelector('span').textContent='击杀 · '+m.left+' '+m.a+' : '+m.b+' '+m.right;
        panel.classList.add('ac-discussing');
        return;
      }
      const format=m.sport==='esports'?'bo5':m.sport;
      const next={...fresh(format,m.left,m.right),synced:true,final:m.phase==='end',a:m.a,b:m.b,minute:Math.max(0,Math.min(Math.floor(m.seconds/60),formats[format].duration||0))};
      if(!validScore(next))return;
      if(linked?.session!==m.session||state.format!==format||state.left!==m.left||state.right!==m.right)reset(next);
      else if(next.a!==state.a||next.b!==state.b||next.minute!==state.minute||next.final!==state.final){
        if(request?.board){cancel();say('记分板刚刚更新，请按最新比分重新分析。');}
        const old=state;state={...next,fav:state.fav};render();
        const result=settle(old);if(result)say(result);
      }
      linked=m;
    },
    async review(ticket){
      if(!linked||!state||!provider.enabled())return;
      commentary?.abort();
      const id=linked.session;
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),39000);
      try{
        const res=await fetch('/arena-companion',{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...provider.settings(),context:ticket.source+'，本场已经结束。'+ticket.review+' 记录：'+ticket.highlight+'。用户欢呼 '+ticket.cheers+' 次。',
            messages:[{content:'给看完比赛的我写一句暖心的散场留言。只谈观赛感受，不报比分、胜负，不提战术和下一步建议。'}]})});
        if(!res.ok||id!==linked?.session)return;
        const result=await res.json();
        if(id!==linked?.session||!result.reply)return;
        const thought=result.reply.split(/[。！!?？\n]/).map(s=>s.trim()).find(s=>
          s.length>=5&&s.length<=52&&!/主场|客场|战绩|建议|半场|反击|接下来|绝杀|扳平|逆转|击败|获胜|比分|输|赢|\d/.test(s));
        if(!thought)return;
        ticket.ai=ticket.review.split('。')[0]+'。'+thought+'！';
        say('赛后手记 · '+ticket.ai);
        return true;
      }catch{}finally{clearTimeout(timer);}
    },
    setFixtures(value){
      items=value.filter(m=>!m.example&&!m.stale);
      el('acCount').textContent=String(items.length);
      if(!state)return;
      if(selected)selected=items.find(m=>m.id&&m.id===selected.id||describe(m)===describe(selected))||selected;
      listFixtures();
      if(panel.dataset.page==='picks')showPage('picks');
      for(const list of log.querySelectorAll('.ac-inline-picks'))list.replaceChildren('首页赛程已更新，点「比赛推荐」查看。');
    },
    enter(entry){
      const key=JSON.stringify(entry);
      if(roomKey===key){
        if(entry.mode==='home'&&previousGame()&&!duel)options(['上局训练报告']);
        return;
      }
      clear();
      roomKey=key;
      el('acDock').hidden=entry.mode==='home';
      reset(fresh(entry.theme==='esports'?'bo3':entry.theme));
      void provider.refresh();
    },
    clear,
    react(type){
      const team=state?.[state?.fav]||'咱们';
      const line={cheer:team+'加油！我也喊起来了！',clap:'这波值得全场掌声！',nooo:'我也捏了把汗…',oooh:'哇！你也看激动了？',flare:'烟花安排上了！'}[type];
      if(line)showBubble(line);
    }
  };
}
