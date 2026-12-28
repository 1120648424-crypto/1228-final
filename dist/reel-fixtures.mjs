// Public fixture metadata only. The reel owns the refresh clock and the cache.
// In particular, team names, links and imagery from providers never select a URL.
const day=86400000;
const fixtures='https://sportscore.com/api/v1/fixtures/';
const tencent='https://prod.comp.smoba.qq.com/leaguesite/';
// Keep the URL-independent team names and both common Chinese and English
// labels. Unknown promoted clubs can still display their published name.
const sports={
  basketball:{competition:'national-basketball-association',league:'NBA',teams:{
    'Atlanta Hawks':['老鹰','Hawks'],'Boston Celtics':['凯尔特人','Celtics'],
    'Brooklyn Nets':['篮网','Nets'],'Charlotte Hornets':['黄蜂','Hornets'],
    'Chicago Bulls':['公牛','Bulls'],'Cleveland Cavaliers':['骑士','Cavaliers'],
    'Dallas Mavericks':['独行侠','Mavericks'],'Denver Nuggets':['掘金','Nuggets'],
    'Detroit Pistons':['活塞','Pistons'],'Golden State Warriors':['勇士','Warriors'],
    'Houston Rockets':['火箭','Rockets'],'Indiana Pacers':['步行者','Pacers'],
    'LA Clippers':['快船','Clippers'],'Los Angeles Clippers':['快船','Clippers'],
    'Los Angeles Lakers':['湖人','Lakers'],'Memphis Grizzlies':['灰熊','Grizzlies'],
    'Miami Heat':['热火','Heat'],'Milwaukee Bucks':['雄鹿','Bucks'],
    'Minnesota Timberwolves':['森林狼','Timberwolves'],'New Orleans Pelicans':['鹈鹕','Pelicans'],
    'New York Knicks':['尼克斯','Knicks'],'Oklahoma City Thunder':['雷霆','Thunder'],
    'Orlando Magic':['魔术','Magic'],'Philadelphia 76ers':['76人','76ers'],
    'Phoenix Suns':['太阳','Suns'],'Portland Trail Blazers':['开拓者','Trail Blazers'],
    'Sacramento Kings':['国王','Kings'],'San Antonio Spurs':['马刺','Spurs'],
    'Toronto Raptors':['猛龙','Raptors'],'Utah Jazz':['爵士','Jazz'],'Washington Wizards':['奇才','Wizards']
  }},
  football:{competition:'english-premier-league',league:'英超',teams:{
    'AFC Bournemouth':['伯恩茅斯','Bournemouth'],'Bournemouth':['伯恩茅斯','Bournemouth'],
    'Arsenal':['阿森纳','Arsenal'],'Aston Villa':['阿斯顿维拉','Aston Villa'],
    'Brentford':['布伦特福德','Brentford'],'Brighton Hove Albion':['布莱顿','Brighton'],
    'Brighton & Hove Albion':['布莱顿','Brighton'],'Chelsea':['切尔西','Chelsea'],
    'Coventry City':['考文垂','Coventry'],'Crystal Palace':['水晶宫','Crystal Palace'],
    'Everton':['埃弗顿','Everton'],'Fulham':['富勒姆','Fulham'],'Hull City':['赫尔城','Hull'],
    'Ipswich Town':['伊普斯维奇','Ipswich'],'Leeds United':['利兹联','Leeds'],
    'Liverpool':['利物浦','Liverpool'],'Manchester City':['曼城','Man City'],
    'Manchester United':['曼联','Man Utd'],'Newcastle United':['纽卡斯尔联','Newcastle'],
    'Nottingham Forest':['诺丁汉森林','Nottm Forest'],'Sunderland':['桑德兰','Sunderland'],
    'Tottenham Hotspur':['热刺','Tottenham']
  }}
};
const unsafe=/待定|未定|待决|待确认|轮空|取消|推迟|延[期迟]|腰斩|暂停|未公布|待晋级|\b(?:TBD|TBA|TBC|TBD\d+|unknown|postponed|cancelled|canceled|suspended|delayed)\b|to be (?:decided|determined|announced)|https?:|www\.|\.(?:com|net|cn|org|mp4|m3u8)\b/i;
function label(raw){
  if(typeof raw!=='string'||raw.length>48||unsafe.test(raw)||/[胜负]者/.test(raw))return '';
  const s=raw.trim();
  return /^[\p{L}\d][\p{L}\d ·.&'’()（）-]*$/u.test(s)?s:'';
}

// Never carry over stale status, arbitrary provider fields or an expired pairing
// from an initial snapshot, a saved record or an earlier request.
export function validReelGames(games,now=Date.now()){
  if(!Array.isArray(games)||!Number.isSafeInteger(now))return [];
  const latest=new Map(),seen=new Set();
  for(const row of games){
    if(!row||typeof row.sport!=='string'||typeof row.id!=='string'||!/^[a-zA-Z0-9][\w.:-]{0,79}$/.test(row.id))continue;
    const {id,sport,ts,source,keywords}=row;
    const left=label(row.left),right=label(row.right),league=label(row.league);
    if(row.example||row.stale||row.cancelled||row.canceled||row.postponed||row.completed||
       (row.phase!=null&&row.phase!=='pre')||
       (row.status!=null&&!['pre','scheduled','STATUS_SCHEDULED'].includes(row.status)))continue;
    if(!Number.isSafeInteger(ts)||ts<=now||ts>now+2*day||!league||!left||!right||
       left.toLowerCase()===right.toLowerCase())continue;
    if(sport==='esports'){
      if(source!=='腾讯电竞'||!/^KPL\p{Script=Han}{0,16}$/u.test(league))continue;
    }else if(!Object.hasOwn(sports,sport)||source!=='SportScore'||league!==sports[sport].league)continue;
    const game={id,sport,league,ts,left,right,source};
    if(Array.isArray(keywords)&&keywords.length===2&&label(keywords[0])&&label(keywords[1]))game.keywords=keywords.map(label);
    latest.set(id,game);
  }
  return [...latest.values()].sort((a,b)=>a.ts-b.ts).filter(g=>{
    const key=[g.sport,g.ts,g.left,g.right].join('|');
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  });
}

// SportScore's calendar and timestamps are UTC. Two adjacent dates can both
// include a game tipping off at 00:00. The actual kickoff date defines its ID.
function scoreboard(data,sport,date){
  if(data?.sport!==sport||data.date!==date||!Array.isArray(data.matches))throw Error('赛程格式错误');
  const games=[],{league,teams,competition}=sports[sport];
  const start=Date.parse(date+'T00:00:00Z');
  for(const match of data.matches){
    if(match?.competition_slug!==competition||match.status!=='upcoming'||match.status_text!=='Not started'||
       match.home_score!=null||match.away_score!=null||
       !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|\+00:00)$/.test(match.time))continue;
    const ts=Date.parse(match.time);
    if(!Number.isFinite(ts)||ts<start||ts>start+day||
       new Date(ts).toISOString().slice(0,19)!==match.time.slice(0,19))continue;
    const names=[label(match.home),label(match.away)];
    const slugs=[match.home_slug,match.away_slug];
    if(!names.every(Boolean)||!slugs.every(s=>typeof s==='string'&&/^[a-z0-9-]{1,30}$/.test(s)))continue;
    const id=[sport,match.time.slice(0,10).replaceAll('-',''),...slugs].join('-');
    const [[left,home],[right,away]]=names.map(n=>Object.hasOwn(teams,n)?teams[n]:[n,n]);
    games.push({id,sport,league,ts,left,right,source:'SportScore',keywords:[home,away]});
  }
  return games;
}

