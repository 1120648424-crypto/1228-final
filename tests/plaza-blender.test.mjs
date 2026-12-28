import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.js';
import {geometry} from '../dist/blender-kit.js';
import furniture from '../dist/blender/plaza.mjs';
import sports from '../dist/blender/sports.mjs';
import {interior} from '../dist/plaza-rooms.js';
import {buildOverview,overviewPicker} from '../dist/plaza-overview.js';

// No WebGL context is needed to check the Blender exports or their interaction anchors.
function withCanvas(t){
  const previous=globalThis.document;
  const gradient={addColorStop(){}};
  const ctx=new Proxy({
    createLinearGradient:()=>gradient,
    createRadialGradient:()=>gradient
  },{get:(o,k)=>o[k]??(()=>{})});
  globalThis.document={createElement:()=>({width:1,height:1,getContext:()=>ctx})};
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document;});
}

function validate(geo){
  assert(geo.attributes.position.count>0);
  for(const a of Object.values(geo.attributes)){
    assert(a.array.every(Number.isFinite));
    assert.equal(a.count,geo.attributes.position.count);
  }
  if(geo.index)assert(geo.index.array.every(i=>i<geo.attributes.position.count));
}

test('Plaza Blender assets preserve floor contact and use lighter balls on the map',()=>{
  for(const name of Object.keys(furniture))validate(geometry(furniture,name));
  for(const [small,full] of [['mapBasket','hoopsBall'],['mapSoccer','matchBall']]){
    assert(geometry(furniture,small).index.count<geometry(sports,full).index.count/4);
  }
  const close=(n,target)=>assert(Math.abs(n-target)<.001);
  close(geometry(furniture,'counterStool').boundingBox.max.y,.785);
  close(geometry(furniture,'clubTable').boundingBox.max.y,.5345);
  for(const k of ['clubSofa','simSeat']){
    // Low-poly castors meet the floor within one centimetre of the pivot.
    const floor=geometry(furniture,k).boundingBox.min.y;
    assert(floor>=-.001 && floor<.01,k+' ground clearance');
  }
});

test('Plaza map batches nine signs, all rooms keep their original clickable furniture',t=>{
  withCanvas(t);
  const group=new T.Group();
  const spots=[[-4,-3],[0,-3],[4,-3],[-4,0],[4,0],[-4,3],[0,3],[4,3],[0,0]];
  const {signs}=buildOverview(group,spots,spots.map((_,i)=>String(i)));
  assert.equal(signs.length,9);
  const cam=new T.OrthographicCamera(-6.5,6.5,5.1,-5.1,.1,60);
  cam.position.set(0,16,11);cam.lookAt(0,0,0);cam.updateMatrixWorld();
  const pick=overviewPicker(signs,spots,cam);
  for(const [i,[x,z]] of spots.entries()){
    // Touching the front edge used to open the next row of kiosks.
    for(const point of [signs[i],new T.Vector3(x+1.5,0,z+.96)]){
      const p=point.clone().project(cam);
      assert.equal(pick((1+p.x)/2,(1-p.y)/2),i);
    }
  }
  assert.equal(pick(.35,.5),-1);
  let draws=0;
  group.traverse(o=>{if(o.geometry){validate(o.geometry);draws++;}});
  assert(draws<=8);
  for(let i=0;i<9;i++){
    const space=interior(i,'room '+i);
    assert.equal(space.seats.length,[0,5,0,0,6,0,0,4,0][i]);
    assert.equal(space.displays.length,i===2?4:0);
    assert.equal(space.drinks.length,i===1?5:i===4?2:0);
    assert(space.free(0,2.31));
    for(const place of space.seats){
      assert(!space.free(place.x,place.z));
      assert(space.route({x:0,z:2.31},place.approach));
      assert(space.hits.some(h=>h.type==='sit'&&h.data===place));
    }
    for(const mug of space.drinks){
      assert.equal(mug.place.mug,mug);
      assert(space.hits.some(h=>h.type==='drink'&&h.data===mug));
      mug.fill(0);assert.equal(mug.left,0);mug.fill(3);assert.equal(mug.left,3);
    }
    if([5,6].includes(i))assert.equal(space.hits.filter(h=>h.type==='main').length,2);
    let staticDraws=0;
    space.root.traverse(o=>{if(o.geometry){validate(o.geometry);if(o.parent===space.root)staticDraws++;}});
    assert(staticDraws<=6,'draw count for room '+i);
  }
});
