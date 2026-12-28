// Blender furniture and simple room structure share fixed vertex-colour batches.
// Moving cups, avatars, sign picking and approach positions stay independent.
import * as T from './vendor/three.js';
import {geometry} from './blender-kit.js';
import furniture from './blender/plaza.mjs';
import sports from './blender/sports.mjs';

const unit=new T.BoxGeometry(),quad=new T.PlaneGeometry(),post=new T.CylinderGeometry(1,1,1,12);
const finishes={
  matte:new T.MeshStandardMaterial({vertexColors:true,roughness:.72,metalness:.038}),
  metal:new T.MeshStandardMaterial({vertexColors:true,roughness:.32,metalness:.24}),
  light:new T.MeshBasicMaterial({vertexColors:true}),
};
const v=new T.Vector3(),normal=new T.Matrix3(),pose=new T.Object3D();
const zero=[0,0,0],one=[1,1,1];
export const sides=[-1,1];
export const htmlColor=c=>'#'+c.toString(16).padStart(6,'0');
export const accents=[0xff884e,0xbb9bff,0x51dfc8,0xfac364,0xff978c,0xff8140,0x7ce0b0,0x679bff,0xffce71];

function surface(canvas){
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return map;
}

// Keep indices from Blender, including its split normals at bevels. A compact
// normal attribute is enough for these display meshes viewed on a small canvas.
function batch(material,records){
  const geometry=new T.BufferGeometry();
  let size=0,tri=0;
  for(const {geo} of records){
    size+=geo.attributes.position.count;
    tri+=geo.index?.count??geo.attributes.position.count;
  }
  const index=size>65535?new Uint32Array(tri):new Uint16Array(tri);
  const xyz=new Float32Array(3*size),norm=material.isMeshStandardMaterial?new Int8Array(3*size):null;
  const rgb=material.vertexColors?new Float32Array(3*size):null,uv=material.map?new Float32Array(2*size):null;
  let j=0,k=0;
  for(const {geo,matrix,tint,rect} of records){
    const a=geo.attributes,count=a.position.count;
    const total=geo.index?.count??count;
    for(let n=0;n<total;n++)index[k++]=j+(geo.index?.getX(n)??n);
    if(norm)normal.getNormalMatrix(matrix);
    for(let n=0;n<count;n++,j++){
      v.fromBufferAttribute(a.position,n).applyMatrix4(matrix).toArray(xyz,j*3);
      if(norm){
        v.fromBufferAttribute(a.normal,n).applyMatrix3(normal).normalize();
        norm[j*3]=Math.round(v.x*127);norm[j*3+1]=Math.round(v.y*127);norm[j*3+2]=Math.round(v.z*127);
      }
      if(rgb){
        if(a.color)v.fromBufferAttribute(a.color,n).toArray(rgb,j*3);
        else tint.toArray(rgb,j*3);
      }
      if(uv){
        uv[2*j]=rect[0]+a.uv.getX(n)*rect[2];
        uv[2*j+1]=rect[1]+a.uv.getY(n)*rect[3];
      }
    }
  }
  geometry.setIndex(new T.BufferAttribute(index,1));
  geometry.setAttribute('position',new T.BufferAttribute(xyz,3));
  if(norm)geometry.setAttribute('normal',new T.BufferAttribute(norm,3,true));
  if(rgb)geometry.setAttribute('color',new T.BufferAttribute(rgb,3));
  if(uv)geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
  geometry.computeBoundingSphere();
  return new T.Mesh(geometry,material);
}

