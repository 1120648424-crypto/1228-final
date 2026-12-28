import test from 'node:test';
import assert from 'node:assert/strict';
import {boxSource,inviteURL,readSharing} from '../dist/stand-invite.mjs';
import {localFilmId,parseRoomEntry} from '../dist/room-entry.mjs';

const lobby={platform:'stand',roomId:'lobby'};
const replay={platform:'stand',roomId:'arena'};
const movie={platform:'stand',roomId:localFilmId(123456,3600)};
const room={theme:'football',capacity:16,source:movie};
const local='http://127.0.0.1:4289/';
const share='http://192.168.27.11:45555/';
const host={mode:'host',room:'ABC123',...movie,hostKey:'private',playerSource:{url:'file:///personal.mp4'}};

// This suite never opens a socket or reads a real clipboard.
function page(t,href=local+'?private=1#hostKey=private'){
  const old=Object.getOwnPropertyDescriptor(globalThis,'location');
  Object.defineProperty(globalThis,'location',{value:new URL(href),configurable:true});
  t.after(()=>{
    if(old)Object.defineProperty(globalThis,'location',old);
    else delete globalThis.location;
  });
}

test('a host and a guest can start a new VIP box during a local film without carrying its identity',()=>{
  for(const entry of [host,{mode:'guest',room:host.room}]){
    const source=boxSource(room.source||entry);
    assert.deepEqual(source,lobby);
    const request={mode:'host',room:'ACDC1212',theme:room.theme,capacity:6,...source};
    assert.deepEqual(parseRoomEntry(request),request);
    assert.equal(JSON.stringify(request).includes('local-'),false);
  }
  for(const source of [null,{...movie,roomId:'local-bad'},
      {platform:'huya',roomId:'https://www.huya.com/660000?key=private'},
      {platform:'video',roomId:'https://example.invalid/p.m3u8?key=private'}])
    assert.deepEqual(boxSource(source),lobby);
  assert.deepEqual(boxSource(replay,true),lobby);
});

test('the VIP shortcut keeps a normal public channel and drops unrelated fields',()=>{
  for(const source of [replay,lobby,{platform:'huya',roomId:'660000'},{platform:'twitch',roomId:'demo'}]){
    assert.deepEqual(boxSource({...source,room:'OLD123',hostKey:'private',href:'blob:secret'}),source);
  }
});

test('the two invitation controls share a guest-only URL and a public channel allow-list',t=>{
  page(t);
  assert.equal(inviteURL(host,room),local+'#join=ABC123');
  assert.equal(inviteURL({mode:'guest',room:host.room},room,share),share+'#join=ABC123');
  assert.equal(inviteURL({room:'ABC123&private=secret'},room,share),null);
  const entry={mode:'public',...replay,playerSource:host.playerSource};
  assert.equal(inviteURL(entry,room,share),share+'#mode=public&theme=football&capacity=16&platform=stand&roomId=arena&sit=1');
  assert.equal(inviteURL({...entry,...movie},room,share),null);
  assert.equal(inviteURL({...entry,platform:'bili',roomId:'https://live.bilibili.com/123?secret'},room),null);
});

test('an explicit launcher share can be turned on or off between two copies',async t=>{
  page(t);
  let headers={};
  const fetch=t.mock.method(globalThis,'fetch',async(path,opts)=>{
    assert.equal(path,'./arena-mode');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.cache,'no-store');
    assert.equal(opts.mode,'same-origin');
    assert.deepEqual(opts.headers,{'X-Stand-Pairing':'1'});
    return new Response('shared',{headers});
  });
  const copy=async()=>inviteURL(host,room,(await readSharing()).share);
  assert.equal(await copy(),local+'#join=ABC123');
  for(const mode of ['mac','terminal']){
    headers={'X-Stand-Invite':mode,'X-Stand-Share-URL':share};
    assert.equal(await copy(),share+'#join=ABC123');
    delete headers['X-Stand-Share-URL'];
    assert.equal(await copy(),local+'#join=ABC123');
  }
  headers={'X-Stand-Share-URL':share};
  assert.equal(await copy(),local+'#join=ABC123');
  assert.equal(fetch.mock.callCount(),6);
});

test('only a plain private IPv4 base with a high port can replace the loopback origin',async t=>{
  page(t);
  let value;
  t.mock.method(globalThis,'fetch',async()=>new Response('',{headers:{
    'X-Stand-Invite':'mac','X-Stand-Share-URL':value
  }}));
  for(value of [share,'http://10.0.0.1:1024/','http://172.31.255.254:65535/']){
    assert.equal((await readSharing()).share,value);
  }
  for(value of [share+'#code',share+'?token=secret',share+'extra','file:///not-a-link',
      'http://user:pass@10.0.0.1:4288/','http://127.0.0.1:4288/','http://10.1.0.2:443/',
      'http://10.0.0.1.example.invalid:4288/','http://172.32.0.1:4288/','http://192.169.1.1:4288/','bad']){
    assert.equal((await readSharing()).share,'');
    assert.equal(inviteURL(host,room,value),local+'#join=ABC123');
  }
});

test('a cancelled request and a failed launcher never reveal a stale address',async t=>{
  page(t);
  const request=new AbortController();
  t.mock.method(globalThis,'fetch',async()=>{
    if(request.signal.aborted)throw Error('no launcher');
    request.abort();
    return new Response('',{headers:{'X-Stand-Invite':'mac','X-Stand-Share-URL':share}});
  });
  assert.deepEqual(await readSharing(request),{});
  assert.deepEqual(await readSharing(),{retry:true});
});

test('a viewer on another device keeps their own origin without probing the launcher',async t=>{
  page(t,share+'viewer/?private=1#other');
  const fetch=t.mock.method(globalThis,'fetch',()=>assert.fail('request outside loopback'));
  assert.deepEqual(await readSharing(),{});
  assert.equal(fetch.mock.callCount(),0);
  assert.equal(inviteURL(host,room,'http://10.0.0.3:45555/'),share+'viewer/#join=ABC123');
});
