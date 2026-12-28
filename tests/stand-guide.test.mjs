// All requests, clocks and responses are in memory. These fixtures never open
// a socket, start a browser, contact a provider or instantiate a media player.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuide} from '../stand-guide.mjs';
import {commonChannels,channelFor,playerRoutes} from '../dist/schedule-player.js';
import {eventRows,requestGuide,requestEvents,listingsFor,refreshListings} from '../dist/schedule-sync.js';
import {mountLiveGuide} from '../dist/live-guide.js';

const stamp=Date.parse('2026-12-14T10:00:00+08:00');
function local(){
  return {
    method:'POST',url:'/arena-guide',
    socket:{localPort:4289,localAddress:'127.0.0.1',remoteAddress:'127.0.0.1'},
    headers:{host:'127.0.0.1:4289',origin:'http://127.0.0.1:4289',
      'x-stand-guide':'1','sec-fetch-site':'same-origin','content-length':'0'}
  };
}
async function ask(serve,req=local()){
  const out={
    writeHead(status,headers){this.status=status;this.headers=headers;return this;},
    end(value){this.data=JSON.parse(value);}
  };
  await serve(req,out);
  assert.equal(out.headers['Cache-Control'],'no-store');
  assert.match(out.headers['Content-Type'],/^application\/json/);
  return out;
}
function page(title,pay=0,secret=0){
  return new Response('<h2 id="J_roomTitle" title="'+title+'"></h2>'+
    JSON.stringify({isSecret:secret,isPayRoom:pay}));
}
function epg(channel,programmes,vip_flag=0){
  return Response.json({data:{[channel]:{vip_flag,list:programmes}}});
}
function programme(title,offset=600,duration=1800){
  return {title,startTime:stamp/1000+offset,endTime:stamp/1000+offset+duration};
}
const announcement='【预告】14日16点WEG vs OIG 解说主持杯';

test('only a same-origin manual lookup on the local host contacts the guide',async()=>{
  let calls=0;
  const serve=createGuide({clock:()=>stamp,request:async()=>{calls++;throw Error('fixture');}});
  assert.equal(calls,0);
  for(const feature of [
    r=>r.method='GET', r=>delete r.headers['x-stand-guide'],
    r=>r.socket.remoteAddress='192.168.10.11', r=>r.socket.localAddress='192.168.10.10',
    r=>r.socket.localPort++,r=>delete r.headers.origin,r=>r.headers['sec-fetch-site']='cross-site',
    r=>r.url+='?day=20261214',r=>r.headers['content-length']='1'
  ]){
    const req=local();feature(req);
    assert.equal((await ask(serve,req)).status,404);
  }
  assert.equal(calls,0);
  const req=local();
  req.headers.host='localhost:4289';req.headers.origin='http://localhost:4289';
  const out=await ask(serve,req);
  assert.equal(out.status,200);
  assert.deepEqual(out.data,{games:[],asOf:stamp,status:'unavailable'});
  assert.equal(calls,5);
});

test('only fixed metadata, no guesses about availability, mixed sports with and without teams',async()=>{
  const requests=[];
  const serve=createGuide({clock:()=>stamp,request:async(url,init)=>{
    requests.push({url,init});
    if(url.endsWith('/660000'))return page(announcement);
    if(url.endsWith('/660679'))return page(announcement,1);
    if(url.endsWith('/825801'))return page(announcement,0,1);
    if(url.includes('c=cctv5plus'))return epg('cctv5plus',[programme('跳水决赛')],1);
    return epg('cctv5',[
      programme('英超第15轮 利物浦—利兹联（4K）'),programme('英超第15轮 利物浦—利兹联（4K）'),
      programme('实况录像 英超第15轮 利物浦—利兹联'),programme('跳水世界杯 · 决赛',-100),
      programme('体育新闻',2400),programme('篮球集锦',2400),programme('足球重播',2400),
      programme('足球 甲—乙',-4200,600),programme('足球 甲—乙',860,0),
      {...programme('篮球 甲—乙',900),vip_flag:1},programme('足球 甲—乙',86401)
    ]);
  }});
  const [a,b]=await Promise.all([ask(serve),ask(serve)]);
  assert.deepEqual(a.data,b.data);
  assert.equal(a.data.status,'ok');
  assert.deepEqual(requests.map(r=>r.url),[
    'https://www.huya.com/660000','https://www.huya.com/660679','https://www.huya.com/825801',
    'https://api.cntv.cn/epg/getEpgInfoByChannelNew?c=cctv5&serviceId=tvcctv&d=20261214',
    'https://api.cntv.cn/epg/getEpgInfoByChannelNew?c=cctv5plus&serviceId=tvcctv&d=20261214'
  ]);
  for(const {init} of requests){
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.body,undefined);
  }
  const games=a.data.games;
  assert.deepEqual(games.map(g=>[g.left,g.right]),[
    [undefined,undefined],['利物浦','利兹联'],['WEG','OIG']
  ]);
  assert.equal(games[0].event,'跳水世界杯 · 决赛');
  assert.equal(games[2].ts,stamp+6*3600000);
  for(const game of games)assert.ok(channelFor(game.broadcast));
  assert.doesNotMatch(JSON.stringify(a.data),/https?:|\.m3u8|直播中|免费|isSecret/);
});

