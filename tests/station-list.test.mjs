import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSource,detectSource,liveAddress} from '../dist/media.js';
import {stations} from '../dist/station-list.js';

test('one mobile share yields one address, never an automatic navigation',()=>{
  for(const [value,kind,id] of [
    ['来看节目 https://m.huya.com/70123?from=share 复制打开','huya','70123'],
    ['【直播】https://m.live.bilibili.com/blanc/6789?source=mobile。','bili','6789'],
    ['https://live.bilibili.com/h5/1234','bili','1234'],
    ['https://m.douyu.com/88888?share=0','douyu','88888'],
    ['直播间 https://live.douyin.com/98765，点此进入','douyin','98765'],
    ['https://www.twitch.tv/Channel_One','twitch','channel_one'],
    ['https://www.youtube.com/live/AbcDE-123_4?feature=share','youtube','AbcDE-123_4'],
    ['https://www.bilibili.com/video/BV1G23456XYZ/?share=1','bvideo','BV1G23456XYZ']
  ]){
    const link=liveAddress(value);
    assert.equal(detectSource(link),kind);
    assert.equal(parseSource(kind,link).id,id);
  }
  const ambiguous='直播 https://www.huya.com/123 或 https://live.bilibili.com/123';
  assert.equal(liveAddress(ambiguous),ambiguous);
  assert.equal(detectSource(ambiguous),null);
  const long='https://media.example.org/live.m3u8?token='+('Abc'.repeat(1700))+'&x=%2B%2F';
  assert.equal(liveAddress(long),long);
  assert.equal(parseSource('video',long).id,long);
  assert.equal(parseSource('video',long+long),null);
});

test('only a deliberate HTTPS webpage can appear on the tab capture card',()=>{
  const address='https://example.org/watch/a?ticket=abc#t';
  assert.equal(detectSource(address),'website');
  assert.deepEqual(parseSource('website',address),{kind:'website',id:address,url:address,title:'example.org'});
  for(const value of ['../a','file:///tmp/x','data:,xyz','javascript:foo','http://example.org/x',
    'https://user:pass@example.org/x','https://www.huya.com.example.org/1','https://example.org:8123/',
    'https://127.0.0.1/','https://localhost/','https://example.org/\\x','https://example.org/ x']){
    assert.equal(parseSource('website',value),null,value);
  }
});

test('saving a channel never stores its address, query, caption, direct media or room code',()=>{
  const saved=[];
  const pins=stations(()=>null,t=>saved.push(t));
  pins.toggle(parseSource('huya','https://www.huya.com/70123?from=private'));
  assert.equal(saved[0],'[["huya","70123"]]');
  for(const item of [parseSource('website','https://example.org/page'),parseSource('video','https://example.org/movie.mp4'),
    {kind:'huya',id:'https://www.huya.com/70123?private=abc'},{kind:'stand',id:'arena'},{kind:'stand',id:'lobby'},
    {kind:'__proto__',id:'70123'},null])assert.equal(pins.toggle(item),undefined);
  assert.equal(saved.length,1);
  pins.toggle({kind:'twitch',id:'UPPER_CASE'});
  assert.equal(saved.at(-1),'[["twitch","upper_case"],["huya","70123"]]');
  assert.equal(stations(()=>saved.at(-1),()=>{}).all().length,2);
  pins.toggle({kind:'huya',id:'70123'});
  assert.equal(saved.at(-1),'[["twitch","upper_case"]]');
});

test('corrupt or disabled storage keeps pins usable for this visit',()=>{
  const fail=()=>{throw Error('unavailable');};
  const memory=stations(fail,fail);
  for(let i=0;i<12;i++)assert.match(memory.toggle({kind:'huya',id:String(i)}),/本次/);
  assert.match(memory.toggle({kind:'huya',id:'77'}),/12/);
  assert.equal(memory.all().length,12);
  memory.toggle({kind:'huya',id:'1'});
  assert.equal(memory.all().length,11);
  assert.equal(stations(()=>'{?}',fail).all().length,0);
  const dirty=[['huya','1'],['huya','1'],['huya','https://www.huya.com/2'],['video','token'],null,{},['cctv','cctv5']];
  assert.deepEqual(stations(()=>JSON.stringify(dirty),fail).all().map(e=>e.id),['1','cctv5']);
});

