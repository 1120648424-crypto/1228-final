import {requestGuide,listingsFor,observeScores,guideHost,guideEventsEnabled,requestEvents,eventRows} from './schedule-sync.js';
import {channelFor,commonChannels} from './schedule-player.js';
import {preview} from './fixture-preview.js';

const el=id=>document.getElementById(id);
function element(tag,kind='',text=''){
  const node=document.createElement(tag);
  if(kind)node.className=kind;
  node.textContent=text;
  return node;
}

function fixtureCard(item,mini,open){
  const card=element('button','sched-card');
  card.type='button';
  card.setAttribute('aria-haspopup','dialog');
  const channel=channelFor(item.broadcast);
  if(channel){
    card.onclick=()=>preview(item,mode=>open(channel,mode,item.cat));
  }else{
    card.dataset.scoreOnly='';
    // Dota kill counts have no match-score or winner semantics. Let users
    // choose their own channel without sending kills to a score prediction.
    if(item.metric==='kills'){
      card.title='自行选择直播间';
      card.onclick=()=>el('calendarLive').click();
    }else card.onclick=()=>preview(item);
  }
  const top=element('div','sched-top');
  top.append(element('span','sched-cat '+item.cls,item.cat),element('span','sched-time',item.time));
  const match=element('div','sched-match');
  if(item.left&&item.right){
    match.append(element('b','',item.left),element('span','',item.score?.join(' ∶ ')||'vs'),element('b','',item.right));
  }else match.append(element('b','',item.event));
  const detail=element('div','sched-event',item.left?item.event:item.source);
  const date=element('div','sched-date',[item.date,item.platform,item.clock,item.stale?'缓存':''].filter(Boolean).join(' · '));
  card.append(top,match,detail,date);
  return channel?mini.card(item,card):card;
}

function channelSection(open){
  const section=element('section','guide-channels');
  section.id='guideChannels';
  section.setAttribute('aria-labelledby','guideChannelsTitle');
  const title=element('h3','','常用频道');
  title.id='guideChannelsTitle';
  const grid=element('div','guide-grid');
  for(const channel of commonChannels){
    const card=element('div','guide-channel');
    const button=element('button');
    button.type='button';
    button.dataset.channel=channel.roomId;
    button.append(element('b','',channel.name),element('span','',channel.label));
    const action=channel.platform==='cctv'?'进入看台投屏':'进入看台观看';
    button.setAttribute('aria-label',channel.name+' · '+channel.label+' · '+action);
    button.title=action;
    button.onclick=()=>open(channel,'public');
    const link=element('a','','官网 ↗');
    link.href=channel.official;
    link.target='_blank';
    link.rel='noopener noreferrer';
    link.setAttribute('aria-label','打开'+channel.label+'官网');
    card.append(button,link);
    grid.append(card);
  }
  section.append(title,grid,element('p','','点频道进入看台。央视节目请在官网播放后投屏。播出内容与观看权限以平台为准。'));
  return section;
}

