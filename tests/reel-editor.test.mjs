// Public metadata shapes, invented games and IDs. No requests leave the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {findPreviews} from '../reel-editor.mjs';

const now=Date.parse('2026-12-29T04:00Z'),hour=3600000;
const nba={id:'basketball-20261229-houston-rockets-oklahoma-city-thunder',
  ts:now+6*hour,sport:'basketball',source:'SportScore',
  league:'NBA',left:'火箭',right:'雷霆',keywords:['Rockets','Thunder']};
const epl={id:'football-20261229-manchester-city-liverpool',
  ts:now+hour,sport:'football',source:'SportScore',
  league:'英超',left:'曼城',right:'利物浦',keywords:['Man City','Liverpool']};
const kpl={id:'esports-2026123001',ts:now+26*hour,sport:'esports',source:'腾讯电竞',
  league:'KPL春季赛',left:'西安WE',right:'深圳DYG',keywords:['WE','DYG']};
const seeds={BV1sKS4zoEyM:'basketball',BV1NK716mESN:'football',BV1MrDZBMEbK:'esports'};
const owners={basketball:1744580599,football:1488532268,esports:392836434};
const prefix='https://api.bilibili.com/x/web-interface/';
function clip(sport,title,bvid='BV1a12345AbC',extra={}){
  return {bvid,owner:{mid:owners[sport],name:'unused',face:'https://unused.invalid/photo'},
    state:0,videos:1,rights:{autoplay:1,no_background:0,no_share:0,pay:0,no_reprint:1},
    dimension:{width:1920,height:1080,rotate:0},duration:58,pubdate:now/1000-7200,
    title,desc:'https://unused.invalid/file.mp4',...extra};
}
const a=clip('basketball','NBA 预告｜12月29日 雷霆主场迎战火箭');
const b=clip('football','英超前瞻：曼城 vs 利物浦','BV1b12345AbC');
const c=clip('esports','明日开战！2027KPL春季赛预热片：WEvsDYG','BV1c12345AbC');

function metadata(rows,detail=r=>r){
  const calls=[];
  async function fetcher(url,options){
    calls.push({url,options});
    const id=new URL(url).searchParams.get('bvid');
    if(url===prefix+'archive/related?bvid='+id){
      const list=rows[seeds[id]];
      if(list instanceof Response)return list;
      // The recommendation omits some flags. The detail is authoritative.
      return Response.json({code:0,data:list??[]});
    }
    const item=Object.values(rows).flat().find(row=>row.bvid===id);
    return Response.json({code:0,data:detail(item)});
  }
  return {calls,fetcher};
}

test('three official desks confirm only the next verified pairs, in kickoff order',async()=>{
  const {calls,fetcher}=metadata({basketball:[a],football:[b],esports:[c]});
  const result=await findPreviews([nba,kpl,epl,kpl],{now,fetcher});
  assert.deepEqual(result,[[epl,b,'英超联赛'],[nba,a,'NBA'],[kpl,c,'哔哩哔哩王者荣耀赛事']]
    .map(([g,v,author])=>({gameId:g.id,bvid:v.bvid,author,title:v.title,
      seconds:v.duration,published:v.pubdate*1000})));
  assert.equal(calls.length,6);
  const allowed=[...Object.keys(seeds).map(id=>prefix+'archive/related?bvid='+id),
    ...[a,b,c].map(row=>prefix+'view?bvid='+row.bvid)];
  assert.deepEqual(calls.map(c=>c.url).sort(),allowed.sort());
  for(const {options} of calls){
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.cache,'no-store');
    assert.equal(options.headers,undefined);
    assert.equal(options.body,undefined);
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.doesNotMatch(JSON.stringify(result),/https?:|face|desc|\.mp4/);
});

test('past, unconfirmed or out-of-window fixtures never start a request',async()=>{
  const {calls,fetcher}=metadata({});
  const games=[{ts:now},{ts:now+48*hour+1},{status:'live'},{completed:true},{example:true},
    {stale:true},{cancelled:true},{postponed:true},{left:'待定'},{right:nba.left},
    {league:'CBA'},{source:'untrusted'}].map(fields=>({...nba,...fields}));
  games.push({...kpl,league:'LPL'});
  assert.deepEqual(await findPreviews(games,{now,fetcher}),[]);
  assert.equal(calls.length,0);
});

