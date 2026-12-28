import test from 'node:test';
import assert from 'node:assert/strict';
import {spatialVoice} from '../dist/fan-voice.js';

// No device, WebRTC or actual audio context is ever opened by these tests.
function setup(t, {resume, audio}={}) {
  const log={opens:0, closes:0, stops:0, messages:[], notices:[]};
  const track={stop(){++log.stops}};
  const stream={getTracks:()=>[track], getAudioTracks:()=>[track]};
  const mocks={
    document:{addEventListener(){}},
    window:{RTCPeerConnection:class {}},
    navigator:{mediaDevices:{
      getUserMedia(){++log.opens;return audio?audio(stream):stream}
    }},
    AudioContext:class {
      async resume(){await resume}
      async close(){++log.closes}
    },
  };
  for (const [name,value] of Object.entries(mocks)) {
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>{
      if(old)Object.defineProperty(globalThis,name,old);
      else delete globalThis[name];
    });
  }
  const voice=spatialVoice(async msg=>{log.messages.push(msg);return true}, msg=>log.notices.push(msg));
  const self={id:'self'};
  voice.sync({selfId:self.id,players:[self],capacity:6},[self]);
  return {voice,log,track};
}

test('leaving during AudioContext startup never requests microphone permission',async t=>{
  const resume=Promise.withResolvers();
  const {voice,log}=setup(t,{resume:resume.promise});
  const pending=voice.toggle();
  voice.stop();
  resume.resolve();
  await pending;
  assert.equal(log.opens,0);
  assert.equal(log.closes,1);
  assert.deepEqual(log.messages,[]);
});

test('a second tap cancels a pending permission request and releases a late track',async t=>{
  const requested=Promise.withResolvers(),permission=Promise.withResolvers();
  const {voice,log}=setup(t,{audio:async stream=>{
    requested.resolve();
    await permission.promise;
    return stream;
  }});
  const pending=voice.toggle();
  await requested.promise;
  await voice.toggle();
  permission.resolve();
  await pending;
  assert.equal(log.stops,1);
  assert.equal(log.closes,1);
  assert.match(log.notices[0],/取消/);
  assert.deepEqual(log.messages,[]);
});

test('missing microphone releases resources and allows another attempt',async t=>{
  let first=true;
  const {voice,log,track}=setup(t,{audio:stream=>{
    if(first){first=false;throw new DOMException('No input','NotFoundError')}
    return stream;
  }});
  await voice.toggle();
  assert.match(log.notices[0],/未找到/);
  assert.equal(log.closes,1);
  await voice.toggle();
  track.onended();
  assert.equal(log.closes,2);
  assert.equal(log.stops,1);
  assert.deepEqual(log.messages,[{kind:'mic',on:true},{kind:'mic',on:false}]);
});