// Tencent publishes zone-less China Standard Time, including year boundaries.
function beijing(value){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value))return NaN;
  const iso=value.replace(' ','T'),ts=Date.parse(iso+'+08:00');
  return Number.isFinite(ts)&&new Date(ts+8*3600000).toISOString().slice(0,19)===iso?ts:NaN;
}
function results(data){
  if(data?.code!==200||!Array.isArray(data.results))throw Error('赛事列表不可用');
  return data.results;
}
function clubAlias(camp){
  // Some clubs have no abbreviation in the feed. Keep the opponent's
  // shorthand and use only a published name or its Latin part as a fallback.
  const name=label(camp?.team_name);
  return label(camp?.team_abbreviation)||name.match(/[a-z][a-z.\d]+/i)?.[0]||name;
}
const readyClub=c=>c&&!c.is_win&&(c.score==null||c.score===0)&&
  (c.team_id==null||/^[1-9]\d{0,11}$/.test(c.team_id));
async function kpl(read,now){
  const upcoming=results(await read(tencent+'leagues/open'))
    .filter(l=>l?.league_type_name==='kpl'&&[0,1].includes(l.status)&&
      /^\d{1,12}$/.test(l.league_id)&&label(l.league_name).includes('KPL')&&
      beijing(l.start_time)<=now+2*day&&beijing(l.end_time)>now)
    .sort((a,b)=>beijing(a.start_time)-beijing(b.start_time));
  if(!upcoming.length)return [];
  const {league_id,league_name,start_time,end_time}=upcoming[0];
  const league=league_name.replace(/^\d{4}年?/,'');
  const start=beijing(start_time),end=beijing(end_time);
  const matches=results(await read(tencent+'matches/open?league_id='+league_id));
  return matches.filter(m=>m?.league_id===league_id&&m.status===0&&!m.win_camp&&
      readyClub(m.camp1)&&readyClub(m.camp2)&&
      /^\d{1,16}$/.test(m.match_id)&&!unsafe.test(String(m.match_desc||'')))
    .map(m=>({id:'esports-'+m.match_id,sport:'esports',league,ts:beijing(m.start_time),
      left:m.camp1?.team_name,right:m.camp2?.team_name,source:'腾讯电竞',
      keywords:[clubAlias(m.camp1),clubAlias(m.camp2)]}))
    .filter(game=>game.ts>=start&&game.ts<=end);
}