test('recent uploads without a specific upcoming pairing cannot become a trailer',async()=>{
  const titles=['全新赛季预告','火箭球迷看雷霆前瞻','NBA 火箭 vs 雷霆','火箭 vs 湖人预告',
    '直播预告 火箭vs雷霆','火箭vs雷霆 赛后回顾和下场预告','火箭vs雷霆 预告 上一场录像',
    '火箭vs雷霆 直播回放','雷霆vs火箭 赛前预测','季前赛预热纪录片','雷霆vs火箭 前瞻 120-98',
    'NBA 前瞻 12月30日 雷霆vs火箭','今天火箭vs雷霆集锦｜预告','明晚火箭VS雷霆 宣传片',
    'NBA 2023年 火箭vs雷霆 前瞻','预告 火箭vs雷霆 <img>','预告 火箭vs雷霆 https://unused.invalid',
    '火箭vs雷霆\u202e前瞻','ReadyRockets v Thunder preview','预告 火箭 vs 雷霆 比赛延期'];
  const {calls,fetcher}=metadata({
    basketball:titles.map(title=>({...a,title})),
    football:['曼城 vs 利物浦 足总杯赛前宣传片','欧冠前瞻 曼城对利物浦'].map(title=>({...b,title})),
    esports:['2027 KPL 夏季赛预热 WEvsDYG','KPL夏季赛预告 WEvsDYG','KPL 前瞻 WEvsDYG2',
      'KPL 前瞻 XWEvsDYG','WE vs DYG 前瞻','KPL 挑战者杯预告 西安WE vs 深圳DYG',
      'WKPL春季赛 预热片：WEvsDYG'].map(title=>({...c,title}))
  });
  assert.deepEqual(await findPreviews([nba,epl,kpl],{now,fetcher}),[]);
  assert.equal(calls.length,3);
});

test('reject impersonation, timestamps outside the 72h lead, paid and non-HD media at either stage',async()=>{
  const bad=[{owner:{mid:987,name:'NBA'}},{owner:{mid:owners.football,name:'NBA'}},
    {bvid:'../bad?bvid=BV1x'},{bvid:'BV1x12345AbC/../../'},{state:-1},{videos:2},
    {duration:3},{duration:3660},{pubdate:now/1000+1},{pubdate:(nba.ts-72*hour)/1000-1},
    {dimension:{width:1280,height:720,rotate:0}},{dimension:{width:1080,height:1920,rotate:0}},
    {dimension:{width:1920,height:1080,rotate:90}},{title:null},{title:'预告 火箭vs雷霆'+'a'.repeat(150)},
    ...[{pay:1},{arc_pay:1},{ugc_pay:1},{ugc_pay_preview:1},{no_share:1},{is_360:1},{is_stein_gate:1},
      {no_background:1},{autoplay:0}].map(x=>({rights:{...a.rights,...x}}))];
  const variants=bad.map(fields=>({...a,...fields}));
  const first=metadata({basketball:variants});
  assert.deepEqual(await findPreviews([nba],{now,fetcher:first.fetcher}),[]);
  assert.equal(first.calls.length,1);
  for(const detail of [...variants,{...a,bvid:b.bvid},{...a,title:'新赛季先导片'},
    {...a,rights:{...a.rights,no_share:undefined}}]){
    const {calls,fetcher}=metadata({basketball:[a]},()=>detail);
    assert.deepEqual(await findPreviews([nba],{now,fetcher}),[]);
    assert.equal(calls.length,2);
  }
});

test('pick the most recent announcement of the soonest game and recheck identity',async()=>{
  const next={...nba,id:'basketball-99',ts:now+7*hour,left:'勇士',right:'湖人',keywords:undefined};
  const row=clip('basketball','湖人 对阵 勇士｜赛前宣传片','BV1m12345AbC',{pubdate:now/1000});
  const newer=clip('basketball','NBA Preview: Thunder vs. Rockets','BV1p12345AbC',
    {pubdate:now/1000-30,dimension:{width:3840,height:2160,rotate:0}});
  const rows={basketball:[row,a,newer,newer]};
  const {calls,fetcher}=metadata(rows);
  const result=await findPreviews([next,nba],{now,fetcher});
  assert.deepEqual(result.map(r=>r.bvid),[newer.bvid]);
  assert.equal(calls.length,2);
  const switched=metadata(rows,r=>({...r,title:row.title}));
  assert.deepEqual(await findPreviews([nba,next],{now,fetcher:switched.fetcher}),[]);
  const repeated={...nba,id:'basketball-100',ts:now+30*hour};
  const ambiguous=metadata({basketball:[newer]});
  assert.deepEqual(await findPreviews([nba,repeated],{now,fetcher:ambiguous.fetcher}),[]);
});

