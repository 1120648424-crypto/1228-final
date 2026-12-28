// All time, browser events, HTTP responses and calendar entries here are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {reelCatalog} from '../dist/reel-catalog.mjs';
import {chapter,playlist,sports,online,officialURL,embedURL,bvidOK,fixtureKey,
  pickPreview,programme,timeLeft,localKickoff} from '../dist/reel-programme.mjs';
import {reelBoard} from '../dist/reel-board.js';

const epoch=Date.parse('2026-12-29T04:00Z'),minute=60000,day=86400000;
const nba={id:'basketball-1',ts:epoch+60*minute,sport:'basketball',source:'SportScore',
  league:'NBA',left:'火箭',right:'雷霆'};
const epl={id:'football-2',ts:epoch+90*minute,sport:'football',source:'SportScore',
  league:'英超',left:'曼城',right:'利物浦'};
const kpl={id:'esports-3',ts:epoch+120*minute,sport:'esports',source:'腾讯电竞',
  league:'KPL春季赛',left:'西安WE',right:'深圳DYG'};
const clip={gameId:nba.id,author:'NBA',published:epoch-minute,title:'火箭对雷霆赛前预告',bvid:'BV1ABCDEFGHI',seconds:40};
const board={asOf:epoch,games:[nba],clips:[clip],unavailable:[]};

test('loop starts with the selected hall and interleaves the three HD catalogues in order',()=>{
  assert.deepEqual(chapter,{esports:0,basketball:8,football:16});
  const all=playlist('auto','basketball');
  assert.equal(all.length,reelCatalog.length);
  assert.equal(new Set(all.map(g=>g.bvid)).size,all.length);
  for(const item of all){
    assert.ok(item.width>=1920&&item.height>=1080);
    assert.ok(item.start>=0&&item.start<item.seconds);
    assert.ok(bvidOK(item.bvid));
  }
  for(const sport of sports){
    const group=reelCatalog.filter(g=>g.sport===sport);
    assert.ok(group.length>=5);
    assert.deepEqual(playlist(sport),group);
    assert.deepEqual(all.filter(g=>g.sport===sport),group);
    assert.equal(playlist('auto',sport)[0].sport,sport);
  }
  assert.deepEqual(all.slice(0,6).map(g=>g.sport),['basketball','football','esports','basketball','football','esports']);
  for(const mode of ['local','river','invalid']){
    assert.equal(online(mode),false);
    assert.deepEqual(playlist(mode),[]);
  }
});

test('official player and watch links pin the destination and reject non-ID input',()=>{
  const item={...clip,start:13,url:'https://unused.invalid/movie.mp4'};
  assert.equal(officialURL(item.bvid),'https://www.bilibili.com/video/'+item.bvid+'/');
  const url=new URL(embedURL(item,3.9));
  assert.equal(url.origin+url.pathname,'https://player.bilibili.com/player.html');
  assert.deepEqual(Object.fromEntries(url.searchParams),{bvid:item.bvid,autoplay:'1',muted:'1',danmaku:'0',poster:'1',t:'16'});
  assert.equal(new URL(embedURL(item,-15)).searchParams.get('t'),'0');
  assert.equal(new URL(embedURL(item,Infinity)).searchParams.get('t'),'13');
  for(const bvid of [null,42,[item.bvid],'','../'+item.bvid,item.bvid+'?t=3',item.bvid+'&url=x',item.bvid+'\n','BV1ABC/EFGHI']){
    assert.equal(bvidOK(bvid),false);
    assert.throws(()=>officialURL(bvid),TypeError);
    assert.throws(()=>embedURL({bvid}),TypeError);
  }
});

test('viewer-local midnight and year changes keep countdown and kickoff labels in sync',()=>{
  const now=new Date(2026,11,31,23,55).getTime();
  assert.equal(localKickoff(now+minute,now),'今天 23:56');
  assert.equal(localKickoff(new Date(2027,0,1,0,2).getTime(),now),'明天 00:02');
  assert.equal(localKickoff(new Date(2027,0,2,1,2).getTime(),now),'1月2日 01:02');
  assert.equal(timeLeft(epoch+day+minute+1,epoch),'24:01:01');
  assert.equal(timeLeft(epoch-1,epoch),'00:00:00');
});

test('stale or malformed feeds are distinct from a verified empty schedule',()=>{
  const failed={asOf:0,games:[],unavailable:[...sports]};
  for(const asOf of [undefined,null,NaN,String(epoch),epoch+minute+1,epoch-10*minute]){
    assert.deepEqual(programme({...board,asOf},epoch),failed);
  }
  assert.deepEqual(programme(null,epoch),failed);
  for(const asOf of [epoch+minute,epoch-10*minute+1]){
    assert.equal(programme({...board,asOf},epoch).games.length,1);
  }
  assert.deepEqual(programme({asOf:epoch,games:[],unavailable:[],clips:null},epoch),{asOf:epoch,games:[],unavailable:[]});
  const result=programme({...board,games:[kpl,{...nba,ts:epoch},epl,{...nba,cancelled:true}],
    unavailable:['football','football','invalid']},epoch);
  assert.deepEqual(result,{asOf:epoch,games:[epl,kpl],unavailable:['football']});
});