test('a failed or slow programme provider leaves good data usable, then retries on demand',async()=>{
  let now=stamp,count=0;
  const serve=createGuide({clock:()=>now,request:async url=>{
    count++;
    if(now>stamp+12000)return url.includes('cntv.cn')?
      epg(new URL(url).searchParams.get('c'),[]):page('频道介绍');
    if(url.endsWith('/660000'))return page(announcement);
    if(url.endsWith('/660679'))return new Response('x'.repeat(2*1024*1024+1));
    if(url.endsWith('/825801'))return page('无日期的旧标题');
    if(url.includes('c=cctv5plus'))return new Response('unavailable',{status:503});
    return new Response('invalid document');
  }});
  const a=await ask(serve);
  assert.equal(a.data.status,'partial');
  assert.equal(a.data.games.length,1);
  now+=9000;
  assert.deepEqual((await ask(serve)).data,a.data);
  assert.equal(count,5);
  now+=4000;
  assert.equal((await ask(serve)).data.status,'empty');
  assert.equal(count,10);
});

test('cached programmes disappear immediately at the published end time',async()=>{
  let now=stamp,calls=0;
  const serve=createGuide({clock:()=>now,request:async url=>{
    calls++;
    if(url.includes('c=cctv5&'))return epg('cctv5',[programme('游泳决赛',-500,502)]);
    if(url.includes('c=cctv5plus'))return epg('cctv5plus',[]);
    return page('频道简介');
  }});
  assert.equal((await ask(serve)).data.games.length,1);
  now+=2500;
  assert.equal((await ask(serve)).data.games.length,0);
  assert.equal(calls,5);
});

test('five permanent official destinations are separate from announced fixtures',()=>{
  assert.equal(new Set(commonChannels.map(c=>c.official)).size,5);
  for(const item of commonChannels){
    const tv=item.platform==='cctv';
    assert.equal(new URL(item.official).hostname,tv?'tv.cctv.com':'www.huya.com');
    assert.equal(channelFor(tv?{channel:item.roomId}:{roomId:item.roomId}),item);
    assert.doesNotMatch(JSON.stringify(item),/直播中|免费/);
  }
  assert.equal(channelFor({roomId:'1'}),undefined);
  assert.equal(channelFor({roomId:'660000',channel:'cctv5'}),undefined);
});

