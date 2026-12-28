import * as T from './vendor/three.js';
import kit from './blender/hall.mjs';
import stand from './blender/stand-interior.mjs';
import {geometry,lampMask} from './blender-kit.js';

// All solid fixtures share a single immutable, indexed mesh per room size.
// Theme switches rewrite its colours only. Static lights have a separate
// emissive flag so a lamp still looks lit from the underside of a truss.
export function fixtures(group,sets,paint) {
  const box=new T.BoxGeometry(),positions=[],normals=[],emit=[],indices=[],ranges=[];
  const pos=new T.Vector3(),n=new T.Vector3(),normalMatrix=new T.Matrix3();
  for(const {key,side,parts} of sets.values()){
    if(key==='wash'||key==='shadow')continue;
    const fixed=key==='solid'||key==='lit';
    const source=Object.hasOwn(stand,key)?stand:kit;
    const base=fixed?box:geometry(source,key);
    const mask=fixed?null:lampMask(source,key);
    const {position,normal}=base.attributes;
    for(const {o,color} of parts){
      o.updateMatrix();normalMatrix.getNormalMatrix(o.matrix);
      const start=positions.length/3;
      for(let i=0;i<position.count;i++){
        pos.fromBufferAttribute(position,i).applyMatrix4(o.matrix);
        n.fromBufferAttribute(normal,i).applyMatrix3(normalMatrix).normalize();
        positions.push(pos.x,pos.y,pos.z);normals.push(n.x,n.y,n.z);
        emit.push(fixed?(key==='lit'?1:0):mask[i]);
      }
      for(const id of base.index.array)indices.push(start+id);
      ranges.push({key,color,side,start,count:position.count,mask,source});
    }
  }
  const attr=new T.BufferAttribute(new Float32Array(positions.length),3);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geo.setAttribute('diffuser',new T.Uint8BufferAttribute(emit,1));
  geo.setAttribute('color',attr);geo.setIndex(indices);geo.computeBoundingSphere();
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.70,metalness:.085});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute float diffuser; varying float selfLit;\n'+shader.vertexShader
      .replace('#include <color_vertex>','#include <color_vertex>\n selfLit = diffuser;');
    shader.fragmentShader='varying float selfLit;\n'+shader.fragmentShader
      .replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += selfLit * diffuseColor.rgb; diffuseColor.rgb *= (1.0-selfLit);');
  };
  const mesh=new T.Mesh(geo,mat);mesh.name='Hall shell, rigs and aisle lighting';group.add(mesh);
  const col=new T.Color();
  return f=>{
    const colours=new Map();
    for(const {key,color,side,start,count,mask,source:library} of ranges){
      if(mask){
        const id=key+':'+side;
        if(!colours.has(id))colours.set(id,geometry(library,key,paint(f,side)).attributes.color);
        const source=colours.get(id);
        for(let i=0;i<count;i++){
          col.fromBufferAttribute(source,i);
          if(mask[i])col.multiplyScalar(1/2.65);
          col.toArray(attr.array,(start+i)*3);
        }
      }else{
        col.set(f[color]??color);
        for(let i=start;i<start+count;i++)col.toArray(attr.array,i*3);
      }
    }
    attr.needsUpdate=true;
  };
}
