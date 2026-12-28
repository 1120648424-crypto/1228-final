// The backdrop gets names and kickoff times only. Exercise both schedulers
// with in-memory responses and no network or host service.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchReelFixtures,validReelGames} from '../dist/reel-fixtures.mjs';

const hour=3600000,now=Date.parse('2026-12-29T00:30Z');
const kpl='https://prod.comp.smoba.qq.com/leaguesite/';
const fixtures='https://sportscore.com/api/v1/fixtures/';
const competition={basketball:'national-basketball-association',football:'english-premier-league'};
const league={league_id:'20260005',league_type_name:'kpl',league_name:'2027年KPL春季赛',status:0,
  start_time:'2026-12-30 00:00:00',end_time:'2027-04-03 23:59:59'};
const match={match_id:'2026123001',status:0,start_time:'2026-12-30 14:00:00',league_id:'20260005',
  camp1:{team_name:'西安WE',team_abbreviation:'WE'},camp2:{team_name:'深圳DYG',team_abbreviation:'DYG'}};
function event(sport='basketball',offset=hour){
  const [home,away]=sport==='basketball'?['Houston Rockets','Oklahoma City Thunder']:['Manchester United','Nottingham Forest'];
  const slug=name=>name.toLowerCase().replaceAll(' ','-');
  return {status:'upcoming',status_text:'Not started',competition_slug:competition[sport],
    time:new Date(now+offset).toISOString().replace('.000Z','+00:00'),home_score:null,away_score:null,
    home,away,home_slug:slug(home),away_slug:slug(away),home_logo:'https://unused.invalid/image'};
}
function sample(extra={}){
  return {id:'basketball-20261229-houston-rockets-oklahoma-city-thunder',ts:now+hour,
    league:'NBA',sport:'basketball',left:'火箭',right:'雷霆',source:'SportScore',keywords:['Rockets','Thunder'],...extra};
}
function fixtureFetcher(overrides={}){
  const calls=[];
  async function fetcher(url,opts){
    calls.push({url,opts});
    if(url===kpl+'leagues/open')return Response.json({code:200,results:overrides.leagues??[league]});
    if(url===kpl+'matches/open?league_id=20260005')return Response.json({code:200,results:overrides.matches??[match]});
    if(!url.startsWith(fixtures))throw Error('unexpected request');
    const params=new URL(url).searchParams;
    const sport=params.get('sport'),date=params.get('date');
    if(overrides.board)return overrides.board(sport,date);
    const matches=date==='2026-12-29'?[event(sport,sport==='basketball'?hour:2*hour)]:[];
    return Response.json({sport,date,matches});
  }
  return {calls,fetcher};
}
test('fixture lookup has six bounded, anonymous calls and no data-driven destinations',async()=>{
  const {calls,fetcher}=fixtureFetcher();
  const data=await fetchReelFixtures({now,fetcher});
  assert.deepEqual(data,{asOf:now,unavailable:[],games:[
    sample(),
    {id:'football-20261229-manchester-united-nottingham-forest',sport:'football',league:'英超',ts:now+2*hour,left:'曼联',right:'诺丁汉森林',
      source:'SportScore',keywords:['Man Utd','Nottm Forest']},
    {id:'esports-2026123001',sport:'esports',league:'KPL春季赛',ts:Date.parse('2026-12-30T06:00Z'),
      left:'西安WE',right:'深圳DYG',source:'腾讯电竞',keywords:['WE','DYG']}
  ]});
  assert.deepEqual(calls.map(c=>c.url),[
    fixtures+'?sport=basketball&date=2026-12-29&competition=national-basketball-association',
    fixtures+'?sport=basketball&date=2026-12-30&competition=national-basketball-association',
    fixtures+'?sport=football&date=2026-12-29&competition=english-premier-league',
    fixtures+'?sport=football&date=2026-12-30&competition=english-premier-league',
    kpl+'leagues/open',kpl+'matches/open?league_id=20260005'
  ]);
  for(const {opts} of calls){
    assert.equal(opts.mode,'cors');
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.referrerPolicy,'no-referrer');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.cache,'default');
    assert.equal(opts.body,undefined);
    assert.ok(opts.signal instanceof AbortSignal);
  }
  assert.doesNotMatch(JSON.stringify(data),/https?:|logo|competitions|camp1/);
});
test('UTC calendar dates are independent of the viewer and roll into a new month and year',async()=>{
  for(const [when,expected] of [
    ['2026-12-31T23:59Z',['2026-12-31','2027-01-01']],
    ['2027-06-30T23:30Z',['2027-06-30','2027-07-01']],
    ['2027-06-02T04:30Z',['2027-06-02','2027-06-03']]
  ]){
    const {calls,fetcher}=fixtureFetcher({leagues:[]});
    await fetchReelFixtures({now:Date.parse(when),fetcher});
    assert.deepEqual(calls.slice(0,4).map(c=>new URL(c.url).searchParams.get('date')),[...expected,...expected]);
    assert.equal(calls.length,5);
  }
});
test('the same UTC midnight match in two adjacent results has one stable identity',async()=>{
  const {fetcher}=fixtureFetcher({leagues:[],board:(sport,date)=>Response.json({
    sport,date,matches:sport==='basketball'?[event(sport,23.5*hour)]:[]
  })});
  const {games}=await fetchReelFixtures({now,fetcher});
  assert.deepEqual(games,[sample({id:'basketball-20261230-houston-rockets-oklahoma-city-thunder',
    ts:Date.parse('2026-12-30T00:00Z')})]);
});
test('cache accepts only fresh named fixtures through 48 hours, trims metadata and retains updated kickoffs',()=>{
  const later=sample({ts:now+2*hour});
  const first=sample({id:'earlier',ts:now+1,clickURL:'https://unused.invalid/',keywords:['<html>','Thunder']});
  const end=sample({id:'last',ts:now+48*hour});
  const games=validReelGames([null,sample(),first,later,sample({id:'copy',ts:later.ts}),end,
    sample({id:'expired',ts:now}),sample({id:'old',ts:now-1}),sample({id:'beyond',ts:end.ts+1})],now);
  assert.deepEqual(games,[{id:'earlier',ts:now+1,league:'NBA',sport:'basketball',left:'火箭',right:'雷霆',source:'SportScore'},later,end]);
  assert.deepEqual(validReelGames(games,now+2*hour),[end]);
  assert.deepEqual(validReelGames(null,now),[]);
  assert.equal(first.keywords[0],'<html>');
});
test('stale, synthetic, unsafe, unsupported, undecided or non-prematch records are discarded',()=>{
  const bad=[{example:true},{phase:'live'},{status:'STATUS_CANCELLED'},{postponed:true},{stale:true},
    {completed:true},{cancelled:true},{source:'random'},{league:'意甲'},{sport:'toString'},
    {id:'../secret'},{id:''},{left:'TBD'},{left:'待定'},{right:'待确认'},{left:'雷霆'},{left:'第三场胜者'},
    {right:'A'.repeat(55)},{right:'<iframe>'},{league:'赛程\u202e'},{ts:NaN},{ts:'1'},{ts:0}];
  for(const patch of bad)assert.deepEqual(validReelGames([sample(patch)],now),[],JSON.stringify(patch));
});
test('SportScore excludes unknown times, wrong competitions and unconfirmed or already-started fixtures',async()=>{
  const patches=[{status:'finished'},{status:'live'},{status:'postponed'},{status:'suspended'},
    {status_text:'Delayed'},{status_text:'TBD'},{home_score:'0'},{away_score:0},{home:'TBD'},
    {home_slug:'javascript:bad'},{home_slug:'../evil'},{away:'待定'},{competition_slug:'wnba'},
    {time:'2026-12-29T02:00:00'},{time:'bad'},{time:'2026-12-31T00:03:00Z'}];
  const list=[null,{},event('basketball',0),event('basketball',-hour),...patches.map(p=>({...event(),...p}))];
  const {fetcher}=fixtureFetcher({leagues:[],board:(sport,date)=>Response.json({sport,date,matches:list})});
  assert.deepEqual(await fetchReelFixtures({fetcher,now}),{games:[],asOf:now,unavailable:[]});
});
test('unknown promoted English teams use the supplied name without changing the pairing',async()=>{
  const game={...event('football'),away:'United Town',away_slug:'united-town'};
  const {fetcher}=fixtureFetcher({leagues:[],board:(sport,date)=>Response.json({sport,date,matches:[game]})});
  const {games}=await fetchReelFixtures({fetcher,now});
  assert.equal(games.length,1);
  assert.deepEqual([games[0].left,games[0].right],['曼联','United Town']);
});
test('KPL excludes foreign, invalid, postponed and live match records; no endpoint follows an untrusted season ID',async()=>{
  const invalid=fixtureFetcher({leagues:[{...league,league_id:'12&redirect=evil'},{...league,status:2},
    {...league,start_time:'2027-03-23 01:00:00'}]});
  await fetchReelFixtures({now,fetcher:invalid.fetcher});
  assert.equal(invalid.calls.length,5);
  const {fetcher}=fixtureFetcher({matches:[null,{...match,status:1},{...match,match_desc:'延期举行'},
    {...match,league_id:'1111'},{...match,win_camp:1},{...match,camp1:{team_name:'待定'}},
    {...match,camp1:{...match.camp1,score:1}},{...match,camp2:{...match.camp2,team_id:'0'}},
    {...match,start_time:'2026-12-29 14:30:00'},
    {...match,start_time:'2026-12-29 08:30:00'},{...match,start_time:'2026-12-30T08:30:00Z'}]});
  assert.equal((await fetchReelFixtures({now,fetcher})).games.some(g=>g.sport==='esports'),false);
});
test('KPL retains both club names when the published abbreviation for one club is blank',async()=>{
  const {fetcher}=fixtureFetcher({matches:[{...match,match_desc:'胜者组',
    camp1:{team_id:'10101',team_name:'常山UUG',team_abbreviation:''}}]});
  const {games}=await fetchReelFixtures({now,fetcher});
  assert.deepEqual(games.find(g=>g.sport==='esports').keywords,['UUG','DYG']);
});
test('a malformed day, a rejected source and an oversized response cannot mask another league day',async()=>{
  const {fetcher}=fixtureFetcher({board:(sport,date)=>{
    if(sport==='basketball'&&date.endsWith('30'))return new Response('error',{status:503});
    if(date.endsWith('30'))return new Response('x'.repeat(512*1024+1));
    return sport==='basketball'?Response.json({sport,date,matches:[event()]}):Response.json({items:[]});
  }});
  const data=await fetchReelFixtures({now,fetcher});
  assert.deepEqual(data.unavailable,['basketball','football']);
  assert.deepEqual(data.games.map(g=>g.sport),['basketball','esports']);
  const offline=await fetchReelFixtures({now,fetcher:async()=>{throw Error('offline');}});
  assert.deepEqual(offline,{games:[],asOf:now,unavailable:['basketball','football','esports']});
});
test('navigation aborts all in-flight requests and prevents a second KPL step',async()=>{
  const controller=new AbortController(),requests=[];
  const fetcher=(_url,{signal})=>new Promise((resolve,reject)=>{
    requests.push(signal);
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  });
  const input={now,fetcher,signal:controller.signal};
  const pending=fetchReelFixtures(input);
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  assert.equal(requests.length,5);
  assert.ok(requests.every(s=>s.aborted));
  await assert.rejects(fetchReelFixtures(input),{name:'AbortError'});
  assert.equal(requests.length,5);
});
