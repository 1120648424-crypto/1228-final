import{test}from'node:test';import*as a from'node:assert/strict';import{createCourtView}from'../dist/court-view.js';import{createCourt}from'../dist/court-world.mjs';

class FakeRenderer{
  constructor(){this.shadowMap={};this._n=0;this.sportRig=0;this.totalObjects=0}
  setPixelRatio(){}
  setSize(){}
  render(scene,camera){
    scene.updateMatrixWorld(true);
    this._n=0;this.sportRig=0;this.totalObjects=0;
    scene.traverse(o=>{
      this._n++;this.totalObjects++;
      const e=o.matrixWorld.elements;
      for(let i=0;i<16;i++)if(!Number.isFinite(e[i]))throw new Error('non-finite matrix at obj '+this._n);
      if(o.userData&&o.userData.sportRig)this.sportRig++;
    });
  }
  dispose(){}
}

function setupCanvas(){
  const noop=()=>{};
  const grad={addColorStop:noop};
  const ctx=new Proxy({},{get(_,p){
    if(p==='createLinearGradient'||p==='createRadialGradient')return()=>grad;
    if(p==='measureText')return()=>({width:60});
    return noop;
  }});
  const c=document.createElement('canvas');
  c.getContext=()=>ctx;
  return c;
}

function runSport(sport,expectedRig){
  const ow=globalThis.window,od=globalThis.document,oI=globalThis.Image;
  globalThis.window={devicePixelRatio:1};
  globalThis.Image=class{constructor(){this.onload=null;this.src=''}};
  globalThis.document={createElement(tag){
    if(tag==='canvas')return{width:800,height:600,style:{},getContext:()=>new Proxy({},{get(_,p){
      if(p==='createLinearGradient'||p==='createRadialGradient')return()=>({addColorStop(){}});
      if(p==='measureText')return()=>({width:60});
      return()=>{};
    }})};
    return{style:{},setAttribute(){},appendChild(){}};
  }};
  try{
    const canvas=setupCanvas();
    const R=new FakeRenderer();
    const view=createCourtView(canvas,sport,function(){return R;});
    a.equal(typeof view.render,'function');
    a.equal(typeof view.dispose,'function');

    const g=createCourt(sport);
    g.players[0].id='me';
    const poses=['idle','shot','pass','layup','dunk','block','rebound','kick','dive','cross','steal','dash'];
    for(let i=0;i<poses.length;i++){
      g.time=i*0.5;
      const p=g.players[i%g.players.length];
      p.pose=poses[i];p.until=g.time+0.1;
      view.render(g,'me',0.016);
      a.equal(R.sportRig,expectedRig,`${sport} rig count at pose ${poses[i]}`);
      a.ok(R.totalObjects>0,`${sport} scene has objects`);
    }
    view.dispose();
  }finally{
    globalThis.window=ow;globalThis.document=od;globalThis.Image=oI;
  }
}

test('basketball court view',()=>runSport('basketball',4));
test('football court view',()=>runSport('football',6));