test('the UI calls only the local POST endpoint. Category changes reuse saved listings',async t=>{
  globalThis.location={protocol:'http:',hostname:'localhost'};
  t.after(()=>{delete globalThis.location;});
  t.mock.method(Date,'now',()=>stamp);
  const responses=[Response.json({status:'ok',asOf:stamp,games:[
    {cat:'足球',cls:'sports',event:'足球联赛',left:'甲',right:'乙',ts:stamp,end:stamp+3600000,broadcast:{channel:'cctv5'}},
    {cat:'游泳',cls:'sports',event:'自由泳',ts:stamp,end:stamp+300000,broadcast:{channel:'cctv5plus'}},
    {cat:'篮球',cls:'sports',event:'示例',example:true,ts:stamp,end:stamp+60000,broadcast:{channel:'cctv5'}},
    {cat:'足球',cls:'sports',event:'未知',ts:stamp,end:stamp+60000,broadcast:{roomId:'777'}}
  ]}),new Response('unavailable',{status:503})];
  const stub=t.mock.method(globalThis,'fetch',async()=>responses.shift());
  assert.equal(typeof mountLiveGuide,'function');
  assert.equal(stub.mock.callCount(),0);
  await Promise.all([requestGuide(),requestGuide()]);
  assert.equal(stub.mock.callCount(),1);
  const [url,init]=stub.mock.calls[0].arguments;
  assert.equal(url,'./arena-guide');
  assert.equal(init.method,'POST');
  assert.equal(init.headers['X-Stand-Guide'],'1');
  assert.equal(init.mode,'same-origin');
  assert.equal(init.credentials,'omit');
  assert.equal(init.referrerPolicy,'origin');
  assert.equal(init.body,undefined);
  assert.deepEqual(listingsFor('guide').map(g=>g.event),['足球联赛','自由泳']);
  await refreshListings('sports');
  assert.equal(listingsFor('sports')[0].link,'https://tv.cctv.com/live/cctv5/');
  assert.equal(listingsFor('sports').length,1);
  assert.equal(stub.mock.callCount(),1);
  assert.equal((await requestGuide()).status,'unavailable');
  assert.deepEqual(listingsFor('guide'),[]);
  assert.equal(commonChannels.length,5);
});

// No navigation, external window or video is created.
function guideFixture(t,host,enabled=false){
  t.after(()=>{delete globalThis.document;delete globalThis.location;});
  const nodes=new Map(),entries=[];
  function get(id){
    if(!nodes.has(id))nodes.set(id,element());
    return nodes.get(id);
  }
  function element(){
    return {
      children:[],dataset:{},lastChild:{},querySelector:get,
      setAttribute(){},addEventListener(){},before(){},focus(){},
      replaceChildren(...items){this.children=items;},
      append(...items){this.children.push(...items);},
      showModal(){this.open=true;},close(){this.open=false;},
      click(){this.onclick?.();}
    };
  }
  globalThis.document={getElementById:get,createElement:element,documentElement:{dataset:{}}};
  if(enabled)document.documentElement.dataset.schedule='on';
  globalThis.location={protocol:'http:',hostname:host};
  const mini={render:draw=>draw(),close(){},card:(item,card)=>{card.playable=true;return card;}};
  const companion={setFixtures(games){this.games=games;},scoreboard(){}};
  mountLiveGuide({mini,companion,enterArena:value=>entries.push(value)});
  return {get,entries,companion};
}

test('opening the calendar is local. A failed lookup preserves all channel actions and links',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:503}));
  for(const host of ['127.0.0.1','192.168.1.2']){
    const {get,entries}=guideFixture(t,host);
    const retry=get('retryFixtures'),dialog=get('fixtureList'),home=get('homeScheduleBtn');
    const local=host==='127.0.0.1',previous=request.mock.callCount();
    await retry.onclick({isTrusted:true});
    home.onclick();
    assert.equal(dialog.open,true);
    assert.equal(retry.hidden,!local);
    await retry.onclick({isTrusted:false});
    assert.equal(request.mock.callCount(),previous);
    await retry.onclick({isTrusted:true});
    assert.equal(request.mock.callCount(),previous+Number(local));
    assert.equal(get('scheduleLiveTag').textContent,local?'暂未获取':'频道导航');
    const section=get('.home-schedule').children.find(c=>c.id==='guideChannels');
    const channels=section.children.find(c=>c.className==='guide-grid').children;
    assert.equal(channels.length,5);
    for(const [i,row] of channels.entries()){
      const [button,link]=row.children;
      assert.equal(link.href,commonChannels[i].official);
      assert.equal(link.rel,'noopener noreferrer');
      home.onclick();
      button.onclick();
      assert.equal(dialog.open,false);
      const entry=entries.at(-1);
      assert.equal(entry.roomId,commonChannels[i].roomId);
      assert.equal(entry.platform,commonChannels[i].platform);
      assert.equal(entry.sit,true);
      assert.equal(entry.mode,'public');
    }
    assert.equal(request.mock.callCount(),previous+Number(local));
  }
});

