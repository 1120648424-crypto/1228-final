// Run the real reel, calendar and library with a manual clock. No network or browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mountReel} from '../dist/reel.js';

class Element extends EventTarget {
  dataset={};style={setProperty(){}};children=[];classList=new Set();fields=new Map();
  setAttribute(){} removeAttribute(){} pause(){} play(){return Promise.resolve();}
  get firstElementChild(){return this.children[0];}
  querySelectorAll(){return [];}
  querySelector(key){
    if(!this.fields.has(key))this.fields.set(key,new Element());
    return this.fields.get(key);
  }
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
  close(){this.open=false;}
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
}

async function lobby(t,kickoff,hold,esports=false){
  const epoch=Date.parse('2026-12-29T04:00Z'),doc=new Element(),el=id=>doc.querySelector(id);
  const screen=el('screen'),video=Object.assign(new Element(),{isConnected:true,readyState:1,currentTime:0});
  screen.append(video);
  const game={id:'nba-1',sport:'basketball',league:'NBA',source:'SportScore',ts:epoch+kickoff,left:'火箭',right:'雷霆'};
  const clip={gameId:game.id,author:'NBA',title:'火箭对雷霆赛前预告',published:epoch-60000,bvid:'BV1ABCDEFGHI',seconds:90};
  if(esports){
    Object.assign(game,{id:'esports-1',sport:'esports',league:'KPL春季赛',source:'腾讯电竞',left:'西安WE',right:'深圳DYG'});
    Object.assign(clip,{gameId:game.id,author:'哔哩哔哩王者荣耀赛事',title:'KPL春季赛预告 WE vs DYG'});
  }
  let now=0,tick,signal,clips=[clip];
  Object.assign(doc,{getElementById:el,createElement:()=>new Element(),documentElement:{dataset:{reelFeed:'on'}}});
  const globals={document:doc,window:new EventTarget(),navigator:{onLine:true},location:{protocol:'http:'},
    localStorage:{getItem(){}},matchMedia:()=>({matches:false}),MutationObserver:class{observe(){}}};
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
  t.mock.method(Date,'now',()=>epoch+now);
  t.mock.method(performance,'now',()=>now);
  t.mock.method(globalThis,'setTimeout',()=>{}); // Trigger refresh explicitly.
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;});
  t.mock.method(globalThis,'clearInterval',()=>{tick=null;});
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url==='./arena-reel')return Response.json({asOf:Date.now(),games:[game],clips,unavailable:[]});
    signal=opts.signal;
    if(hold)await hold;
    return {ok:true,headers:new Headers({'content-type':'text/html'})};
  });
  const reel=mountReel({media:{film:()=>({node:video,source:{lobby:true}})},player:{render(){}},read:(_,fallback)=>fallback});
  reel.start();
  t.after(()=>reel.leave());
  const update=el('reelUpdate').onclick;
  await update();
  el('reelLibrary').open=true;
  el('reelUpcoming').onclick();
  el('reelGames').firstElementChild.onclick();
  await Promise.resolve();
  const [,slate,frame]=screen.children;
  assert.equal(video.dataset.reelPhase,'preview');
  if(!hold)frame.dispatchEvent(new Event('load'));
  return {reel,screen,video,slate,frame,signal,el,at(ms,run=true){now=ms;if(run)tick();},
    refresh(bvid){clips=bvid?[{...clip,bvid}]:[];return update();}};
}

test('a KPL trailer starts on a gaming frame and clears before basketball',async t=>{
  const s=await lobby(t,90000,null,true);
  assert.equal(s.video.currentTime,2.5);
  s.at(5100);assert.ok(s.screen.children.includes(s.slate));
  s.at(5200);assert.ok(s.frame.classList.has('on-air'));
  assert.ok(!s.screen.children.includes(s.slate));
});

test('next between kickoff and the next timer tick cannot reveal an expired official trailer',async t=>{
  const s=await lobby(t,4700);
  s.at(4650);
  assert.equal(s.slate.querySelector('em').textContent,'00:00:01');
  s.at(4740,false);
  s.el('reelNext').onclick();
  assert.ok(!s.screen.children.includes(s.frame)||!s.frame.classList.has('on-air'));
  s.at(4900);
  assert.ok(!s.screen.children.includes(s.frame));
});

test('kickoff removes the playing trailer at zero without a calendar refresh',async t=>{
  const s=await lobby(t,12000);
  s.at(7800);
  assert.ok(s.frame.classList.has('on-air'));
  s.at(12000);
  assert.deepEqual(s.screen.children,[s.video]);
  assert.doesNotMatch(s.el('reelNow').textContent,/官方预告|火箭/);
});

for(const bvid of [null,'BV1KBCDEFGHI']){
  test('a refresh immediately drops the '+(bvid?'replaced':'withdrawn')+' official trailer',async t=>{
    const s=await lobby(t,90000);
    s.at(7800);
    assert.ok(s.frame.classList.has('on-air'));
    s.at(31000);
    await s.refresh(bvid);
    assert.deepEqual(s.screen.children,[s.video]);
  });
}

test('a delayed player response cannot cover the personal stream after leaving the lobby',async t=>{
  const pending=Promise.withResolvers(),s=await lobby(t,90000,pending.promise);
  s.reel.leave();
  assert.ok(s.signal.aborted);
  assert.deepEqual(s.screen.children,[s.video]);
  const stream=new Element();
  s.screen.replaceChildren(stream);
  pending.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(s.screen.children,[stream]);
});
