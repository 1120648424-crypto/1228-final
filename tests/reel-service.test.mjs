// Exercise the real handler in memory. No socket is opened and both providers are fakes.
import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {programme} from '../dist/reel-programme.mjs';

// Match the Mac launcher: preload only the fixed-endpoint handler, then lock
// down the general transport. At no stage can this test reach a provider.
const offline=mock.fn(async()=>{throw Error('offline');});
const {createReelFeed}=await (async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=offline;
    return await import('../reel-service.mjs');
  }finally{globalThis.fetch=original;}
})();
const epoch=Date.parse('2026-12-29T04:00Z');
const game={id:'basketball-123',sport:'basketball',league:'NBA',source:'SportScore',
  ts:epoch+3600000,left:'火箭',right:'雷霆'};
const clip={gameId:game.id,bvid:'BV1ABCDEFGHI',author:'NBA',title:'火箭对雷霆赛前预告',seconds:42,published:epoch-60000};

function request({host='127.0.0.1:4289',headers,socket,...other}={}){
  return {method:'POST',url:'/arena-reel',
    headers:{host,origin:'http://'+host,'sec-fetch-site':'same-origin','x-stand-reel':'1','content-length':'0',...headers},
    socket:{localPort:4289,localAddress:'127.0.0.1',remoteAddress:'127.0.0.1',...socket},...other};
}
async function ask(serve,options){
  const response={};
  await serve(request(options),{
    setHeader(){},
    writeHead(status,headers){
      assert.equal(response.status,undefined);
      assert.match(headers['Content-Type'],/^application\/json; charset=utf-8$/i);
      assert.equal(headers['Cache-Control'],'no-store');
      assert.equal(headers['Access-Control-Allow-Origin'],undefined);
      response.status=status;
      return this;
    },
    end(body){response.data=JSON.parse(body);}
  });
  return response;
}
function feed(options={}){
  return createReelFeed({clock:()=>epoch,fixtures:async()=>({games:[game],unavailable:[]}),
    previews:async()=>[clip],...options});
}

test('the main router advertises the feed and applies its permission check before any provider call',async t=>{
  const previous=process.env.STAND_MANAGED;
  process.env.STAND_MANAGED='1';
  t.after(()=>{
    if(previous===undefined)delete process.env.STAND_MANAGED;
    else process.env.STAND_MANAGED=previous;
  });
  const locked=t.mock.method(globalThis,'fetch',async()=>{throw Error('Local service only');});
  const {server}=await import('../server.mjs');
  assert.equal(server.listening,false);
  const [route]=server.listeners('request');
  const headers={};
  await route(request({method:'GET',url:'/arena-mode'}),{
    setHeader(name,value){headers[name]=value;},
    writeHead(status,values){assert.equal(status,200);Object.assign(headers,values);return this;},
    end(){}
  });
  assert.equal(headers['X-Venue-Rooms'],'1');
  assert.equal(headers['X-Stand-Reel'],'1');
  assert.deepEqual(await ask(route,{headers:{origin:'null'}}),{status:404,data:{}});
  assert.equal(offline.mock.callCount(),0);
  const {status,data}=await ask(route);
  assert.equal(status,200);
  assert.equal(locked.mock.callCount(),0);
  assert.equal(offline.mock.callCount(),5);
  assert.deepEqual([...new Set(offline.mock.calls.map(x=>new URL(x.arguments[0]).host))].sort(),
    ['prod.comp.smoba.qq.com','sportscore.com']);
  assert.deepEqual(data.games,[]);
  assert.deepEqual(data.clips,[]);
  assert.deepEqual(data.unavailable,['basketball','football','esports']);
});

test('same-origin local and LAN readers receive the same programme without submitting viewing details',async()=>{
  const requests=[],lookups=[];
  const serve=feed({
    fixtures:async options=>{
      requests.push(options);
      return {games:[{...game,room:'ignore',url:'https://unused.invalid/'},{...game,id:'stale',ts:epoch}],unavailable:[]};
    },
    previews:async (games,options)=>{
      lookups.push([games,options]);
      return [clip,{...clip,gameId:'stale'}];
    }
  });
  const expected={status:200,data:{asOf:epoch,games:[game],clips:[clip],unavailable:[]}};
  assert.deepEqual(await ask(serve),expected);
  assert.deepEqual(await ask(serve,{host:'localhost:4289',headers:{'sec-fetch-site':undefined,'content-length':undefined}}),expected);
  assert.deepEqual(await ask(serve,{host:'192.168.8.2:4289',socket:{localAddress:'192.168.8.2',remoteAddress:'192.168.8.3'}}),expected);
  assert.deepEqual(requests,[{now:epoch}]);
  assert.deepEqual(lookups,[[[game],{now:epoch}]]);
  assert.equal(programme(expected.data,epoch).games[0].clip.bvid,clip.bvid);
});

