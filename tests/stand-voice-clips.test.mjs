import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import test from 'node:test';
import {voiceNotes} from '../dist/voice-notes.js';
import {createVenueRoomHandler} from '../venue-rooms.mjs';

const names=['我 Chovy','Niceee！','我的欢呼','我的加油声'];
const key=name=>'arena.clip.'+name;
const mp3='./assets/voices/kskbl.mp3';
const embedded='data:audio/mpeg;base64,SUQz';

// Exercise the actual picker and playback queue with in-memory test data.
// No user storage, audio device, microphone, filesystem audio or network.
function client(t,store=new Map()){
  const nodes=new Map(),sent=[],played=[];
  const el=id=>{
    if(!nodes.has(id))nodes.set(id,{
      pause(){},load(){},removeAttribute(){},hidePopover(){},
      showModal(){this.open=true},close(){this.open=false}
    });
    return nodes.get(id);
  };
  const mocks={
    window:{addEventListener(){}},
    document:{getElementById:el,addEventListener(){},createElement:()=>({setAttribute(k,v){this[k]=v}})},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    FileReader:class{
      async readAsDataURL(blob){
        this.result='data:'+blob.type+';base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');
        this.onload();
      }
    },
    OfflineAudioContext:class{
      async decodeAudioData(){
        const data=new Float32Array(10*24000);
        data.fill(.25,0,7*24000);
        data.fill(-.25,7*24000);
        return {numberOfChannels:1,duration:10,getChannelData:()=>data};
      }
    }
  };
  for(const [name,value] of Object.entries(mocks)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>previous?Object.defineProperty(globalThis,name,previous):delete globalThis[name]);
  }
  const player=Object.assign(new EventEmitter(),{
    addEventListener:EventEmitter.prototype.on,volume:.6,paused:true,
    async play(){this.paused=false;played.push(this.src)},pause(){this.paused=true}
  });
  const refresh=t.mock.fn();
  const notes=voiceNotes(async(blob,name)=>{sent.push([name,blob]);return 204},player,refresh);
  function append(audio,path,self=true,message='kskbl'){
    let button;
    notes.append({append:b=>button=b},{audio,message},self,true,path);
    return button;
  }
  return {notes,el,played,player,append,sent,refresh,store};
}

test('the four saved voice slots keep their old keys, trim windows and named sends',async t=>{
  const {notes,el,store,sent,refresh}=client(t);
  for(const [i,name] of names.entries()){
    el('clipSlot').value=name;
    el('customClips').onclick();
    assert.equal(el('removeClip').hidden,true);
    el('clipFile').files=[new Blob(['test'])];
    await el('clipFile').onchange();
    assert.equal(el('submitNote').hidden,false);
    await el('submitNote').onclick();
    const wav=Buffer.from(store.get(key(name)).split(',')[1],'base64');
    assert.equal(wav.length,44+24000*2*(i%2?3:2));
    assert.equal(Math.sign(wav.readInt16LE(444)),i===0?-1:1);
    await notes.sendClip(name);
    assert.equal(sent[i][0],name);
    assert.deepEqual(Buffer.from(await sent[i][1].arrayBuffer()),wav);
  }
  assert.equal(refresh.mock.callCount(),4);
  const reloaded=client(t,store);
  assert.deepEqual([...reloaded.notes.clips.keys()],names);
  for(const name of names){
    reloaded.el('clipSlot').value=name;
    reloaded.el('customClips').onclick();
    assert.equal(reloaded.el('removeClip').hidden,false);
    reloaded.el('removeClip').onclick();
    assert.equal(reloaded.el('removeClip').hidden,true);
    assert.equal(store.has(key(name)),false);
    assert.equal(reloaded.notes.clips.has(name),false);
    await reloaded.notes.sendClip(name);
  }
  assert.equal(reloaded.refresh.mock.callCount(),4);
  assert.equal(reloaded.sent.length,0);
});