test('back-to-back opponents need the correct date in both recommendation and detail',async()=>{
  const tomorrow={...nba,id:'basketball-20261230-rockets-thunder',ts:Date.parse('2026-12-30T03:00Z')};
  const notify=day=>({...a,title:'NBA 火箭 vs 雷霆 赛前预告 '+day+' 11:00'});
  for(const label of ['12/29','12.29','2026/12/29','１２／２９','12 月 29 日','20261229']){
    const stale=notify(label);
    for(const {fetcher} of [metadata({basketball:[stale]}),metadata({basketball:[notify('12月30日')]},()=>stale)]){
      assert.deepEqual(await findPreviews([tomorrow],{now,fetcher}),[],label);
    }
  }
  for(const label of ['12/30','12.30','2026.12.30','１２／３０','12 月 30 日','20261230','2026-12-30']){
    const {fetcher}=metadata({basketball:[notify(label)]});
    const results=await findPreviews([nba,tomorrow],{now,fetcher});
    assert.deepEqual(results.map(c=>c.gameId),[tomorrow.id],label);
  }
});

test('season labels are not month/day dates, while a result is still excluded',async()=>{
  for(const label of ['2026/27赛季','26/27赛季','2026/27 赛季']){
    const ok=clip('football',label+' 曼城 对阵 利物浦 前瞻 12/29');
    const {fetcher}=metadata({football:[ok]});
    assert.equal((await findPreviews([epl],{now,fetcher})).length,1,label);
  }
  const recap=clip('basketball','火箭vs雷霆 2026-12-29 预告 120-98');
  assert.deepEqual(await findPreviews([nba],{now,fetcher:metadata({basketball:[recap]}).fetcher}),[]);
});

test('provider errors, MIME mismatch and body limits do not suppress a healthy league',async()=>{
  const oversized=JSON.stringify({code:0,data:[a],filler:'x'.repeat(400*1024)});
  for(const response of [
    Response.json({code:-503,data:[a]}),Response.json({code:0,data:{row:a}}),
    Response.json({code:0,data:[a]},{status:503}),
    Response.json({code:0,data:[a]},{headers:{'content-type':'video/mp4'}}),
    Response.json({code:0,data:[a]},{headers:{'content-length':'9999999'}}),
    new Response(oversized,{headers:{'content-type':'application/json'}}),
    new Response('{',{headers:{'content-type':'application/json'}})
  ]){
    const {fetcher,calls}=metadata({basketball:response,football:[b]});
    const result=await findPreviews([nba,epl],{now,fetcher});
    assert.deepEqual(result.map(p=>p.gameId),[epl.id]);
    assert.equal(calls.length,3);
  }
  assert.deepEqual(await findPreviews([nba],{now,fetcher:async()=>{throw Error('offline')}}),[]);
});

test('an external cancellation propagates to all active requests and prevents more work',async()=>{
  const controller=new AbortController(),requests=[];
  const fetcher=(_,opts)=>new Promise((resolve,reject)=>{
    requests.push(opts.signal);
    opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true});
  });
  const args={now,signal:controller.signal,fetcher};
  const pending=findPreviews([nba,epl,kpl],args);
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(requests.length,3);
  assert.ok(requests.every(s=>s.aborted));
  await assert.rejects(findPreviews([nba],args),{name:'AbortError'});
  assert.equal(requests.length,3);
});

test('the first frame cannot promote a game that already started during discovery',async()=>{
  const teaser={...a,title:'今晚 NBA火箭队主场迎战雷霆｜赛前预告'};
  const {fetcher}=metadata({basketball:[teaser]});
  const accepted=await findPreviews([nba],{now,fetcher});
  assert.deepEqual(accepted.map(p=>p.title),[teaser.title]);
  const slow=async(url,options)=>{
    await new Promise(resolve=>setTimeout(resolve,8));
    return fetcher(url,options);
  };
  assert.deepEqual(await findPreviews([{...nba,ts:now+1}],{now,fetcher:slow}),[]);
});

test('an adapter that ignores abort cannot keep the caller waiting',{timeout:1500},async()=>{
  const controller=new AbortController();
  const pending=findPreviews([nba],{now,signal:controller.signal,fetcher:()=>new Promise(()=>{})});
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
});