async function metadata(fetcher,url,signal){
  signal.throwIfAborted();
  const response=await fetcher(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',
    cache:'default',redirect:'error',signal});
  // The KPL response grows every round and includes previous rounds.
  const limit=512*1024;
  if(!response.ok||!response.body||Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel();
    throw Error('赛程不可用');
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let bytes=0,text='';
  try{
    while(true){
      const {value,done}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>limit){
        await reader.cancel();
        throw Error('赛程过大');
      }
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{reader.releaseLock();}
}

export async function fetchReelFixtures({now=Date.now(),fetcher=globalThis.fetch,signal}={}){
  signal?.throwIfAborted();
  const controller=new AbortController(),cancel=()=>controller.abort();
  const timer=setTimeout(cancel,6000);
  signal?.addEventListener('abort',cancel,{once:true});
  const read=url=>metadata(fetcher,url,controller.signal);
  try{
    // Four independent league days and at most two KPL requests. One failure
    // must not hide the other league or the successful day of a partial feed.
    const dates=[now,now+day].map(ts=>new Date(ts).toISOString().slice(0,10));
    const jobs=Object.entries(sports).flatMap(([sport,{competition}])=>dates.map(date=>{
      const url=fixtures+'?sport='+sport+'&date='+date+'&competition='+competition;
      return {sport,load:async()=>scoreboard(await read(url),sport,date)};
    }));
    jobs.push({sport:'esports',load:()=>kpl(read,now)});
    const settled=await Promise.allSettled(jobs.map(job=>job.load()));
    signal?.throwIfAborted();
    const unavailable=new Set(),games=[];
    settled.forEach((result,i)=>{
      if(result.status==='fulfilled')games.push(...result.value);
      else unavailable.add(jobs[i].sport);
    });
    return {asOf:now,games:validReelGames(games,now),unavailable:[...unavailable]};
  }finally{
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
}