export function setBuilder(root){
  const groups=new Map(),art=[],lines=[],lineRGB=[];
  function emit(geo,c,x,y,z,scale=one,rotation=zero,finish='matte',rect){
    pose.position.set(x,y,z);
    if(typeof scale==='number')pose.scale.setScalar(scale);
    else pose.scale.set(...scale);
    if(typeof rotation==='number')pose.rotation.set(0,rotation,0);
    else pose.rotation.set(...rotation);
    pose.updateMatrix();
    if(!groups.has(finish))groups.set(finish,[]);
    groups.get(finish).push({geo,matrix:pose.matrix.clone(),tint:new T.Color(c),rect});
  }
  function box(c,x,y,z,w,h,d,finish,rotation){
    emit(unit,c,x,y,z,[w,h,d],rotation,finish);
  }
  function cylinder(c,x,y,z,r,h,finish,rotation){
    emit(post,c,x,y,z,[r,h,r],rotation,finish);
  }
  function model(name,x,y,z,scale=1,rotation=0,paint={},finish){
    const kit=Object.hasOwn(furniture,name)?furniture:sports;
    emit(geometry(kit,name,paint),0xffffff,x,y,z,scale,rotation,finish);
  }
  function ring(c,x,y,z,r,width,rotation=[-Math.PI/2,0,0]){
    emit(new T.TorusGeometry(r,width,5,32),c,x,y,z,one,rotation);
  }
  function line(c,p,q){
    lines.push(...p,...q);
    const color=new T.Color(c);
    lineRGB.push(color.r,color.g,color.b,color.r,color.g,color.b);
  }
  function panel(x,y,z,w,h,pixels,draw,rotation=0){
    const px=Math.min(1016,Math.round(pixels)),py=Math.max(12,Math.round(px*h/w));
    art.push({x,y,z,w,h,px,py,draw,rotation});
  }
  function signage(overlay){
    if(!art.length)return;
    // Cards are packed once when a room is first visited. Leave a gutter for mipmaps.
    const width=1024,gutter=4;
    let x=gutter,y=gutter,row=0;
    for(const a of art){
      if(x+a.px+gutter>width){x=gutter;y+=row+gutter*2;row=0;}
      a.left=x;a.top=y;
      x+=a.px+gutter*2;row=Math.max(row,a.py);
    }
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=y+row+gutter;
    const c=canvas.getContext('2d');
    for(const a of art){
      c.save();c.translate(a.left,a.top);
      c.beginPath();c.rect(0,0,a.px,a.py);c.clip();
      a.draw(c,a.px,a.py);c.restore();
      const uv=[a.left/width,1-(a.top+a.py)/canvas.height,a.px/width,a.py/canvas.height];
      emit(quad,0xffffff,a.x,a.y,a.z,[a.w,a.h,1],a.rotation,'art',uv);
    }
    return new T.MeshBasicMaterial({map:surface(canvas),transparent:true,depthWrite:false,depthTest:!overlay});
  }
  // Static display samples use the same mesh as the item in the wardrobe.
  // Keep their original object transforms as independent picking landmarks.
  function sample(group){
    group.updateMatrixWorld(true);
    if(!groups.has('matte'))groups.set('matte',[]);
    group.traverseVisible(o=>{
      if(o.isMesh)groups.get('matte').push({geo:o.geometry,matrix:o.matrixWorld.clone(),tint:o.material.color});
    });
  }
  function finish(overlay=false){
    const signs=signage(overlay);
    for(const [key,records] of groups){
      const mesh=batch(key==='art'?signs:finishes[key],records);
      if(key==='art'&&overlay)mesh.renderOrder=20;
      mesh.name='Plaza · '+key;
      root.add(mesh);
    }
    if(lines.length){
      const geo=new T.BufferGeometry();
      geo.setAttribute('position',new T.Float32BufferAttribute(lines,3));
      geo.setAttribute('color',new T.Float32BufferAttribute(lineRGB,3));
      root.add(new T.LineSegments(geo,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.82,depthWrite:false})));
    }
    groups.clear();art.length=0;lines.length=lineRGB.length=0;
  }
  return {box,cylinder,model,ring,line,panel,sample,finish};
}

export function floorSurface(root,w,d,resolution,paint,y=0){
  const canvas=document.createElement('canvas');
  canvas.width=resolution;canvas.height=Math.round(resolution*d/w);
  const ctx=canvas.getContext('2d');
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.scale(canvas.width/w,canvas.height/d);
  paint(ctx);
  const ground=new T.Mesh(new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map:surface(canvas)}));
  ground.name='Plaza · floor';
  ground.rotation.x=-Math.PI/2;ground.position.y=y;root.add(ground);
}
