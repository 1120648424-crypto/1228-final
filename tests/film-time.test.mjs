import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFilmTime,validRate,playbackRate} from '../dist/film-time.mjs';
import {standPosition} from '../dist/venue-room.js';
import {clockText} from '../dist/stand-collection.js';

test('hour-long films, full-width input, seconds and decimal times',()=>{
  for(const [s,t] of [['0',0],['  90  ',90],['00:12.250',12.25],['1:20:30',4830],['80:30',4830],['０１：２０：３０',4830],['168:00:00',604800]])assert.equal(parseFilmTime(s),t);
  assert.equal(clockText(4830.2),'1:20:30');
  assert.equal(clockText(60*60*24+5),'24:00:05');
  assert.equal(clockText(58.91),'00:58');
  assert.equal(clockText(Infinity),'--:--');
});
test('ill-formed timestamps produce no seek',()=>{
  for(const s of ['',' ',null,NaN,'-1','+20','1..1','4:70','3:60:00','3::4','90:060','5.5:43','1:2:3:4','605000','168:00:00.5','9e2','Infinity','12:34suffix','3'.repeat(256)])assert.equal(parseFilmTime(s),null,String(s));
});
test('speed follows the host clock across wraps, pause and film end',()=>{
  const sample={duration:22,time:20,paused:false,receivedAt:400,rate:1.5};
  assert.equal(standPosition(sample,2400),1);
  assert.equal(standPosition({...sample,loop:false},2400),22);
  assert.equal(standPosition({...sample,loop:false,rate:.5},2400),21);
  assert.equal(standPosition({...sample,paused:true},2400),20);
  assert.equal(standPosition({...sample,rate:-1},1400),21);
  assert.equal(standPosition({...sample,rate:undefined},1400),21);
  for(const r of [-1,0,10,.1,'1',null,false,Infinity,NaN]){assert.ok(!validRate(r));assert.equal(playbackRate(r),1);}
  for(const r of [.25,.5,.75,1,1.25,1.5,1.75,2,4])assert.equal(playbackRate(r),r);
});

