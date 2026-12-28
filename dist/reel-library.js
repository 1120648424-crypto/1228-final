import {sportName,localKickoff,fixtureKey,officialURL,online,textTime,allowedGame} from './reel-programme.mjs';

const el=id=>document.getElementById(id);
const node=(tag,text)=>{const item=document.createElement(tag);item.textContent=text;return item;};
const button=(label,act)=>{
  const b=node('button',label);b.type='button';b.onclick=act;
  return b;
};
function link(a,href,title){
  a.href=href;a.title=title;a.target='_blank';a.rel='noopener noreferrer';
  return a;
}

export function credit(a,source){
  const show=source==='SportScore';
  a.hidden=!show;
  if(show){
    a.textContent='赛程来自 SportScore';
    link(a,'https://sportscore.com/','Sports data by SportScore');
  }else{
    a.removeAttribute('href');a.textContent='';
  }
}

export function reelLibrary({readState,modal,join,pick,skip,setMode,previews,chooseGame,board}){
  const dlg=el('reelLibrary');
  let rendered='',signature='',showGames=false;
  function row(item){
    const li=node('div','');li.dataset.bvid=item.bvid;
    const play=button('',()=>{dlg.close();pick(item);});
    play.append(node('b',sportName[item.sport]),node('span',item.title));
    play.title='轮播这段集锦 · '+item.author;
    const enter=button('入座看',()=>{
      dlg.close();join({mode:'public',platform:'bvideo',roomId:item.bvid});
    });
    enter.setAttribute('aria-label','入座观看 '+item.title);
    const a=link(node('a','原站 ↗'),officialURL(item.bvid),item.author+' · 打开哔哩哔哩');
    a.setAttribute('aria-label','在原站看 '+item.title);
    li.append(play,enter,a);
    return li;
  }
  function games(state){
    const {mode,trailers}=state;
    const enabled=online(mode),calendar=enabled&&trailers;
    el('reelTabs').hidden=!enabled;
    el('reelUpcoming').hidden=el('reelFoot').hidden=!calendar;
    el('reelUpdate').hidden=!calendar||!showGames;
    el('reelSchedule').hidden=!calendar||!showGames;
    el('reelOnline').hidden=!enabled||calendar&&showGames;
    el('reelLineup').setAttribute('aria-pressed',String(!el('reelOnline').hidden));
    el('reelUpcoming').setAttribute('aria-pressed',String(!el('reelSchedule').hidden));
    if(!calendar)return;
    const list=board.list().filter(g=>allowedGame(g,mode));
    const {pending,failed,asOf,cooldown}=board.info();
    el('reelGamesCount').textContent=list.length||'';
    const health=el('reelHealth'),update=el('reelUpdate');
    const blocked=navigator.onLine===false;
    update.disabled=pending||blocked||cooldown>0;
    update.textContent=pending?'更新中…':!blocked&&cooldown>0?(asOf&&failed<3?'已更新':'请稍候'):'更新赛程';
    const now=Date.now();
    const key=list.map(g=>fixtureKey(g)+'|'+(g.clip?.bvid||'')+'|'+localKickoff(g.ts,now)).join(',');
    if(signature!==key){
      signature=key;
      const nodes=list.map(g=>{
        const b=button('',()=>{dlg.close();chooseGame(g);});
        b.dataset.id=g.id;
        const clock=node('time',localKickoff(g.ts));
        clock.dateTime=new Date(g.ts).toISOString();
        b.append(node('small',g.league),node('b',g.left+' 对 '+g.right),clock,node('span',g.clip?'官方预告':'看台预告'));
        b.title='在大屏看赛前预告 · '+g.source;
        return b;
      });
      el('reelGames').replaceChildren(...nodes);
    }
    const tencent=list.some(g=>g.source==='腾讯电竞');
    credit(el('reelProvider'),list.find(g=>g.source==='SportScore')?.source);
    const info=blocked?'已离线，正在播放本地影片':pending&&!list.length?'正在查询赛程…':
      (!asOf||failed===3)?'赛程暂时不可用，将自动重试':
      (list.length?'本地时间 · '+textTime(asOf)+' 更新':(failed?'暂未取得近期对阵':'近期暂无待开赛对阵'))+
      (tencent?' · 腾讯电竞':'')+(failed?' · 部分源未响应':'');
    if(health.textContent!==info)health.textContent=info;
  }
  function refresh(){
    if(!dlg.open)return;
    const state=readState(),{mode,trailers,list,current}=state;
    for(const b of dlg.querySelectorAll('[data-reel-mode]'))b.setAttribute('aria-pressed',String(b.dataset.reelMode===mode));
    const enabled=online(mode);
    el('reelTrailer').setAttribute('aria-checked',String(enabled&&trailers));
    el('reelTrailer').disabled=!enabled;
    el('reelSkip').disabled=mode==='river';
    games(state);
    const key=list.map(v=>v.bvid).join(',');
    if(key!==rendered){
      rendered=key;
      el('reelList').replaceChildren(...list.map(row));
      el('reelCount').textContent=list.length;
    }
    for(const item of el('reelList').children){
      item.firstElementChild.setAttribute('aria-pressed',String(item.dataset.bvid===current?.bvid));
    }
  }
  el('reelOpen').onclick=()=>{
    showGames=readState().preview;
    modal('reelLibrary');
    refresh();
    dlg.scrollTop=0;
    dlg.querySelector('[data-reel-mode][aria-pressed="true"]')?.focus({preventScroll:true});
  };
  for(const b of dlg.querySelectorAll('[data-reel-mode]'))b.onclick=()=>setMode(b.dataset.reelMode);
  el('reelLineup').onclick=()=>{showGames=false;refresh();};
  el('reelUpcoming').onclick=()=>{showGames=true;refresh();};
  el('reelUpdate').onclick=board.refresh;
  el('reelSkip').onclick=()=>{dlg.close();skip();};
  el('reelNext').onclick=skip;
  el('reelTrailer').onclick=()=>{
    showGames=!readState().trailers;
    previews(showGames);
  };
  return {refresh};
}