test('only a local pack path or its exact embedded copy can play the MP3',async t=>{
  const {append,played,player}=client(t);
  for(const bad of ['https://other.invalid/audio.mp3','./assets/voices/../x.mp3',
      './assets/voices/a.mp3?token=1','./assets/voices/%2ex.mp3','./assets/voices/x.wav']){
    assert.equal(append(bad,bad),undefined);
  }
  assert.equal(append(mp3),undefined);
  assert.equal(append(embedded),undefined);
  assert.equal(append(embedded,mp3),undefined);
  assert.equal(append(mp3,'./assets/voices/zdjd.mp3'),undefined);
  const first=append(mp3,mp3);
  await Promise.resolve();
  assert.equal(first['aria-pressed'],'true');
  window.arenaFiles=Object.freeze({[mp3]:embedded});
  assert.equal(append(embedded+'AA',mp3),undefined);
  assert.equal(append(mp3,mp3),undefined);
  assert.equal(append(embedded,'./assets/voices/zdjd.mp3'),undefined);
  const second=append(embedded,mp3,false);
  assert.deepEqual(played,[mp3]);
  player.emit('ended');
  assert.deepEqual(played,[mp3,embedded]);
  player.emit('ended');
  second.onclick();
  assert.deepEqual(played,[mp3,embedded,embedded]);
  player.emit('ended');
  player.muted=true;
  append(embedded,mp3);
  assert.equal(played.length,3);
});

test('ordinary recordings suppress self-autoplay, named clips play on both ends',t=>{
  const {append,played,player}=client(t);
  const wav='data:audio/wav;base64,UklGRg==';
  assert.ok(append(wav,undefined,true,'语音消息'));
  assert.deepEqual(played,[]);
  for(const name of names)for(const self of [true,false]){
    assert.ok(append(wav,undefined,self,name));
    player.emit('ended');
  }
  assert.deepEqual(played,Array(8).fill(wav));
});

test('room streams relay both generations of slot names and reject uploaded MP3s',async t=>{
  t.mock.timers.enable({apis:['Date'],now:100000});
  const handler=createVenueRoomHandler();
  let next=0;
  function join(scope='private:CLIPS1'){
    const args={scope,session:String(++next).padStart(32,'0'),capacity:6};
    const events=[];
    const stream=Object.assign(new EventEmitter(),{
      writeHead(){return this},
      write(packet){
        const [event,data]=packet.split('\n');
        if(event.startsWith('event: '))events.push([event.slice(7),JSON.parse(data.slice(6))]);
      },
      end(){this.writableEnded=true;this.emit('close')}
    });
    const url=(path,fields)=>new URL('http://localhost/arena-room/'+path+'?'+new URLSearchParams({...args,...fields}));
    handler({method:'GET',headers:{}},stream,url('events'));
    t.after(()=>stream.end());
    args.selfId=events[0][1].selfId;
    const upload=(label,mime='audio/wav')=>new Promise(resolve=>{
      const body=Buffer.alloc(64);
      body.write('RIFF');body.write('WAVE',8);
      const request=Object.assign(Readable.from([body]),{method:'POST',headers:{'content-type':mime}});
      const response={writeHead(status){this.status=status;return this},end(){resolve(this.status)}};
      handler(request,response,url('action',{action:'voiceNote',label}));
    });
    return {upload,events};
  }
  const owner=join(),guest=join(),separate=join('private:CLIPS2');
  assert.equal(await owner.upload('我 Chovy','audio/mpeg'),415);
  for(const name of [...names,'未知片段','']){
    assert.equal(await owner.upload(name),204);
    const [kind,event]=owner.events.at(-1);
    assert.equal(kind,'voiceNote');
    assert.equal(event.message,names.includes(name)?name:'语音消息');
    assert.match(event.audio,/^data:audio\/wav;base64,/);
    assert.deepEqual(guest.events.at(-1),owner.events.at(-1));
    assert.equal(await owner.upload(name),429);
    t.mock.timers.tick(1201);
  }
  assert.ok(separate.events.every(([type])=>type!=='voiceNote'));
});