test('foreign, ambiguous, body-bearing or unrelated requests neither populate nor read the cache',async()=>{
  let calls=0;
  const serve=feed({fixtures:async()=>{calls++;return {games:[game],unavailable:[]};}});
  const blocked=[
    {method:'GET'},{url:'/arena-reel?room=abc'},{url:'/arena-reel/'},
    {headers:{'x-stand-reel':undefined}},{headers:{'x-stand-reel':'0'}},{headers:{origin:undefined}},
    {headers:{origin:'null'}},{headers:{origin:'http://localhost:4289'}},{headers:{'sec-fetch-site':'cross-site'}},
    {headers:{'content-length':'1'}},{headers:{'transfer-encoding':'chunked'}},
    {host:'public.invalid:4289'},{host:'127.0.0.1:4290'},
    {headersDistinct:{host:['a','b']}},{headersDistinct:{host:['a'],origin:['a','b']}},
    {socket:{remoteAddress:'192.168.8.3'}},
    {host:'192.168.8.2:4289',socket:{localAddress:'192.168.8.2',remoteAddress:'203.0.113.4'}},
    {host:'192.168.8.4:4289',socket:{localAddress:'192.168.8.2',remoteAddress:'192.168.8.3'}}
  ];
  for(const count of [0,1]){
    if(count)assert.equal((await ask(serve)).status,200);
    for(const options of blocked)assert.deepEqual(await ask(serve,options),{status:404,data:{}},JSON.stringify(options));
    assert.equal(calls,count);
  }
});

test('parallel viewers share both slow stages, with kickoff rechecked after each stage and on cache hits',async()=>{
  const calendar=Promise.withResolvers(),editor=Promise.withResolvers(),ready=Promise.withResolvers();
  let now=epoch,reads=0,edits=0;
  const times=[1000,2000,3000];
  const games=times.map(ms=>({...game,id:'game-'+ms,ts:epoch+ms}));
  const serve=feed({clock:()=>now,fixtures:()=>{reads++;return calendar.promise;},
    previews:(items,opts)=>{edits++;ready.resolve({items,opts});return editor.promise;}});
  const first=ask(serve),second=ask(serve);
  now+=1000;
  calendar.resolve({games,unavailable:[]});
  assert.deepEqual(await ready.promise,{items:games.slice(1),opts:{now}});
  const third=ask(serve);
  const closed=serve(request(),{destroyed:true,writeHead(){assert.fail('disconnected viewer');}});
  now+=1000;
  editor.resolve(games.map(g=>({...clip,gameId:g.id})));
  const responses=await Promise.all([first,second,third]);
  await closed;
  for(const response of responses)assert.deepEqual(response,{status:200,data:{
    asOf:epoch,games:[games[2]],clips:[{...clip,gameId:games[2].id}],unavailable:[]}});
  now+=1000;
  assert.deepEqual((await ask(serve)).data,{asOf:epoch,games:[],clips:[],unavailable:[]});
  assert.deepEqual([reads,edits],[1,1]);
});

test('empty and partial schedules use distinct cache lifetimes and skip trailer lookup',async()=>{
  for(const [missing,ttl] of [[[],300000],[['football','football','other'],60000]]){
    let now=epoch,reads=0,edits=0;
    const serve=feed({clock:()=>now,fixtures:async()=>{reads++;return {games:[],unavailable:missing};},
      previews:async()=>{edits++;return [];}});
    const expected={asOf:epoch,games:[],clips:[],unavailable:missing.length?['football']:[]};
    assert.deepEqual((await ask(serve)).data,expected);
    now+=ttl-1;
    assert.deepEqual((await ask(serve)).data,expected);
    now++;
    assert.deepEqual((await ask(serve)).data,{...expected,asOf:now});
    assert.deepEqual([reads,edits],[2,0]);
  }
});

test('UTC day change and a clock earlier than the cache invalidate recent results',async()=>{
  const day=Date.parse('2027-01-01T00:00:00Z');
  let now=day-1000;
  const serve=feed({clock:()=>now});
  assert.equal((await ask(serve)).data.asOf,now);
  now=day;
  assert.equal((await ask(serve)).data.asOf,day);
  now=day+300001;
  assert.equal((await ask(serve)).data.asOf,now);
  now-=1000;
  assert.equal((await ask(serve)).data.asOf,now);
});

test('failed providers recover after a short retry and editor errors preserve the calendar',async()=>{
  let now=epoch,reads=0;
  const serve=feed({clock:()=>now,fixtures:async()=>{
    if(!reads++)throw Error('provider unavailable');
    return {games:[game],unavailable:[]};
  },previews:async()=>{throw Error('editor unavailable');}});
  const failed={asOf:epoch,games:[],clips:[],unavailable:['basketball','football','esports']};
  assert.deepEqual((await ask(serve)).data,failed);
  now+=59999;
  assert.deepEqual((await ask(serve)).data,failed);
  now++;
  assert.deepEqual((await ask(serve)).data,{asOf:now,games:[game],clips:[],unavailable:[]});
  assert.equal(reads,2);
});