test('only one timely preview by the matching publisher may attach to each fixture',()=>{
  const wrong=[{author:'英超联赛'},{gameId:'missing'},{published:epoch+1},{published:epoch-3*day-1},
    {published:String(epoch)},{seconds:5},{seconds:361},{seconds:6.5},{title:' '},{title:'<iframe>'},
    {title:'a'.repeat(121)},{bvid:clip.bvid+'?foo'}];
  for(const patch of wrong){
    assert.deepEqual(programme({...board,clips:[null,{...clip,...patch}]},epoch).games,[nba],JSON.stringify(patch));
  }
  const eplClip={...clip,gameId:epl.id,bvid:'BV1JBCDEFGHI',author:'英超联赛',seconds:6};
  const kplClip={...clip,gameId:kpl.id,bvid:'BV1KBCDEFGHI',author:'哔哩哔哩王者荣耀赛事',seconds:360};
  const result=programme({...board,games:[kpl,nba,epl],clips:[
    {...clip,start:8,url:'https://unused.invalid/'},{...clip,bvid:'BV1LBCDEFGHI'},eplClip,kplClip]},epoch);
  for(const [i,c] of [clip,eplClip,kplClip].entries()){
    const {author,title,bvid,seconds}=c;
    assert.deepEqual(result.games[i].clip,{author,title,bvid,seconds,start:0,sport:result.games[i].sport});
  }
  assert.equal(nba.clip,undefined);
});

test('preview rotation gives each sport a turn, then fills six slots in kickoff order',()=>{
  const extra=[1,2,3,4].map(i=>({...nba,id:'extra-'+i,ts:nba.ts+i*minute}));
  const {games}=programme({...board,games:[kpl,epl,...extra,nba]},epoch);
  let last='';
  for(const target of [nba,epl,kpl,...extra.slice(0,3),nba]){
    const picked=pickPreview(games,'auto',last,epoch);
    assert.equal(picked.id,target.id);
    last=fixtureKey(picked);
  }
  assert.equal(pickPreview(games,'football','',epoch).id,epl.id);
  assert.equal(pickPreview(games,'local','',epoch),undefined);
  assert.notEqual(fixtureKey(nba),fixtureKey({...nba,ts:nba.ts+minute}));
  assert.notEqual(fixtureKey(nba),fixtureKey({...nba,left:'湖人'}));
});

test('last 15 minutes take priority while started and sub-nine-second windows are skipped',()=>{
  const near={...nba,ts:epoch+9001},edge={...epl,ts:epoch+15*minute};
  const games=[{...nba,ts:epoch},{...kpl,ts:epoch+9000},near,edge,kpl];
  assert.equal(pickPreview(games,'auto','',epoch),near);
  assert.equal(pickPreview(games,'auto',fixtureKey(near),epoch),edge);
  assert.equal(pickPreview(games,'auto',fixtureKey(edge),epoch),near);
  assert.equal(pickPreview(games,'auto','',epoch+1),edge);
  assert.equal(pickPreview(games,'esports','',epoch),kpl);
  assert.equal(pickPreview(games,'auto','',kpl.ts),undefined);
});

// A timer map lets tests await the asynchronous refresh and inspect cancellation
// without racing real time or relying on experimental clock implementations.
function browser(t,reply){
  let now=epoch;
  const timers=new Set(),requests=[];
  const env={window:new EventTarget(),navigator:{onLine:true},location:{protocol:'http:'},
    document:{hidden:false,documentElement:{dataset:{reelFeed:'on'}}}};
  for(const [name,value] of Object.entries(env)){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{
      if(descriptor)Object.defineProperty(globalThis,name,descriptor);
      else delete globalThis[name];
    });
  }
  t.mock.method(Date,'now',()=>now);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests.push({url,options});
    return reply(url,options);
  });
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{
    const job={fn,ms};
    timers.add(job);
    return job;
  });
  t.mock.method(globalThis,'clearTimeout',job=>timers.delete(job));
  const client=reelBoard(()=>{});
  return {client,requests,advance:ms=>{now+=ms;},delays:()=>[...timers].map(job=>job.ms),
    fire(ms){
      const job=[...timers].find(job=>job.ms===ms);
      assert.ok(job,'missing timer '+ms);
      timers.delete(job);now+=ms;
      return job.fn();
    }};
}

test('local client makes a body-free same-origin request, throttles manual refresh and drops stale games',async t=>{
  const {client,requests,fire,advance,delays}=browser(t,()=>Response.json({...board,asOf:Date.now(),
    games:[{...nba,ts:epoch+32000},epl]}));
  await client.refresh();
  assert.equal(requests.length,0);
  client.enable(true);client.enable(true);
  assert.deepEqual(delays(),[1100]);
  await fire(1100);
  assert.equal(requests.length,1);
  const [{url,options:{signal,...policy}}]=requests;
  assert.equal(url,'./arena-reel');
  assert.equal(signal.aborted,false);
  assert.deepEqual(policy,{method:'POST',mode:'same-origin',credentials:'omit',headers:{'X-Stand-Reel':'1'},
    redirect:'error',cache:'no-store',referrerPolicy:'origin'});
  assert.deepEqual(delays(),[300000]);
  assert.equal(client.list()[0].clip.bvid,clip.bvid);
  advance(29999);await client.refresh();
  assert.equal(requests.length,1);
  advance(1);await client.refresh();
  assert.equal(requests.length,2);
  advance(900);
  assert.deepEqual(client.list(),[epl]);
  advance(600000-900);
  assert.deepEqual(client.list(),[]);
  client.enable(false);
  assert.deepEqual(delays(),[]);
  assert.equal(client.info().asOf,0);
});