const sport={id:'football-42',source:'ESPN',sport:'football',left:'利物浦',right:'利兹联',league:'英超',
  start:new Date(stamp+3600000).toISOString(),phase:'pre',updated:stamp,clock:'未开始',a:0,b:0};
const kills={id:'dota-27',source:'OpenDota',sport:'esports',left:'甲',right:'乙',league:'Dota 2 · 击杀',
  start:new Date(stamp-1200000).toISOString(),phase:'live',updated:stamp-11000,metric:'kills',clock:'20′',a:10,b:13};

test('score-only fixtures cannot configure a player and kill counts never become match scores',()=>{
  const rows=eventRows([
    {...sport,broadcast:{channel:'cctv5'},link:'https://invalid.example/',example:true},
    {...sport,broadcast:{channel:'cctv5'},link:'https://invalid.example/'},sport,
    {...sport,id:'past',phase:'end'},{...sport,id:'cancelled',phase:'cancelled'},
    {...sport,id:'old',stale:true},{...sport,id:'late',start:new Date(stamp-5000).toISOString()},
    {...sport,id:'nba',sport:'basketball',league:'NBA',phase:'live',a:98,b:101,
      start:new Date(stamp-120000).toISOString(),clock:'第4节 2:01'},
    {...kills,id:'expired',updated:stamp-310000},{...kills,id:'negative',a:-1},
    {...kills,id:'no-team',right:''},{...kills,id:'wrong',metric:'points'},kills
  ],stamp);
  assert.deepEqual(rows.map(g=>g.id),['dota-27','nba','football-42']);
  assert.equal(rows[0].metric,'kills');
  assert.match(rows[0].event,/击杀数.*不代表胜负/);
  assert.equal(rows[1].cat,'篮球');
  assert.deepEqual(rows[1].score,[98,101]);
  assert.equal(rows[2].score,null);
  for(const game of rows){
    assert.equal(game.broadcast,undefined);
    assert.equal(game.link,undefined);
    assert.deepEqual(playerRoutes(game),[]);
  }
});

test('guests cannot query upstream even on an online server. Local mode ignores scores',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:503}));
  for(const host of ['192.168.1.2','example.test']){
    const {get}=guideFixture(t,host,true);
    get('homeScheduleBtn').onclick();
    assert.equal(get('retryFixtures').hidden,true);
    await get('retryFixtures').onclick({isTrusted:true});
    await requestGuide();
    await requestEvents();
    assert.equal(fetch.mock.callCount(),0);
  }
  const {get}=guideFixture(t,'localhost');
  get('homeScheduleBtn').onclick();
  await get('retryFixtures').onclick({isTrusted:true});
  assert.deepEqual(fetch.mock.calls.map(c=>c.arguments[0]),['./arena-guide']);
});

