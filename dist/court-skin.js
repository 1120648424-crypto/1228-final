import * as T from './vendor/three.js'

// Match kits do not change during a match. Bind their rigid pieces to the
// existing IK pivots once. Printed jerseys stay separate, so their UVs and
// player-specific numbers survive. Each vertex follows exactly one joint.
export function bindMatchKit(model, basketball, transient=false) {
  const rig = model.userData.sportRig
  const pivots = basketball
    ? [rig.trunk, rig.head, ...rig.limbs.flatMap(l => [l.upper,l.lower,l.palm,l.thigh,l.shin,l.shoe])]
    : [rig.torso.parent, rig.torso, rig.torso.children.find(o => o.isGroup && o.position.y > .35),
       ...rig.arms.flatMap(a => [a.shoulder,a.elbow]), ...rig.legs.flatMap(l => [l.hip,l.knee,l.ankle])]
  const joints = new Set(pivots.filter(Boolean))
  const bones = [], source = []
  const positions = [], normals = [], colors = [], triangles = [], jointIds = [], weights = []
  const v = new T.Vector3(), n = new T.Vector3()
  const transform = new T.Matrix4(), normal = new T.Matrix3()
  model.updateWorldMatrix(true, true)
  const inv = model.matrixWorld.clone().invert()
  // The football rig also serves the large face editor. Keep sculpted heads,
  // UVs and coloured surfaces intact, but reduce plain fitted primitives when
  // the match camera sees only a few dozen pixels of each feature.
  const lod = new Map()
  const size = new T.Vector3()
  function matchGeometry(g) {
    if (basketball || g.attributes.color || g.userData.blender) return g
    const p = g.parameters
    if (g.type === 'SphereGeometry' && p.radius===1 && p.widthSegments>12 &&
        p.phiLength===2*Math.PI && p.thetaLength===Math.PI) {
      const d = size.setFromMatrixScale(transform)
      const low = Math.max(d.x,d.y,d.z)<.10
      const key = low ? 9 : 15
      if (!lod.has(key)) lod.set(key,new T.SphereGeometry(1,key,low?6:10))
      return lod.get(key)
    }
    if (g.type === 'LatheGeometry' && p.segments>18) {
      if (!lod.has(g)) lod.set(g,new T.LatheGeometry(p.points,16,p.phiStart,p.phiLength))
      return lod.get(g)
    }
    return g
  }
  function addPart(obj, joint) {
    const m = obj.material
    if (!obj.isMesh || obj.isSkinnedMesh || obj.isInstancedMesh || !m.color ||
        m.map || m.transparent || m.side !== T.FrontSide || m.emissive?.getHex()) return
    transform.multiplyMatrices(inv, obj.matrixWorld)
    const g = matchGeometry(obj.geometry)
    const {position,normal: normalAttr,color} = g.attributes
    if (!position || !normalAttr) return
    const offset = positions.length / 3
    normal.getNormalMatrix(transform)
    for (let i=0; i<position.count; i++) {
      v.fromBufferAttribute(position,i).applyMatrix4(transform)
      n.fromBufferAttribute(normalAttr,i).applyNormalMatrix(normal)
      positions.push(v.x,v.y,v.z)
      normals.push(n.x,n.y,n.z)
      const {r,g,b} = m.color
      if (m.vertexColors && color) colors.push(r*color.getX(i),g*color.getY(i),b*color.getZ(i))
      else colors.push(r,g,b)
      jointIds.push(joint,0,0,0)
      weights.push(1,0,0,0)
    }
    const count = g.index?.count ?? position.count
    const at = i => offset + (g.index ? g.index.getX(i) : i)
    const flip = transform.determinant() < 0
    for (let i=0; i<count; i+=3) {
      triangles.push(at(i),at(i+(flip?2:1)),at(i+(flip?1:2)))
    }
    source.push(obj)
  }
  function collect(obj, joint) {
    if (!obj.visible || joints.has(obj)) return
    addPart(obj,joint)
    for (const child of obj.children) collect(child,joint)
  }
  for (const pivot of joints) {
    const bone = new T.Bone()
    for (const child of pivot.children) collect(child,bones.length)
    bones.push(bone)
    pivot.add(bone)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('skinIndex',new T.Uint8BufferAttribute(jointIds,4))
  geo.setAttribute('skinWeight',new T.Uint8BufferAttribute(weights,4))
  geo.setIndex(triangles)
  const skin = new T.SkinnedMesh(geo, new T.MeshLambertMaterial({vertexColors:true}))
  skin.name = 'match-kit'
  skin.castShadow = true
  // Conservative bound covers the jump, keeper dive and full arm extension.
  skin.boundingSphere = new T.Sphere(new T.Vector3(0,1.35,0),2.4)
  model.add(skin)
  model.updateWorldMatrix(true,true)
  const skeleton = new T.Skeleton(bones)
  skin.bind(skeleton, model.matrixWorld)
  // Mesh data shared with the dressing room is left intact. Removing only
  // this match's render nodes also avoids updating their transforms per frame.
  if (transient) {
    // The fighter can swap outfits and return to the hall with the same rig.
    // Restore exactly the visible nodes that were included in this binding.
    for (const obj of source) obj.visible = false
    let restored=false
    skin.userData.restore = () => {
      if (restored) return
      restored=true
      for (const obj of source) obj.visible=true
      for (const bone of bones) bone.removeFromParent()
      skin.removeFromParent()
      skeleton.dispose()
      geo.dispose()
      skin.material.dispose()
    }
  } else {
    for (const obj of source) obj.removeFromParent()
  }
  return skin
}
