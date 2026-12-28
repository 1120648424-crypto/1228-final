import assert from 'node:assert/strict';
import test from 'node:test';
import {localFilmId} from '../dist/room-entry.mjs';

// The source POST and room event stream can reach the host in either order.
// Exercise the real localWatch entry point with a screen and an in-memory
// control channel. The server still rejects reports for a finished screening.
test('host readiness follows the active screening',async t=>{
  const nodes=new Map();
  function getElementById(id){
    if(!nodes.has(id))nodes.set(id,Object.assign(new EventTarget(),{
      dataset:{},lastChild:{},close(){}
    }));
    return nodes.get(id);
  }
  const screen=getElementById('screen');
  const globals={
    window:{ARENA_ENTRY:{mode:'host'}},
    document:{getElementById,querySelector:()=>null},
    MutationObserver:class {
      constructor(callback){this.callback=callback;}
      observe(target){target.addEventListener('replace',this.callback);}
    }
  };
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    globalThis[key]=value;
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
  t.mock.method(globalThis,'fetch',()=>assert.fail('unexpected network request'));
  const {localWatch}=await import('../dist/local-watch.js');
  const id=localFilmId(831234,22);
  const room={status:'joined',hostId:'host',selfId:'host',players:[{id:'host'},{id:'guest'}]};
  const reports=[];
  let film;
  const watcher=localWatch({
    controls:{async control(action,data){reports.push({action,...data});return 204;}},
    media:{film:()=>film,copySource(){film=null;}},
    player:{bind(){}},notify(){},modal(){}
  });
  const copy=(round,ready)=>watcher.update({...room,source:{platform:'stand',roomId:id},
    copyStatus:{round,ready}});
  const replayEvent=()=>watcher.update({...room,source:{platform:'stand',roomId:'arena'}});
  function replace(next){
    film=next;
    screen.dispatchEvent(new Event('replace'));
  }
  function decode(){
    replace({source:{kind:'file',localCopy:true,id},node:{readyState:1}});
    film.node.readyState=4;
    screen.dispatchEvent(new Event('loadeddata'));
    screen.dispatchEvent(new Event('canplay'));
  }
  const report=(round,ready)=>({action:'prepared',round,ready});

  await t.test('decode, decoder failure and recovery each report one transition',()=>{
    copy(1,0);
    assert.deepEqual(reports,[]);
    decode();
    copy(1,2);
    assert.deepEqual(reports,[report(1,true)]);
    // A failed local copy returns to the file picker in the same screening.
    replace(null);
    copy(1,1);
    assert.deepEqual(reports,[report(1,true),report(1,false)]);
    decode();
    assert.deepEqual(reports,[report(1,true),report(1,false),report(1,true)]);
  });

  for(const [round,first] of [[2,'player'],[3,'room event']]){
    await t.test('switch to built-in replay with '+first+' first',()=>{
      watcher.reset();
      reports.length=0;
      copy(round,0);
      decode();
      copy(round,2);
      assert.deepEqual(reports,[report(round,true)]);
      if(first==='room event')replayEvent();
      replace({source:{kind:'stand',id:'arena'},node:{readyState:4}});
      screen.dispatchEvent(new Event('loadeddata'));
      if(first==='player')replayEvent();
      screen.dispatchEvent(new Event('canplay'));
      assert.deepEqual(reports,[report(round,true)]);
    });
  }
});
