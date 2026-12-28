// The generated modules are self-contained. Decode once per mesh and share the
// indexed arrays when the same part is used with a different team colour.
import * as T from './vendor/three.js';

const decoded = new WeakMap();
const finish = new T.MeshStandardMaterial({vertexColors:true, roughness:.68, metalness:.045});
finish.name='Grandstand · satin';
function unpack([count,step,slots,data]) {
  const raw=atob(data), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  const stream=new DataView(bytes.buffer);
  const positions=new Float32Array(3*count), normals=new Int8Array(3*count);
  const paints=new Uint8Array(count);
  for(let i=0;i<count;i++){
    for(let d=0;d<3;d++){
      positions[i*3+d]=step*stream.getInt16(i*10+d*2,true);
      normals[i*3+d]=stream.getInt8(i*10+6+d);
    }
    paints[i]=bytes[i*10+9];
  }
  const indices=new Uint16Array((bytes.length-count*10)/2);
  for(let i=0;i<indices.length;i++)indices[i]=stream.getUint16(10*count+2*i,true);
  return {index:new T.BufferAttribute(indices,1),position:new T.BufferAttribute(positions,3),
    normal:new T.BufferAttribute(normals,3,true),paints,slots,variants:new Map()};
}

export function geometry(kit,name,palette={}) {
  const data=kit[name];
  if(!data)throw Error('Unknown Blender asset '+name);
  let pack=decoded.get(data);
  if(!pack){pack=unpack(data);decoded.set(data,pack);}
  const values=pack.slots.map(([key,rgb])=>key?(palette[key]??rgb):rgb);
  const key=values.map(v=>v?.isColor?v.getHexString():v).join(',');
  if(pack.variants.has(key))return pack.variants.get(key);
  const colours=values.map((v,i)=>new T.Color(v).multiplyScalar(pack.slots[i][0].startsWith('glow')?2.65:1));
  const rgb=new Float32Array(pack.paints.length*3);
  for(let i=0;i<pack.paints.length;i++)colours[pack.paints[i]].toArray(rgb,3*i);
  const g=new T.BufferGeometry();
  g.name=name;
  g.setAttribute('position',pack.position);
  g.setAttribute('normal',pack.normal);
  g.setAttribute('color',new T.BufferAttribute(rgb,3));
  g.setIndex(pack.index);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.userData.blender=true;
  pack.variants.set(key,g);
  g.addEventListener('dispose',()=>pack.variants.delete(key));
  return g;
}

export function asset(kit,name,palette={}) {
  const m=new T.Mesh(geometry(kit,name,palette),finish);
  m.name=name;
  return m;
}

export function instances(kit,name,count,palette={}) {
  const m=new T.InstancedMesh(geometry(kit,name,palette),finish,count);
  m.name=name;
  return m;
}

// Used only by fixed light rigs. Expose an immutable per-vertex mask so the
// batched architecture can shade die-cast fittings and their diffusers separately.
export function lampMask(kit,name){
  const source=kit[name];
  if(!decoded.has(source))geometry(kit,name);
  const data=decoded.get(source);
  return data.mask??=data.paints.map(i=>data.slots[i][0].startsWith('glow')?1:0);
}
