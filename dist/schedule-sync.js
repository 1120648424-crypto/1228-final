// The lobby, open previews and the event centre read the same scoreboard.
import {channelFor} from './schedule-player.js';
let pending,last;
const listeners=new Set();
export function observeScores(listener){
  listeners.add(listener);
  if(last)listener(last);
  return ()=>listeners.delete(listener);
}
export function refreshScores(){
  if(typeof document!=='undefined'&&document.documentElement.dataset.schedule!=='on')
    return Promise.resolve({games:[],local:true});
  if(pending)return pending;
  pending=(async()=>{
    try{
      const response=await fetch('./arena-schedule',{mode:'same-origin',credentials:'omit',
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9500)});
      if(!response.ok)throw Error();
      const board=await response.json();
      if(!Array.isArray(board.games))throw Error();
      // An upstream outage can return HTTP 200 with an empty league after
      // a server restart. Retain only the missing leagues marked unavailable.
      const missing=new Set(board.unavailable||[]);
      const seen=new Set(board.games.map(g=>g.id));
      const cached=(last?.games||[]).filter(g=>missing.has(g.league)&&!seen.has(g.id));
      last={unavailable:[],partial:[],...board,games:board.games.concat(cached.map(g=>({...g,stale:true})))};
    }catch{
      last={...last,unavailable:['英超','NBA'],offline:true,
        games:(last?.games||[]).map(g=>({...g,stale:true}))};
    }
    for(const listener of listeners){
      try{listener(last);}catch(error){console.error('比分界面更新失败',error);}
    }
    return last;
  })().finally(()=>pending=null);
  return pending;
}
export function asFixture(g){
  const start=new Date(g.start);
  return {...g,event:g.league,cat:g.sport==='football'?'足球':'篮球',cls:'sports',
    date:start.toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}),
    time:start.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}),
    status:g.phase==='end'?'final':g.phase,score:g.phase==='pre'?null:[g.a,g.b],platform:'ESPN'};
}
// Only the optional score centre uses a clock. The programme guide never
// initiates a request because of visibility, connectivity or a timer.
if(typeof document!=='undefined'){
  const update=()=>{
    if(document.hidden||document.documentElement.dataset.schedule!=='on'||document.querySelector('#fixtureList[open]'))return;
    if(document.querySelector('#statsPanel:not([hidden]) .sport-schedule,#fixturePreview[open][data-game]'))
      void refreshScores();
  };
  setInterval(update,20000);
  document.addEventListener('visibilitychange',update);
  window.addEventListener('online',update);
}

const clock=ts=>new Date(ts).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
function dayLabel(ts,now){
  const day=new Date(ts),today=new Date(now),tomorrow=new Date(now);
  tomorrow.setDate(today.getDate()+1);
  return day.toDateString()===today.toDateString()?'今天':day.toDateString()===tomorrow.toDateString()?'明天':
    day.toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'});
}

let guide,request;
const subscribers=new Set();
export function onListingsChanged(fn){
  subscribers.add(fn);
  return ()=>subscribers.delete(fn);
}

// The score centre shares the latest manual lookup. No browser-side requests
// to a third party, even if the user changes categories or reopens a tab.
export function listingsFor(key){
  const now=Date.now();
  return (guide?.games||[]).filter(m=>m.end>now&&(key==='guide'||
    m.left&&m.right&&(key==='broadcasts'||m.cls===key)))
    .map(m=>({...m,date:dayLabel(m.ts,now),time:clock(m.ts),start:new Date(m.ts).toISOString(),
      link:channelFor(m.broadcast).official}));
}
export async function refreshListings(key){
  return Boolean(guide&&guide.status==='ok'&&listingsFor(key).length);
}

export function guideHost(){
  return globalThis.location?.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname);
}
export function guideEventsEnabled(){
  // stand.js sets this bit only when /arena-mode confirms STAND_LOCAL=0.
  return guideHost()&&globalThis.document?.documentElement?.dataset.schedule==='on';
}

