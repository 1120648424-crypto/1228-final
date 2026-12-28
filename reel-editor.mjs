// Server-side metadata only. A recommendation supplies a possible ID, never a
// playback URL. Recheck it on the publisher's own detail record before use.
// The host owns refresh, request coalescing and any cache.
import {validReelGames} from './dist/reel-fixtures.mjs';

const desks={
  basketball:{seed:'BV1sKS4zoEyM',mid:1744580599,author:'NBA'},
  football:{seed:'BV1NK716mESN',mid:1488532268,author:'英超联赛'},
  esports:{seed:'BV1MrDZBMEbK',mid:392836434,author:'哔哩哔哩王者荣耀赛事'}
};
const endpoint='https://api.bilibili.com/x/web-interface/';
const day=86400000,limit=384*1024;
const preview=/预告|前瞻|预热|宣传片|预览|即将(?:开赛|开始|开战|打响)|一触即发|\b(?:trailer|preview|teaser)\b/i;
const recap=/回顾|回放|重播|复盘|重温|录[像播]|集锦|高光|精彩瞬间|十佳|赛后|战报|比分|赛果|赛况|纯享|经典|往届|昨日|昨天|历史|\d\s*[-比]\s*\d+(?!\d|赛季)|\b(?:vod|recap|replay|highlights?|postgame)\b/i;
const other=/直播|未开播|取消|延期|推迟|停赛|未定|待定|模拟|预测|分析|竞猜|抽奖|盘点|\b(?:live|predictions?|cancelled|postponed)\b/i;
const unsafe=/[\p{Cc}\p{Cf}<>{}]|(?:https?|javascript|data):|www\.|\.(?:com|cn|org|net|m3u8|mp4)\b/iu;
const connector=String.raw`\s*(?:队)?(?:主场|客场|即将|再度|坐镇主场|将)?\s*(?:vs\.?|v\.?|pk|对阵|迎战|对决|对垒|大战|挑战|交锋|再战|战|对|🆚|×|[-—])\s*`;

function side(name,alternative){
  // Short names from the schedule are useful for KPL (WE, DYG), but must
  // not match letters inside another team's name.
  const names=new Set([name,alternative].filter(n=>n?.length>=2));
  return [...names].map(n=>{
    const text=n.normalize('NFKC').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return {
      first:/^[a-z0-9]/i.test(text)?'(?<![a-z0-9])'+text:text,
      last:/[a-z0-9]$/i.test(text)?text+'(?![a-z0-9])':text
    };
  });
}
function pairing(game){
  const a=side(game.left,game.keywords?.[0]),b=side(game.right,game.keywords?.[1]);
  if(!a.length||!b.length)return;
  const group=(names,key)=>'(?:'+names.map(n=>n[key]).join('|')+')';
  const order=(first,last)=>group(first,'first')+connector+group(last,'last');
  return new RegExp(order(a,b)+'|'+order(b,a),'iu');
}

const chinaDate=ts=>new Date(ts+8*3600000);
function matchesDate(title,game,published){
  const {ts,league,sport}=game;
  const kick=chinaDate(ts);
  // The KPL spring split may start at the end of the previous calendar year.
  const season=title.match(/KPL\s*(春季赛|夏季赛|秋季赛|年度总决赛)/i);
  if(sport==='esports'&&season&&!league.includes(season[1]))return false;
  const year=kick.getUTCFullYear();
  for(const [,stamp] of title.matchAll(/(20\d\d)(?!\d)/g)){
    if(+stamp===year)continue;
    if(+stamp===year+1&&kick.getUTCMonth()===11&&sport==='esports'&&league.includes('春季赛'))continue;
    if(+stamp===year-1&&title.includes(stamp+'/'+String(year).slice(-2)+'赛季'))continue;
    return false;
  }
  // Relative labels in a Chinese announcement refer to its publication date.
  const offset=Math.floor(kick.getTime()/day)-Math.floor(chinaDate(published).getTime()/day);
  for(const [,word] of title.matchAll(/(今|明|后)[天日晚]/g)){
    if(offset!==['今','明','后'].indexOf(word))return false;
  }
  // The same opponents can meet again the next day. Numeric dates are
  // common on scoreboards, but 26/27赛季 designates a season.
  const dates=/(?<!\d)(\d{1,2})\s*[月/.]\s*(\d{1,2})(?!\d|\s*赛季)/g;
  for(const [,m,d] of title.matchAll(dates)){
    if(+m!==kick.getUTCMonth()+1||+d!==kick.getUTCDate())return false;
  }
  return true;
}

