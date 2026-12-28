import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createVenueRoomHandler} from '../venue-rooms.mjs';
import {monitorCapture,startReadyVideo} from '../dist/stream-state.mjs';
import {motionInterval,centerAngles,angleBetween} from '../dist/view-motion.mjs';

test('shared media starts on host and attaches synchronization to both peers',()=>{
  for(const [role,duration,plays] of [['host',10,1],['guest',10,0],['guest',Infinity,1],['local',42,1]]){
    const video={duration};
    const signal=new AbortController().signal;
    let count=0, attached=0;
    startReadyVideo(role,{shareKey:'movie'},video,signal,()=>count++,(key,v,s)=>{
      assert.equal(key,'movie');assert.equal(video,v);assert.equal(signal,s);attached++;
    });
    assert.equal(count,plays);assert.equal(attached,1);
  }
});

test('a stream grant does not mean first frame, and a cancelled capture cannot overwrite a new one',async()=>{
  const video=new EventTarget(), phases=[];
  let frame, cancelled=0;
  video.requestVideoFrameCallback=f=>{frame=f;return 3};
  video.cancelVideoFrameCallback=id=>{assert.equal(id,3);cancelled++};
  const session=new AbortController();
  monitorCapture(video,session.signal,p=>phases.push(p),10);
  video.dispatchEvent(new Event('playing'));
  assert.ok(!phases.includes('live'));
  await delay(30);
  assert.equal(phases.at(-1),'stalled');
  frame();
  assert.equal(phases.at(-1),'live');
  const switched=new AbortController();
  monitorCapture(video,switched.signal,p=>phases.push(p),10);
  switched.abort();
  frame();
  await delay(20);
  assert.equal(phases.at(-1),'waiting');
  assert.equal(cancelled,2);
  session.abort();
});

test('video fallback requires nonzero dimensions and playback progress',()=>{
  const video=new EventTarget(),phases=[],session=new AbortController();
  monitorCapture(video,session.signal,p=>phases.push(p));
  video.readyState=3;video.videoWidth=1280;video.currentTime=0;
  video.dispatchEvent(new Event('timeupdate'));assert.equal(phases.at(-1),'waiting');
  video.currentTime=.1;
  video.dispatchEvent(new Event('timeupdate'));assert.equal(phases.at(-1),'live');
  session.abort();
});

test('screen recenter and jitter buffer remain bounded',()=>{
  assert.deepEqual(centerAngles(0,2,10,-10,2),{yaw:0,pitch:0});
  assert.ok(centerAngles(3,1,10,-10,4).yaw>0);
  assert.ok(centerAngles(-3,1,10,-10,4).yaw<0);
  assert.ok(Math.abs(angleBetween(Math.PI-.01,-Math.PI+.01)-.02)<1e-8);
  assert.equal(motionInterval(100,1),100);
  assert.equal(motionInterval(110,800),100);
  let mean=100;
  for(const gap of [135,57,119,66,103,130,3,110]){
    mean=motionInterval(mean,gap);
    assert.ok(mean>=90&&mean<=115);
  }
});

test('backpressure coalesces motion per viewer but preserves chat and clean disconnect',()=>{
  const handle=createVenueRoomHandler(),address='http://localhost/arena-room/';
  const join=i=>{
    const session=String(i).padStart(32,'0');
    const q='?capacity=6&session='+session;
    const packets=[];
    const res=Object.assign(new EventEmitter(),{
      writeHead(){return this}, write(p){packets.push(p);return !this.writableNeedDrain},end(){}
    });
    handle({method:'GET',headers:{}},res,new URL(address+'events'+q));
    return {res,packets,post(fields){
      const result={writeHead(status){assert.equal(status,204);return this},end(){}};
      handle({method:'POST',headers:{}},result,new URL(address+'action'+q+'&'+new URLSearchParams(fields)));
    }};
  };
  const a=join(1), b=join(2), c=join(3);
  try{
    c.res.writableNeedDrain=true;
    for(let i=1;i<=20;i++)a.post({action:'move',seq:i,x:0,z:8+i/10,yaw:0});
    b.post({action:'move',seq:1,x:0,z:5,yaw:0});
    b.post({action:'chat',message:'ok'});
    assert.match(c.packets.at(-1),/event: chat/);
    assert.equal(c.res.listenerCount('drain'),1);
    c.res.writableNeedDrain=false;c.res.emit('drain');
    const last=c.packets.at(-1);
    assert.equal(last.split('event: move').length-1,2);
    assert.match(last,/"z":10/);assert.match(last,/"z":5/);
    assert.equal(a.packets.filter(s=>s.startsWith('event: move')).length,21);
  }finally{for(const {res} of [a,b,c])res.emit('close')}
});
