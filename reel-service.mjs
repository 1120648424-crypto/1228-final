// Same-origin calendar and official programme references, never a video relay.
// Requests contain no room, audience, URL, API token or viewing history.
import {fetchReelFixtures,validReelGames} from './dist/reel-fixtures.mjs';
import {findPreviews} from './reel-editor.mjs';
import {privateIP,validHost} from './stand-lan.mjs';

function permitted(req){
  const {socket,headers:h}=req;
  const {localPort:port,localAddress:host,remoteAddress:peer}=socket;
  if(req.method!=='POST'||req.url!=='/arena-reel'||h['x-stand-reel']!=='1'||
      h['transfer-encoding']||(h['content-length']&&h['content-length']!=='0')||
      h.origin!=='http://'+h.host||(h['sec-fetch-site']&&h['sec-fetch-site']!=='same-origin'))return false;
  if(host==='127.0.0.1'&&peer===host)return [host,'localhost'].some(name=>validHost(req,name,port));
  // stand-lan's listener has already checked the subnet of a LAN visitor.
  return privateIP(host)&&privateIP(peer)&&validHost(req,host,port);
}

export function createReelFeed({clock=Date.now,fixtures=fetchReelFixtures,previews=findPreviews}={}){
  let cache,pending;
  const all=['basketball','football','esports'];
  async function load(now){
    let board;
    try{board=await fixtures({now});}catch{/* all providers offline */}
    const games=validReelGames(board?.games,clock());
    const unavailable=Array.isArray(board?.unavailable)?all.filter(k=>board.unavailable.includes(k)):all;
    let clips=[];
    if(games.length){
      try{clips=await previews(games,{now:clock()});}catch{/* the calendar still plays */}
    }
    cache={asOf:now,games,unavailable,clips};
    return cache;
  }
  return async function serve(req,res){
    const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
    if(!permitted(req))return res.writeHead(404,headers).end('{}');
    const now=clock(),ttl=cache?.unavailable.length?60000:300000;
    const fresh=cache&&now>=cache.asOf&&now-cache.asOf<ttl&&Math.floor(cache.asOf/86400000)===Math.floor(now/86400000);
    const board=fresh?cache:await (pending??=load(now).finally(()=>{pending=null;}));
    const games=validReelGames(board.games,clock()),ids=new Set(games.map(g=>g.id));
    const clips=board.clips.filter(clip=>ids.has(clip.gameId));
    if(!res.destroyed)res.writeHead(200,headers).end(JSON.stringify({...board,games,clips}));
  };
}
// The managed Mac launcher locks down global fetch after preloading the two
// metadata handlers. These functions select fixed endpoints internally and
// never forward a request URL, cookies, a free-form search or guest data.
const fetcher=globalThis.fetch.bind(globalThis);
export const serveReel=createReelFeed({
  fixtures:opts=>fetchReelFixtures({...opts,fetcher}),
  previews:(games,opts)=>findPreviews(games,{...opts,fetcher})
});