function candidate(row,desk,pairs,now,detail=false){
  if(typeof row?.bvid!=='string'||!/^BV1[a-zA-Z0-9]{9}$/.test(row.bvid)||
     row.owner?.mid!==desk.mid||row.state!==0||row.videos!==1||
     !Number.isSafeInteger(row.duration)||row.duration<6||row.duration>360||
     !Number.isSafeInteger(row.pubdate)||row.pubdate<1)return;
  const published=row.pubdate*1000;
  if(published>now||now-published>3*day)return;
  const {width,height,rotate}=row.dimension||{},rights=row.rights;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1920||height<1080||
     width<=height||rotate!==0||!rights||rights.autoplay!==1||rights.no_background!==0||
     rights.pay!==0||rights.ugc_pay||rights.arc_pay||rights.ugc_pay_preview||rights.is_360||rights.is_stein_gate||
     rights.no_share||detail&&rights.no_share!==0)return;
  if(typeof row.title!=='string'||row.title.length>120)return;
  // Separate full date stamps before the score filter looks for "120-98".
  const title=row.title.trim(),normal=title.normalize('NFKC')
    .replace(/(?<!\d)(20\d\d)-(\d{1,2})-(\d{1,2})(?!\d)/g,'$1年$2月$3日')
    .replace(/(?<!\d)(20\d\d)(\d\d)(\d\d)(?!\d)/g,'$1年$2月$3日');
  if(unsafe.test(normal)||!preview.test(normal)||recap.test(normal)||other.test(normal))return;
  if(desk===desks.esports&&(!/(?<![a-z])KPL(?![a-z])/i.test(normal)||/挑战者杯|世冠|国际邀请赛|K甲/.test(normal)))return;
  if(desk===desks.football&&/欧冠|足总杯|英联杯|友谊赛|欧联|社区盾|世俱杯|联赛杯/.test(normal))return;
  const matches=pairs.filter(({game,pattern})=>pattern?.test(normal)&&
    game.ts-published<=3*day&&matchesDate(normal,game,published));
  if(matches.length!==1)return;
  const {game}=matches[0];
  return {gameId:game.id,bvid:row.bvid,author:desk.author,title,seconds:row.duration,published};
}

async function metadata(fetcher,url,signal){
  try{
    signal.throwIfAborted();
    const response=await fetcher(url,{signal,redirect:'error',credentials:'omit',
      cache:'no-store',referrerPolicy:'no-referrer'});
    if(signal.aborted||!response.ok||response.redirected||!response.body||
       !/^application\/json\b/i.test(response.headers.get('content-type'))||
       Number(response.headers.get('content-length'))>limit){
      await response.body?.cancel();
      return;
    }
    const decoder=new TextDecoder();
    let bytes=0,text='';
    for await(const chunk of response.body){
      bytes+=chunk.byteLength;
      if(bytes>limit||signal.aborted)return;
      text+=decoder.decode(chunk,{stream:true});
    }
    const payload=JSON.parse(text+decoder.decode());
    if(payload?.code===0)return payload.data;
  }catch{
    // An unavailable catalogue must leave the other sports and local reel alone.
  }
}

async function discover(desk,fixtures,now,fetcher,signal){
  const rows=await metadata(fetcher,endpoint+'archive/related?bvid='+desk.seed,signal);
  if(!Array.isArray(rows)||signal.aborted)return;
  const pairs=fixtures.map(game=>({game,pattern:pairing(game)}));
  const choices=rows.slice(0,64).map(row=>candidate(row,desk,pairs,now)).filter(Boolean);
  // One discovery and at most one confirmation per league. Prefer the next
  // game, then the most recently posted trailer for that game.
  if(!choices.length)return;
  choices.sort((a,b)=>b.published-a.published);
  const pick=fixtures.map(g=>choices.find(c=>c.gameId===g.id)).find(Boolean);
  const record=await metadata(fetcher,endpoint+'view?bvid='+pick.bvid,signal);
  const result=candidate(record,desk,pairs,now,true);
  if(result?.bvid===pick.bvid&&result.gameId===pick.gameId)return result;
}

export async function findPreviews(games,{fetcher=globalThis.fetch,now=Date.now(),signal}={}){
  signal?.throwIfAborted();
  const started=performance.now();
  const fixtures=validReelGames(games,now);
  if(!fixtures.length)return [];
  const timeout=AbortSignal.timeout(4500);
  const stop=signal?AbortSignal.any([signal,timeout]):timeout;
  // Stop waiting even if an adapter does not interrupt an in-progress body
  // read on abort. Other leagues that finished in time keep their results.
  let finish;
  const deadline=new Promise(resolve=>{finish=()=>resolve(undefined);});
  stop.addEventListener('abort',finish,{once:true});
  try{
    const tasks=[];
    for(const [sport,desk] of Object.entries(desks)){
      const group=fixtures.filter(g=>g.sport===sport);
      if(group.length)tasks.push(Promise.race([discover(desk,group,now,fetcher,stop),deadline]));
    }
    const previews=(await Promise.all(tasks)).filter(Boolean);
    signal?.throwIfAborted();
    const end=now+(performance.now()-started);
    return fixtures.filter(g=>g.ts>end).map(g=>previews.find(p=>p.gameId===g.id)).filter(Boolean);
  }finally{
    stop.removeEventListener('abort',finish);
  }
}
