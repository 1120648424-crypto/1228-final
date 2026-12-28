// The host asks for public programme metadata. Media stays at the broadcaster.
// No timer, cookie jar, user-supplied target, playback URL or player proxy.
import {huyaGame,tvGames} from './broadcasts.mjs';
import {validHost} from './stand-lan.mjs';

const rooms=[['660000','英雄联盟','lol'],['660679','无畏契约','val'],['825801','CS2','cs2']];
const channels={cctv5:'CCTV-5',cctv5plus:'CCTV-5+'};
const beijing=now=>new Date(now+8*3600000).toISOString().slice(0,10).replaceAll('-','');
const publicFlag=value=>value===0||value==='0';

function permitted(req){
  const {headers:h,socket:s}=req;
  return req.method==='POST'&&req.url==='/arena-guide'&&h['x-stand-guide']==='1'&&
    (!h['sec-fetch-site']||h['sec-fetch-site']==='same-origin')&&
    s.remoteAddress==='127.0.0.1'&&s.localAddress==='127.0.0.1'&&
    ['localhost','127.0.0.1'].some(name=>validHost(req,name,s.localPort))&&
    h.origin==='http://'+h.host&&!h['transfer-encoding']&&(!h['content-length']||h['content-length']==='0');
}

function clean(title){
  if(typeof title!=='string'||title.length>180||/[<>{}\u202a-\u202e\u2066-\u2069]|https?:|www\.|\.m3u8|录像|录播|重播|回放|集锦|付费|会员/i.test(title))return '';
  return title.replace(/\s+/g,' ').trim();
}

// Keep named events such as a swimming final even without two teams. A
// programme with no listed pairing must never acquire artificial opponents.
function television(raw,channel,now){
  const schedule=JSON.parse(raw)?.data?.[channel];
  if(!Array.isArray(schedule?.list))throw Error('节目单不可用');
  if(!publicFlag(schedule.vip_flag))return [];
  const list=[];
  for(const row of schedule.list.slice(0,250)){
    const title=clean(row?.title),ts=Number(row?.startTime)*1000,end=Number(row?.endTime)*1000;
    if(!title||!Number.isSafeInteger(ts)||!Number.isSafeInteger(end)||ts<=0||
       ts>=now+86400000||end<=now||end<=ts||end-ts>86400000||
       (row.vip_flag!=null&&!publicFlag(row.vip_flag)))continue;
    list.push({title,startTime:ts/1000,endTime:end/1000});
  }
  const matches=tvGames({data:{[channel]:{vip_flag:0,list}}},channel,now);
  const slots=new Set(matches.map(m=>m.ts));
  for(const row of list){
    const {title,startTime,endTime}=row;
    const ts=startTime*1000;
    if(slots.has(ts))continue;
    const cat=title.match(/足球|篮球|网球|乒乓球|羽毛球|排球|台球|斯诺克|赛车|田径|跳水|游泳|滑冰|滑雪|冰球|体操|赛艇|自行车|英超|欧冠|中超|世界杯|奥运会|NBA|CBA/)?.[0];
    if(!cat)continue;
    matches.push({ts,end:endTime*1000,event:title,cat,cls:'sports',platform:channels[channel],
      source:'央视节目单',broadcast:{channel}});
  }
  return matches;
}

function esports(raw,room,now){
  const game=huyaGame(raw,room,now);
  if(!game||!clean(game.event)||game.left===game.right)return [];
  // The provider publishes a start time. Its provisional end is only a
  // retention bound for the listing, never evidence that a stream is live.
  return [{...game,event:clean(game.event)}];
}

async function metadata(request,url){
  const response=await request(url,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(4500)});
  if(!response.ok||!response.body){
    await response.body?.cancel();
    throw Error('节目单不可用');
  }
  const decoder=new TextDecoder();
  let bytes=0,text='';
  for await(const part of response.body){
    bytes+=part.byteLength;
    if(bytes>2*1024*1024)throw Error('节目单过大');
    text+=decoder.decode(part,{stream:true});
  }
  return text+decoder.decode();
}

export function createGuide({request=(...args)=>fetch(...args),clock=Date.now}={}){
  let cache,pending;
  async function load(now){
    const day=beijing(now);
    const results=await Promise.allSettled([
      ...rooms.map(async room=>esports(await metadata(request,'https://www.huya.com/'+room[0]),room,now)),
      ...Object.keys(channels).map(async channel=>television(await metadata(request,
        'https://api.cntv.cn/epg/getEpgInfoByChannelNew?c='+channel+'&serviceId=tvcctv&d='+day),channel,now))
    ]);
    const records=new Map();
    let missing=0;
    for(const result of results){
      if(result.status==='rejected'){missing++;continue;}
      for(const game of result.value){
        const key=[game.broadcast.roomId||game.broadcast.channel,game.ts,game.event].join(':');
        records.set(key,game);
      }
    }
    const games=[...records.values()].sort((a,b)=>a.ts-b.ts).slice(0,48);
    const status=missing===results.length?'unavailable':missing?'partial':games.length?'ok':'empty';
    cache={status,games,asOf:now};
    return cache;
  }
  return async function serve(req,res){
    const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
    if(!permitted(req)){
      res.writeHead(404,headers).end('{}');
      return;
    }
    const now=clock(),ttl=cache?.status==='ok'?60000:10000;
    const fresh=cache&&now>=cache.asOf&&now-cache.asOf<ttl&&beijing(now)===beijing(cache.asOf);
    const guide=fresh?cache:await (pending??=load(now).finally(()=>{pending=null;}));
    if(!res.destroyed)res.writeHead(200,headers).end(JSON.stringify({
      ...guide,games:guide.games.filter(game=>game.end>clock())
    }));
  };
}
// Capture only for this fixed-endpoint, explicitly requested metadata reader.
export const serveGuide=createGuide({request:globalThis.fetch.bind(globalThis)});