test('turning off aborts a pending request and a late response cannot overwrite a newer result',async t=>{
  let finish;
  const slow=new Promise(resolve=>{finish=resolve;});
  const {client,requests,delays}=browser(t,()=>requests.length===1?slow:Response.json({...board,games:[epl]}));
  client.enable(true);
  const pending=client.refresh();
  assert.equal(client.info().pending,true);
  await client.refresh();
  assert.equal(requests.length,1);
  client.enable(false);
  assert.equal(requests[0].options.signal.aborted,true);
  client.enable(true);
  await client.refresh();
  finish(Response.json(board));
  await pending;
  assert.deepEqual(client.list(),[epl]);
  assert.equal(client.info().pending,false);
  assert.deepEqual(delays(),[300000]);
});

test('bad HTTP status, non-JSON, timeout and partial data all retry and recover',async t=>{
  const {client,requests,fire,delays}=browser(t,(_,options)=>{
    switch(requests.length){
      case 1:return Response.json(board,{status:503});
      case 2:return new Response(JSON.stringify(board),{headers:{'Content-Type':'text/html'}});
      case 3:return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('timeout'))));
      case 4:return Response.json({...board,unavailable:['esports']});
      default:return Response.json({...board,asOf:Date.now()});
    }
  });
  client.enable(true);
  for(const delay of [1100,90000]){
    await fire(delay);
    assert.deepEqual(client.list(),[]);
    assert.equal(client.info().failed,3);
  }
  const pending=fire(90000);
  fire(12500);await pending;
  assert.equal(requests[2].options.signal.aborted,true);
  assert.equal(client.info().pending,false);
  await fire(90000);
  assert.equal(client.info().failed,1);
  assert.equal(client.list().length,1);
  await fire(90000);
  assert.equal(client.info().failed,0);
  assert.deepEqual(delays(),[300000]);
});

test('hidden or disconnected screens make no requests and coming online rechecks the calendar',async t=>{
  const {client,requests,fire,delays}=browser(t,()=>Response.json(board));
  document.hidden=true;client.enable(true);
  await client.refresh();
  assert.deepEqual(delays(),[]);
  document.hidden=false;
  navigator.onLine=false;
  window.dispatchEvent(new Event('offline'));
  await client.refresh();
  assert.equal(requests.length,0);
  navigator.onLine=true;
  window.dispatchEvent(new Event('online'));
  await fire(1100);
  assert.equal(client.list().length,1);
  window.dispatchEvent(new Event('offline'));
  assert.deepEqual(delays(),[]);
  assert.deepEqual(client.list(),[]);
});

for(const [protocol,feed] of [['file:','on'],['https:','on'],['http:',undefined]]){
  test('standalone or static '+protocol+' reads only public calendar metadata without credentials',async t=>{
    const {client,requests}=browser(t,url=>{
      const {hostname,searchParams}=new URL(url);
      if(hostname==='sportscore.com'){
        const sport=searchParams.get('sport'),date=searchParams.get('date');
        const matches=sport==='basketball'&&date==='2026-12-29'?[{
          competition_slug:'national-basketball-association',status:'upcoming',status_text:'Not started',
          home:'Houston Rockets',away:'Oklahoma City Thunder',time:'2026-12-29T05:00:00Z',
          home_slug:'houston-rockets',away_slug:'oklahoma-city-thunder',home_logo:'https://unused.invalid/logo'
        }]:[];
        return Response.json({sport,date,matches});
      }
      return Response.json({code:200,results:[]});
    });
    location.protocol=protocol;
    document.documentElement.dataset.reelFeed=feed;
    client.enable(true);
    await client.refresh();
    assert.equal(requests.length,5);
    const paths=new Set();
    for(const {url,options} of requests){
      const parsed=new URL(url);
      paths.add(parsed.origin+parsed.pathname);
      assert.equal(options.credentials,'omit');
      assert.equal(options.mode,'cors');
      assert.equal(options.referrerPolicy,'no-referrer');
      assert.equal(options.redirect,'error');
      assert.equal(options.body,undefined);
    }
    assert.deepEqual(paths,new Set(['https://sportscore.com/api/v1/fixtures/','https://prod.comp.smoba.qq.com/leaguesite/leagues/open']));
    assert.deepEqual(client.list(),[{...nba,id:'basketball-20261229-houston-rockets-oklahoma-city-thunder',
      keywords:['Rockets','Thunder']}]);
    assert.equal(client.info().failed,0);
  });
}