export function mountLiveGuide({mini,companion,enterArena,watch,createCode}){
  const dialog=el('fixtureList'),button=el('homeScheduleBtn');
  const local=guideHost();
  const retry=el('retryFixtures'),headline=el('scheduleLiveTag'),note=el('scheduleEmpty'),grid=el('homeSchedule');
  const box=dialog.querySelector('.home-schedule'),controls=dialog.querySelector('.schedule-actions');
  const layout=box.querySelector('.schedule-layout');
  let latest,loading=false,events,expanded=false;

  function open(channel,mode,cat){
    if(!channel)return;
    mini.close();
    dialog.close();
    const entry={mode,platform:channel.platform,roomId:channel.roomId,sit:true};
    if(cat==='篮球')entry.theme='basketball';
    if(cat==='足球')entry.theme='football';
    if(channel.platform==='huya')entry.theme='esports';
    if(mode==='host')entry.room=createCode();
    enterArena(entry);
    if(mode==='public'&&cat)watch.open();
  }

  function draw(){
    const items=local?listingsFor('guide'):[];
    const online=guideEventsEnabled();
    const scores=online&&events?eventRows(events.games):[];
    const paired=[...items,...scores].filter(m=>m.left&&m.right&&m.metric!=='kills');
    companion.setFixtures(paired.slice(0,6));
    mini.render(()=>{
      const cards=[];
      if(items.length&&scores.length)cards.push(element('h3','guide-heading','节目预告 · 有频道入口'));
      cards.push(...items.map(m=>fixtureCard(m,mini,open)));
      if(scores.length){
        cards.push(element('h3','guide-heading','赛程与数据 · 未确认播出频道'));
        const rows=scores.map(m=>fixtureCard(m,mini,open));
        cards.push(...rows);
        if(scores.length>8){
          const more=element('button','guide-more');
          more.type='button';
          const limit=()=>{
            more.textContent=expanded?'收起赛程':'查看全部 '+scores.length+' 场';
            more.setAttribute('aria-expanded',String(expanded));
            for(const row of rows.slice(8))row.hidden=!expanded;
          };
          limit();
          more.onclick=()=>{
            expanded=!expanded;
            limit();
            (expanded?rows[8]:more).focus();
          };
          cards.push(more);
        }
      }
      grid.replaceChildren(...cards);
      grid.hidden=!cards.length;
    });
    retry.hidden=!local;
    retry.disabled=loading;
    retry.lastChild.textContent=loading?'查询中…':latest?'更新节目单':'查询节目单';
    note.hidden=false;
    if(!local){
      headline.textContent='频道导航';
      note.textContent='可直接选择常用频道。查询节目单请在启动看台的电脑上操作。';
    }else if(loading){
      headline.textContent='查询中';
      note.textContent=online?'正在读取公开预告、英超、NBA 和 Dota 2 数据，可以先选择常用频道。':
        '正在查询央视和虎牙的公开节目单，可以先选择常用频道。';
    }else if(!latest){
      headline.textContent='尚未查询';
      note.textContent='点击「查询节目单」后，本机将联网查询央视和虎牙的公开赛事预告'+
        (online?'，以及 ESPN 和 OpenDota 的赛程与比赛数据。':'。');
    }else if(!items.length&&!scores.length){
      const failed=latest.status==='unavailable'||latest.status==='partial'||events?.partial;
      headline.textContent=failed?'暂未获取':'暂无预告';
      note.textContent=failed?'暂时无法取得节目单。可以重试，或直接选择常用频道。':
        '节目单里暂时没有可显示的赛事预告。可以直接选择常用频道。';
    }else{
      const time=new Date(events?.asOf||latest.asOf).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
      const partial=latest.status==='partial'||latest.status==='unavailable'||events?.partial;
      headline.textContent=[items.length?items.length+' 条预告':'',scores.length?scores.length+' 场比赛':'',
        time+' 查询'].filter(Boolean).join(' · ');
      note.textContent=(partial?'部分来源暂时无法查询。':'')+'按本地时间显示。'+
        (scores.length?'赛程与数据为查询时的记录，点「打开直播间」自行选台。':'点预告查看详情，或在小窗打开官方播放器。');
    }
  }

  dialog.dataset.programmes='';
  button.dataset.programmes='';
  layout.before(controls,note);
  box.append(channelSection(open));
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-label','近期赛事');
  retry.setAttribute('aria-describedby','scheduleEmpty');
  button.onclick=()=>{
    draw();
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  };
  retry.onclick=async event=>{
    if(!event.isTrusted||!dialog.open||loading||!local)return;
    loading=true;
    expanded=false;
    draw();
    try{
      // A slow score feed cannot hold back an available programme guide.
      let pending=guideEventsEnabled()?2:1;
      const showReady=()=>{if(--pending&&dialog.open)draw();};
      const requests=[requestGuide().then(data=>{latest=data;showReady();})];
      if(pending===2)requests.push(requestEvents().then(data=>{
        events={...data,asOf:Date.now()};
        showReady();
      }));
      await Promise.all(requests);
    }
    finally{loading=false;draw();}
  };
  dialog.addEventListener('close',()=>mini.close());
  observeScores(({games})=>companion.scoreboard(games));
}