// These records are fixtures and scores only. None of their fields can
// configure a player, supply a URL or turn team names into a TV listing.
export function eventRows(games,now=Date.now()){
  const items=new Map();
  for(const m of games){
    if(!m||m.stale||m.example||!m.id||items.has(m.id)||!['pre','live'].includes(m.phase))continue;
    const ts=Date.parse(m.start),kills=m.sport==='esports';
    if(!Number.isFinite(ts)||ts>now+7*86400000||ts<now-12*3600000)continue;
    if(![m.left,m.right].every(s=>typeof s==='string'&&s.trim()&&s.length<=80))continue;
    if(m.phase==='pre'&&(ts<=now||kills))continue;
    if(m.phase==='live'&&(!Number.isFinite(m.updated)||Math.abs(now-m.updated)>300000||
       ![m.a,m.b].every(n=>Number.isSafeInteger(n)&&n>=0)))continue;
    const {id,sport,league,start,left,right,phase,a,b,seconds,clock,source}=m;
    const game={id,sport,league,start,left,right,phase,a,b,seconds,clock,source,ts};
    if(kills&&source==='OpenDota'&&m.metric==='kills'){
      items.set(id,{...game,metric:'kills',cat:'Dota 2',cls:'dota',event:'击杀数 · 不代表胜负',
        score:[a,b],date:dayLabel(ts,now),time:clock,clock:'',platform:source});
    }else if(source==='ESPN'&&['football','basketball'].includes(sport)){
      items.set(id,{...asFixture(game),date:dayLabel(ts,now)});
    }
  }
  const rows=[...items.values()].sort((a,b)=>Number(b.phase==='live')-Number(a.phase==='live')||a.ts-b.ts);
  if(rows.length<=8)return rows;
  // Keep a busy Dota feed from pushing every other sport out of view.
  const first=new Map();
  for(const m of rows)if(!first.has(m.sport))first.set(m.sport,m);
  return [...first.values(),...rows.filter(m=>first.get(m.sport)!==m)];
}

export async function requestEvents(){
  if(!guideEventsEnabled())return;
  const dota=async()=>{
    try{
      const r=await fetch('./arena-esports',{mode:'same-origin',credentials:'omit',redirect:'error',
        cache:'no-store',signal:AbortSignal.timeout(13000)});
      if(!r.ok)throw Error();
      const data=await r.json();
      if(!Array.isArray(data.games)||data.unavailable)throw Error();
      return data.games.filter(g=>g?.source==='OpenDota');
    }catch{return null;}
  };
  const [board,esports]=await Promise.all([refreshScores(),dota()]);
  return {games:[...board.games.filter(g=>g?.source==='ESPN'),...(esports||[])],
    partial:!!(!esports||board.offline||board.unavailable?.length||board.partial?.length)};
}

export function requestGuide(){
  if(!guideHost())return Promise.resolve({status:'unavailable',games:[]});
  if(request)return request;
  request=(async()=>{
    try{
      const response=await fetch('./arena-guide',{method:'POST',headers:{'X-Stand-Guide':'1'},
        mode:'same-origin',referrerPolicy:'origin',credentials:'omit',cache:'no-store',
        redirect:'error',signal:AbortSignal.timeout(6500)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!Array.isArray(data.games)||!Number.isSafeInteger(data.asOf)||
         !['ok','empty','partial','unavailable'].includes(data.status))throw Error();
      const games=data.games.filter(m=>m&&!m.example&&Number.isSafeInteger(m.ts)&&
        Number.isSafeInteger(m.end)&&m.end>m.ts&&m.end>Date.now()&&
        typeof m.event==='string'&&typeof m.cat==='string'&&channelFor(m.broadcast));
      guide={status:data.status,asOf:data.asOf,games};
    }catch{
      guide={status:'unavailable',games:[]};
    }
    for(const render of subscribers)render();
    return guide;
  })().finally(()=>{request=null;});
  return request;
}
