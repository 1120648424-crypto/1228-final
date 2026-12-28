import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../dist/vendor/three.js';
import hall from '../dist/blender/hall.mjs';
import sports from '../dist/blender/sports.mjs';
import characters from '../dist/blender/characters.mjs';
import plaza from '../dist/blender/plaza.mjs';
import {geometry,lampMask} from '../dist/blender-kit.js';
import {chair,roomForCapacity,ROOM_CAPACITIES} from '../dist/venue-layout.mjs';

test('all 47 compact Blender meshes have valid indices, finite unit normals and paint data',()=>{
  const names=new Set(),normal=new T.Vector3();
  for(const kit of [hall,sports,characters,plaza]){
    for(const [key,[count,step,slots,data]] of Object.entries(kit)){
      assert(!names.has(key),key);names.add(key);
      assert(step>0&&Number.isFinite(step),key);
      const binary=Buffer.from(data,'base64');
      assert.equal((binary.length-count*10)%6,0,key);
      const g=geometry(kit,key);
      assert(g.index.array.every(i=>i<count),key);
      assert(g.attributes.position.array.every(Number.isFinite));
      assert.equal(lampMask(kit,key).length,count);
      for(let i=0;i<count;i++){
        assert(binary[10*i+9]<slots.length,'paint range '+key);
        normal.fromBufferAttribute(g.attributes.normal,i);
        assert(Math.abs(normal.length()-1)<.012,'normal length '+key);
      }
    }
  }
  assert.equal(names.size,47);
});

test('seat detail levels fit the aisle collider and preserve the cushion height',()=>{
  const detailed=geometry(hall,'clubSeat'),far=geometry(hall,'clubSeatLOD');
  assert(far.index.count<detailed.index.count*.32);
  for(const g of [detailed,far]){
    const {max,min}=g.boundingBox;
    assert(min.x>=-chair.halfWidth&&max.x<=chair.halfWidth);
    assert(min.z>=-chair.front&&max.z<=chair.back);
    assert.equal(min.y,0);
    const p=g.attributes.position;
    assert(Array.from({length:p.count},(_,i)=>p.getY(i)).some(y=>Math.abs(y-chair.top)<.0001));
  }
  assert(far.boundingBox.equals(detailed.boundingBox));
  const away=geometry(hall,'clubSeat',{glowRail:0xff2200});
  assert.equal(detailed.attributes.position,away.attributes.position);
  assert.equal(detailed.index,away.index);
  assert.notEqual(detailed.attributes.color,away.attributes.color);
});

test('camera culling, near seats, labels and both team finishes survive repeated theme switches',async t=>{
  const old=globalThis.document;
  const gradient={addColorStop(){}};
  const ctx=new Proxy({createRadialGradient:()=>gradient,createLinearGradient:()=>gradient},
    {get:(o,k)=>o[k]??(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document;});
  const {buildInterior}=await import('../dist/venue-interior.js');
  const {VENUE_FINISHES}=await import('../dist/venue-theme-decor.js');
  for(const cap of ROOM_CAPACITIES){
    const group=new T.Group(),room=roomForCapacity(cap),seats=room.seats;
    const paint=buildInterior(group,room),cam=new T.PerspectiveCamera(53,16/9,.1,100);
    const sets=group.children.filter(m=>m.name.startsWith('clubSeat'));
    assert.equal(sets.length,4);
    assert.equal(group.getObjectByName('Seat IDs').geometry.index.count,cap*6);
    const shell=group.getObjectByName('Hall shell, rigs and aisle lighting');
    const shade=shell.geometry.attributes.color;
    assert(shell.geometry.attributes.diffuser.array.includes(1));
    const start=group.children.length,matrix=new T.Matrix4(),point=new T.Vector3();
    for(const theme of ['esports','basketball','football','esports']){
      paint(VENUE_FINISHES[theme]);
      assert.equal(group.children.length,start);
      assert.equal(shell.geometry.attributes.color,shade);
      assert(shade.array.every(Number.isFinite));
      cam.position.set(0,seats.at(-1).height+1.8,room.entrance.z);
      cam.lookAt(0,room.screenHeight/2+1,room.screenZ);
      paint.update(cam);
      const ids=new Set();
      for(const batch of sets){
        for(let j=0;j<batch.count;j++){
          batch.getMatrixAt(j,matrix);point.setFromMatrixPosition(matrix);
          const s=seats.find(v=>Math.hypot(point.x-v.x,point.y-v.height,point.z-v.z)<.0001);
          assert(s);assert(!ids.has(s.label));ids.add(s.label);
        }
      }
      assert.equal(ids.size,cap);
      assert(sets.filter(m=>m.visible).every(m=>m.name==='clubSeatLOD'));
      const versions=sets.map(o=>o.instanceMatrix.version);paint.update(cam);
      assert.deepEqual(sets.map(o=>o.instanceMatrix.version),versions);
      cam.position.z=seats.at(-1).z+2.35;paint.update(cam);
      assert(sets.some(m=>m.name==='clubSeat'&&m.visible));
      cam.position.z=room.entrance.z;cam.lookAt(0,cam.position.y,room.entrance.z+3);paint.update(cam);
      assert(sets.every(m=>!m.visible&&!m.count));
    }
  }
});
