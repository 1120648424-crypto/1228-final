import * as T from './vendor/three.js';

// Static meshes with shared geometry/material can be submitted in one draw call.
export function batchStaticMeshes(root, include = () => true) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const groups = new Map();
  root.traverse(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.visible ||
        Array.isArray(mesh.material) || mesh.material.transparent || !include(mesh)) return;
    const key = mesh.geometry.uuid + ':' + mesh.material.uuid;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  });
  const batches = [];
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const first = meshes[0];
    const batch = new T.InstancedMesh(first.geometry, first.material, meshes.length);
    const matrix = new T.Matrix4();
    meshes.forEach((mesh, index) => {
      batch.setMatrixAt(index, matrix.multiplyMatrices(inverse, mesh.matrixWorld));
      mesh.removeFromParent();
    });
    batch.computeBoundingSphere();
    root.add(batch);
    batches.push(batch);
  }
  return batches;
}

// Keep the animated skeletons for gestures, ray picking and attachments.
// Batch only plain, opaque, shared body parts after world matrices are current.
export function batchSpectators(world,players){
  const pools=new Map(), hidden=[];
  // Only opaque body parts are simplified. Faces, prints, gestures and the
  // local player keep their original geometry and picking anchors.
  const lowSphere=new T.SphereGeometry(1,8,6);
  const simplified=new Map();
  function distantGeometry(geo){
    if(simplified.has(geo))return simplified.get(geo);
    const p=geo.parameters;
    let low=geo;
    // Body profiles start behind the wearer; keep sculpted hair and accessories intact.
    if(geo.type==='LatheGeometry'&&(p.segments===32||p.segments===16&&p.phiStart===-Math.PI))
      low=new T.LatheGeometry(p.points,12,p.phiStart,p.phiLength);
    if(geo.type==='CylinderGeometry'&&p.radialSegments===20&&p.heightSegments===1)
      low=new T.CylinderGeometry(p.radiusTop,p.radiusBottom,p.height,12,1,p.openEnded,p.thetaStart,p.thetaLength);
    if(low!==geo)simplified.set(geo,low);
    return low;
  }
  const sphere=new T.Sphere(),frustum=new T.Frustum(),projection=new T.Matrix4();
  let distant=false;
  function collect(mesh){
    const mat=mesh.material,geo=mesh.geometry;
    if(!mesh.isMesh||mesh.isInstancedMesh||mesh.layers.mask!==1)return;
    if(mesh.name==='contact-shadow'){
      if(!pools.has('shadow'))pools.set('shadow',{geometry:geo,parts:[],batch:null});
      pools.get('shadow').parts.push(mesh);
      return;
    }
    // Only the two shared Blender details have stable, palette-specific vertex colours.
    // Each palette has its own geometry id. Keep custom skin gradients and prints separate.
    const painted=mat.vertexColors&&geo.userData.blender&&
      (geo.name==='supporterEye'||geo.name==='trainerTrim');
    if(!mat.isMeshStandardMaterial||
      mat.map||mat.transparent||(mat.vertexColors&&!painted)||mat.emissive.getHex()||mat.side!==T.FrontSide||
      mat.metalness||mesh.renderOrder||mesh.scale.x*mesh.scale.y*mesh.scale.z<=0)return;
    // A face close-up should not submit the shoes, and vice versa.
    if(painted&&mesh.frustumCulled&&!frustum.intersectsObject(mesh))return;
    const p=geo.parameters;
    const round=geo.type==='SphereGeometry'&&p.radius===1&&(
      p.widthSegments===20&&p.heightSegments===14||
      geo.userData.avatarPart&&p.widthSegments===12&&p.heightSegments===8);
    if(!round&&!painted&&!geo.userData.avatarPart&&geo.type!=='LatheGeometry'&&geo.type!=='CylinderGeometry')return;
    const geometry=!distant?geo:round?lowSphere:distantGeometry(geo);
    const key=geometry.id+':'+mat.roughness+(painted?':painted':'');
    let pool=pools.get(key);
    if(!pool){
      pool={geometry,parts:[],batch:null};
      pools.set(key,pool);
    }
    pool.parts.push(mesh);
  }
  function dispose(pool){
    if(!pool.batch)return;
    pool.batch.removeFromParent();
    pool.batch.dispose();
    pool.batch.material.dispose();
  }
  world.onBeforeRender=(_renderer,_scene,camera)=>{
    if(players.size<3)return;
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    for(const player of players.values()){
      const {model}=player;
      if(!model.visible)continue;
      sphere.center.copy(model.position);sphere.center.y+=1;sphere.radius=1.8;
      if(!frustum.intersectsSphere(sphere))continue;
      // Hysteresis avoids toggling detail when a moving avatar is on the boundary.
      distant=player.lowDetail=camera.position.distanceToSquared(sphere.center)>(player.lowDetail?10:14);
      model.traverseVisible(collect);
    }
    for(const pool of pools.values()){
      const parts=pool.parts;
      if(parts.length<2)continue;
      if(!pool.batch||pool.batch.instanceMatrix.count<parts.length){
        dispose(pool);
        const first=parts[0];
        const mat=first.material.clone();
        mat.color?.set(0xffffff);
        const capacity=Math.max(8,2**Math.ceil(Math.log2(parts.length)));
        pool.batch=new T.InstancedMesh(pool.geometry,mat,capacity);
        pool.batch.renderOrder=first.renderOrder;
        pool.batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
        pool.batch.frustumCulled=false;
        world.add(pool.batch);
      }
      const batch=pool.batch;
      batch.visible=true;batch.count=parts.length;
      let matrices=false,colors=false;
      for(let i=0;i<parts.length;i++){
        const part=parts[i],e=part.matrixWorld.elements;
        const values=batch.instanceMatrix.array;
        for(let j=0;j<16;j++){
          if(values[i*16+j]!==Math.fround(e[j])){
            batch.setMatrixAt(i,part.matrixWorld);
            matrices=true;break;
          }
        }
        const c=part.material.color,old=batch.instanceColor?.array;
        if(c&&(!old||old[3*i]!==Math.fround(c.r)||old[3*i+1]!==Math.fround(c.g)||old[3*i+2]!==Math.fround(c.b))){
          batch.setColorAt(i,c);
          colors=true;
        }
        part.layers.mask=0;
        hidden.push(part);
      }
      if(matrices)batch.instanceMatrix.needsUpdate=true;
      if(colors)batch.instanceColor.needsUpdate=true;
    }
  };
  world.onAfterRender=()=>{
    for(const mesh of hidden)mesh.layers.mask=1;
    hidden.length=0;
    for(const pool of pools.values()){
      pool.parts.length=0;
      if(pool.batch)pool.batch.visible=false;
    }
  };
  return ()=>{
    for(const pool of pools.values())dispose(pool);
    pools.clear();
    for(const geometry of simplified.values())geometry.dispose();
    simplified.clear();
    lowSphere.dispose();
  };
}