test('one explicit local click in online mode adds ESPN and OpenDota with a distinct label',async t=>{
  t.mock.method(Date,'now',()=>stamp);
  const board={cat:'英雄联盟',cls:'lol',event:'解说主持杯',left:'A',right:'B',
    ts:stamp,end:stamp+600000,broadcast:{roomId:'660000'}};
  const data={
    './arena-guide':{status:'ok',asOf:stamp,games:[board]},
    './arena-schedule':{games:[sport],partial:[],unavailable:[]},
    './arena-esports':{games:[kills],unavailable:false}
  };
  const fetch=t.mock.method(globalThis,'fetch',async url=>Response.json(data[url]));
  const {get,companion}=guideFixture(t,'127.0.0.1',true);
  const home=get('homeScheduleBtn'),retry=get('retryFixtures');
  home.onclick();
  await retry.onclick({isTrusted:false});
  assert.equal(fetch.mock.callCount(),0);
  await Promise.all([retry.onclick({isTrusted:true}),retry.onclick({isTrusted:true})]);
  assert.deepEqual(fetch.mock.calls.map(c=>c.arguments[0]).sort(),Object.keys(data).sort());
  for(const req of fetch.mock.calls){
    const options=req.arguments[1];
    assert.equal(options.mode,'same-origin');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
  }
  const rows=get('homeSchedule').children;
  assert.deepEqual(rows.filter(row=>row.className==='guide-heading').map(row=>row.textContent),
    ['节目预告 · 有频道入口','赛程与数据 · 未确认播出频道']);
  assert.equal(rows.filter(row=>row.playable).length,1);
  const scores=rows.filter(row=>Object.hasOwn(row.dataset,'scoreOnly'));
  assert.equal(scores.length,2);
  assert.deepEqual(companion.games.map(g=>g.left),['A','利物浦']);
  let manual=0;
  get('calendarLive').onclick=()=>manual++;
  scores[0].click();
  assert.equal(manual,1);
  get('fixtureList').close();home.onclick();
  assert.equal(fetch.mock.callCount(),3);
  assert.doesNotMatch(get('scheduleEmpty').textContent,/免费|直播中/);

  delete data['./arena-guide'];
  delete data['./arena-esports'];
  await retry.onclick({isTrusted:true});
  const left=get('homeSchedule').children;
  assert.equal(left.filter(row=>row.playable).length,0);
  assert.equal(left.filter(row=>Object.hasOwn(row.dataset,'scoreOnly')).length,1);
  assert.match(get('scheduleEmpty').textContent,/部分来源/);
  assert.equal(get('.home-schedule').children[0].id,'guideChannels');
});

test('the Bilibili alias is an optional second choice on the matching LoL announcement only',t=>{
  t.mock.method(Date,'now',()=>stamp);
  const item={cls:'lol',event:'解说主持杯',broadcast:{roomId:'660000'},end:stamp+1};
  const [main,alt]=playerRoutes(item);
  assert.equal(main.name,'虎牙');
  assert.equal(alt.optional,true);
  assert.match(alt.name,/可选频道/);
  assert.equal(alt.official,'https://live.bilibili.com/6');
  assert.equal(new URL(alt.src).hostname,'www.bilibili.com');
  assert.equal(new URL(alt.src).searchParams.get('cid'),'7734200');
  assert.equal(playerRoutes({...item,cls:'val'}).length,1);
  assert.equal(playerRoutes({...item,event:'其他比赛'}).length,1);
  assert.deepEqual(playerRoutes({...item,example:true}),[]);
  assert.deepEqual(playerRoutes({...item,end:stamp}),[]);
});

test('the guide is usable before a slow board responds. Expanding scores is local and preserves every sport',async t=>{
  t.mock.method(Date,'now',()=>stamp);
  let finish;
  const waiting=new Promise(resolve=>{finish=resolve;});
  const stub=t.mock.method(globalThis,'fetch',async url=>{
    if(url==='./arena-guide')return Response.json({status:'ok',asOf:stamp,games:[
      {cat:'游泳',event:'自由泳决赛',ts:stamp,end:stamp+1200000,broadcast:{channel:'cctv5'}}
    ]});
    if(url==='./arena-schedule')return Response.json({games:[
      sport,{...sport,id:'basketball-1',sport:'basketball',league:'NBA'}
    ]});
    if(url==='./arena-esports')return waiting;
    assert.fail('unexpected request '+url);
  });
  const {get}=guideFixture(t,'localhost',true);
  get('homeScheduleBtn').onclick();
  const retry=get('retryFixtures');
  const query=retry.onclick({isTrusted:true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(retry.disabled,true);
  assert.equal(get('homeSchedule').children.filter(c=>c.playable).length,1);
  finish(Response.json({games:Array.from({length:10},(_,i)=>({...kills,id:'dota-'+i}))}));
  await query;
  assert.equal(retry.disabled,false);
  const all=get('homeSchedule').children,more=all.find(c=>c.className==='guide-more');
  const visible=()=>all.filter(c=>Object.hasOwn(c.dataset,'scoreOnly')&&!c.hidden);
  const labels=visible().map(row=>row.children[0].children[0].textContent);
  assert.equal(labels.length,8);
  for(const label of ['Dota 2','篮球','足球'])assert.ok(labels.includes(label));
  more.click();
  assert.equal(visible().length,12);
  more.click();
  assert.equal(visible().length,8);
  assert.equal(stub.mock.callCount(),3);
});
