import {reelCatalog} from './reel-catalog.mjs';
import {validReelGames} from './reel-fixtures.mjs';

// The three eight-second chapters are cut together at exactly 24 frames/s.
// Their timecodes are also the background plates for the dynamic trailers.
export const sports=['esports','basketball','football'];
export const chapter={esports:0,basketball:8,football:16};
// Opening frames 0–59 introduce all sports. Keep that montage out of
// a named fixture's preview and leave time for the next 250ms tick.
export const previewStart={...chapter,esports:2.5};
export const previewSpan=sport=>sport==='esports'?5200:7800;
export const sportName={esports:'电竞',basketball:'NBA',football:'足球'};
export const modes=['auto',...sports,'local','river'];
export const online=mode=>mode==='auto'||sports.includes(mode);
export const groups=mode=>sports.includes(mode)?[mode]:sports;
export const playlist=(mode,first='esports')=>{
  if(!online(mode))return [];
  const order=groups(mode);
  const start=Math.max(0,order.indexOf(first));
  const rows=[...order.slice(start),...order.slice(0,start)].map(s=>reelCatalog.filter(m=>m.sport===s));
  const list=[];
  for(let i=0;i<Math.max(...rows.map(r=>r.length));i++)for(const group of rows)if(group[i])list.push(group[i]);
  return list;
};
export const fixtureKey=g=>[g.id,g.ts,g.left,g.right].join('|');
export const allowedGame=(game,mode)=>mode==='auto'||game.sport===mode;
export const textTime=(ts,opts={})=>new Date(ts).toLocaleTimeString('zh-CN',{hourCycle:'h23',hour:'2-digit',minute:'2-digit',...opts});
export function localKickoff(ts,now=Date.now()){
  const d=new Date(ts),today=new Date(now),next=new Date(now);
  next.setDate(today.getDate()+1);
  return (today.toDateString()===d.toDateString()?'今天':next.toDateString()===d.toDateString()?'明天':
    (d.getMonth()+1)+'月'+d.getDate()+'日')+' '+textTime(ts);
}
export function timeLeft(ts,now=Date.now()){
  const sec=Math.max(0,Math.ceil((ts-now)/1000));
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':');
}
export const bvidOK=value=>typeof value==='string'&&/^BV[a-zA-Z0-9]{10}$/.test(value);
export function officialURL(key){
  if(!bvidOK(key))throw TypeError('无效的节目编号');
  return 'https://www.bilibili.com/video/'+key+'/';
}
export function embedURL(item,offset=0){
  if(!bvidOK(item.bvid))throw TypeError('无效的节目编号');
  const start=Math.max(0,Math.floor((item.start||0)+(Number.isFinite(offset)?offset:0)));
  const query=new URLSearchParams({bvid:item.bvid,autoplay:'1',muted:'1',danmaku:'0',poster:'1',t:String(start)});
  return 'https://player.bilibili.com/player.html?'+query;
}
export function programme(board,now=Date.now()){
  const asOf=board?.asOf;
  if(!Number.isSafeInteger(asOf)||asOf>now+60000||now-asOf>=600000)return {asOf:0,games:[],unavailable:[...sports]};
  const games=validReelGames(board.games,now),byID=new Map(games.map(g=>[g.id,g]));
  const credits={basketball:'NBA',football:'英超联赛',esports:'哔哩哔哩王者荣耀赛事'};
  if(Array.isArray(board.clips))for(const c of board.clips){
    const game=byID.get(c?.gameId);
    if(!game||game.clip||!bvidOK(c.bvid)||c.author!==credits[game.sport]||
      !Number.isSafeInteger(c.published)||c.published>now||now-c.published>259200000||
      !Number.isSafeInteger(c.seconds)||c.seconds<6||c.seconds>360||
      typeof c.title!=='string'||!c.title.trim()||c.title.length>120||/[<>{}]/.test(c.title))continue;
    game.clip={sport:game.sport,author:c.author,bvid:c.bvid,title:c.title,seconds:c.seconds,start:0};
  }
  const unavailable=sports.filter(k=>Array.isArray(board.unavailable)&&board.unavailable.includes(k));
  return {asOf,games,unavailable};
}
// Give priority to a game in its last 15 minutes. Outside that window, show
// each league's closest matchup before moving to the next tip-off in a slate.
export function pickPreview(games,mode,lastKey='',now=Date.now()){
  const list=games.filter(g=>allowedGame(g,mode)&&g.ts>now+9000);
  const urgent=list.filter(g=>g.ts-now<=900000);
  const first=[],used=new Set();
  for(const g of list){
    if(used.has(g.sport))continue;
    used.add(g.sport);first.push(g);
  }
  const candidates=urgent.length?urgent:[...new Set([...first,...list])].slice(0,6);
  if(!candidates.length)return;
  return candidates[(candidates.findIndex(g=>fixtureKey(g)===lastKey)+1)%candidates.length];
}
