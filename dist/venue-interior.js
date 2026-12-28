import * as T from './vendor/three.js';
import {rowFloorStart} from './venue-layout.mjs';
import {geometry,instances} from './blender-kit.js';
import kit from './blender/stand-interior.mjs';
import {lettering,upholstery} from './stand-decor.js';
import {surfaces} from './venue-art.js';

import {fixtures} from './hall-fixtures.js';
const plane=new T.PlaneGeometry();

// Per-seat distance and frustum tests avoid submitting hidden rows. A small
// hysteresis keeps the detailed front cushion from toggling at the cutoff.
function clubSeats(group,seats){
  const frustum=new T.Frustum(),clip=new T.Matrix4(),sphere=new T.Sphere(new T.Vector3(),1.03);
  const positions=seats.map(s=>new T.Matrix4().makeTranslation(s.x,s.height,s.z));
  const batches=[];
  for(const side of [-1,1])for(const detail of [false,true]){
    const id=detail?'standSeat':'standSeatLOD',mesh=instances(kit,id,seats.length/2);
    mesh.material=upholstery;
    mesh.name=detail?'clubSeat':'clubSeatLOD';
    mesh.frustumCulled=false;mesh.count=0;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    group.add(mesh);
    batches.push({mesh,id,side,mask:-1});
  }
  let close=0;
  const masks=[0,0,0,0];
  function update(camera){
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    masks.fill(0);
    for(const [i,s] of seats.entries()){
      sphere.center.set(s.x,s.height+.68,s.z);
      if(!frustum.intersectsSphere(sphere))continue;
      const flag=1<<i;
      const near=sphere.center.distanceToSquared(camera.position)<((close&flag)?23:17);
      if(near)close|=flag;else close&=~flag;
      masks[(s.x<0?0:2)+Number(near)]|=flag;
    }
    for(let k=0;k<4;k++){
      const batch=batches[k],mask=masks[k];
      if(batch.mask===mask)continue;
      const mesh=batch.mesh;
      mesh.count=0;mesh.visible=!!mask;
      if(mask){
        for(let i=0;i<seats.length;i++)if(mask&(1<<i))mesh.setMatrixAt(mesh.count++,positions[i]);
        mesh.instanceMatrix.needsUpdate=true;
      }
      batch.mask=mask;
    }
  }
  function apply(f){
    for(const {mesh,id,side} of batches)mesh.geometry=geometry(kit,id,paint(f,side));
  }
  return {apply,update};
}

function paint(f,side){
  const accent=!side?f.cove:side<0?f.leftAisle:f.rightAisle;
  return {glowRail:accent,accent:new T.Color(accent).multiplyScalar(.55),
    shell:f.shell,cloth:f.cloth,metal:f.metal,glowDiffuser:f.rowMarker};
}

function softPlane(additive){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d'),gradient=ctx.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,'#ffffff');gradient.addColorStop(.42,additive?'#ffffff68':'#ffffffd0');
  gradient.addColorStop(1,'#ffffff00');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  return new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false,
    blending:additive?T.AdditiveBlending:T.NormalBlending,opacity:additive?.245:.79});
}
const shade=softPlane(false),spill=softPlane(true);

export function buildInterior(group,room){
  const sets=new Map(),art=surfaces(group),signs=lettering(group,room);
  const {screenZ:front,screenWidth:sw,screenHeight:sh,maxZ:back,width,seats}=room;
  const half=width/2,mid=(front+back)/2,length=back-front,roof=sh+2.85;
  const graphite=0x171f2d,steel=0x556174,dark=0x090d15;
  const rows=seats.filter((s,i)=>i===0||seats[i-1].row!==s.row);
  const last=rows.at(-1),floor=last.height,begin=rowFloorStart(rows[0].row,seats);
  const seating=clubSeats(group,seats);
  const marker='rowMarker';
  function part(key,color,x,y,z,w,h,d,side=0){
    const id=key+':'+side;
    if(!sets.has(id))sets.set(id,{key,side,parts:[]});
    const o=new T.Object3D();o.position.set(x,y,z);o.scale.set(w,h,d);
    sets.get(id).parts.push({o,color});return o.rotation;
  }
  const box=(c,x,y,z,w,h,d,lit=false)=>part(lit?'lit':'solid',c,x,y,z,w,h,d);
  const prop=(key,side,x,y,z,w=1,h=1,d=1)=>part(key,null,x,y,z,w,h,d,side);
  const wash=(c,x,y,z,w,h)=>part('wash',c,x,y,z,w,h,1);
  const shadow=(x,y,z,w,h)=>{part('shadow',0x01040b,x,y,z,w,h,1).x=-Math.PI/2;};
  const bayCount=room.capacity===6?5:6,bayDepth=length/bayCount;
  const wallX=half-.52,ledge=2.01,top=roof-.43;
  // Inner shell. The front screen is a real, unobstructed CSS3D video aperture.
  box('floor',0,-.16,(front+begin)/2,width,.32,begin-front);
  box('wall',0,roof/2,front-.42,width,roof,.4);
  box(graphite,0,roof/2,back+.15,width,roof,.3);
  box(dark,0,roof+.15,mid,width,.30,length+.5);
  const center=sh/2+1,aperture=sw*9/16,above=center+aperture/2;
  box(dark,0,center,front-.108,sw+.62,aperture+.59,.215);
  box(steel,0,center,front+.007,sw+.18,aperture+.18,.027);
  box(dark,0,center,front+.027,sw+.10,aperture+.10,.012);
  box(graphite,0,.47,front-.09,sw+.24,.94,.2);
  for(let i=0;i<4;i++)art.quad('acoustic',(i-1.5)*width/4,roof*.5,front-.214,[width/4,0,0],[0,roof,0]);
  const headWidth=Math.min(sw*.624,(roof-above-.68)*6.23);
  const bandY=above+.27+headWidth/16;
  box(dark,0,bandY,front-.055,headWidth+.22,headWidth/8+.136,.275);
  signs.quad('sign',0,bandY,front+.092,[headWidth,0,0],[0,headWidth/8,0]);
  prop('standCoffer',0,0,roof-.334,front+.031,sw+.54);
  wash('cove',0,roof-.35,front+.081,sw+.7,.81);
  for(const edge of [-1,1]){
    const light=edge<0?'leftWallLight':'rightWallLight';
    const aisle=edge<0?'leftScreenLight':'rightScreenLight';
    for(const y of [center-aperture/2-.177,above+.177]){
      box(light,edge*sw*.251,y,front+.052,sw*.496,.037,.027,true);
      wash(light,edge*sw*.249,y,front+.054,sw*.59,.40);
    }
    box(light,edge*(sw/2+.18),center,front+.051,.038,aperture+.343,.027,true);
    box(dark,edge*(sw/2+.26),center,front+.035,.096,aperture+.53,.081);
    wash(light,edge*(sw/2+.216),center,front+.077,.38,aperture*1.32);
    // The audio arrays and acoustic wings sit wholly outside the video.
    const wing=wallX-sw/2,channel=sw/2+.61*wing,scale=room.capacity===6?.94:1.45;
    const arrayY=above-scale*1.53;
    const tall=aperture+.51,wide=wing*.57,steps=room.capacity===6?6:4;
    box(dark,edge*channel,center,front-.098,wide,tall,.179);
    for(let i=0;i<steps;i++){
      signs.quad('grille',edge*channel,center+tall*((i+.5)/steps-.5),front+.003,
        [wide*.94,0,0],[0,tall/steps-.018,0]);
    }
    box('metal',edge*(sw/2+.31*wing),center,front+.014,.029,aperture+.51,.039);
    box(aisle,edge*(sw/2+.905*wing),center,front+.012,.02,aperture+.51,.042,true);
    prop('standArray',edge,edge*channel,arrayY,front+.354*scale,scale,scale,scale).y=-edge*.09;
    const sill=above+.225,base=arrayY+.754*scale,hang=sill-base;
    box('pier',edge*channel,sill,front+.194*scale,wide+.06,.118,.476*scale);
    box('metal',edge*channel,sill,front+.442*scale,wide+.06,.032,.027);
    for(const k of [-1,1]){
      box(steel,edge*channel+k*.149*scale,base+hang/2,front+.265*scale,.041,hang,.054);
      box('metal',edge*channel+k*.149*scale,base+hang/2,front+.297*scale,.013,hang,.013);
    }
    box('pier',edge*channel,center-tall/2,front+.066,wide+.05,.112,.158);
    box('cove',edge*channel,center-tall/2-.048,front+.149,wide*.9,.019,.021,true);
    wash('cove',edge*channel,center-tall/2-.18,front+.069,wide*1.84,.93);
    wash(aisle,edge*channel,arrayY,front+.025,wing,aperture*.84);
    const trim=(sw-headWidth)/2-.25;
    box('metal',edge*(headWidth/2+.188+trim/2),bandY,front+.004,trim,.033,.038);
    signs.quad('recess',edge*sw*.25,.446,front+.043,[sw*.499,0,0],[0,.721,0]);
    wash(light,edge*sw*.23,.023,front+.50,sw*.67,3.76).x=-Math.PI/2;
    wash(aisle,edge*sw*.295,.016,front+1.28,sw*.35,3.72).x=-Math.PI/2;
  }
  prop('doubleDoor',0,0,floor,back-.10).y=Math.PI;
  art.quad('exit',0,floor+3.59,back-.19,[-1.37,0,0],[0,.626,0]);
  for(let i=0;i<6;i++)art.quad('acoustic',(i-2.5)*width/6,roof*.5,back-.012,[-width/6,0,0],[0,roof,0]);
  const rearW=width*.51,rearY=floor+3.98+(roof-floor-3.98)*.41;
  box(dark,0,rearY,back-.086,rearW+.17,rearW/8+.16,.13);
  signs.quad('sign',0,rearY,back-.157,[-rearW,0,0],[0,rearW/8,0]);
  prop('standCoffer',0,0,roof-.53,back-.222,width-1.42).y=Math.PI;
  for(const side of [-1,1]){
    const lamp=side<0?'leftWallLight':'rightWallLight';
    const w=half-2.67,x=side*(1.89+w/2);
    signs.quad('recess',x,floor+1.63,back-.04,[-w,0,0],[0,3.26,0]);
    box('soffit',x,floor+3.27,back-.117,w,.113,.224);
    box(lamp,x,floor+.109,back-.104,w,.039,.116,true);
    wash(lamp,x,floor+.035,back-.41,w,2.73).x=-Math.PI/2;
    box('metal',side*1.764,floor+1.62,back-.088,.044,3.24,.188);
    wash('cove',side*1.75,rearY+1.01,back-.201,half,2.93).y=Math.PI;
  }

  for(let j=0;j<bayCount;j++){
    const z=front+bayDepth*(j+.5);
    const ceilingPanels=room.capacity===6?3:5;
    for(let i=0;i<ceilingPanels;i++){
      art.quad('roof',width*((i+.5)/ceilingPanels-.5),roof-.011,z,[width/ceilingPanels,0,0],[0,0,bayDepth]);
    }
    if(j===0)continue;
    const cross=z-bayDepth/2;
    prop('roofFrame',0,0,roof-.24,cross,width-1.28);
    prop('standCoffer',0,0,roof-.56,cross,width*.324);
    wash('cove',0,roof-.59,cross,width*.54,2.01).x=Math.PI/2;
    for(const side of [-1,1]){
      prop('rigSpot',0,side*half*.46,roof-.415,cross).z=side*.26;
      const color=side<0?'leftWallLight':'rightWallLight';
      const span=wallX-1.86-half*.514;
      box('pier',side*(wallX-1.84),roof-.221,cross,.256,.411,.521);
      box('soffit',side*(wallX-1.86-span/2),roof-.31,cross,span,.247,.267);
      box(color,side*(wallX-1.86-span/2),roof-.449,cross,span*.88,.045,.094,true);
      wash(color,side*half*.69,roof-.50,cross,half*.68,2.53).x=Math.PI/2;
      wash('cove',side*half*.46,roof-.76,cross,1.115,1.035);
    }
  }
  for(const side of [-1,1]){
    const lamp=side<0?'leftWallLight':'rightWallLight',accent=side<0?'leftAisle':'rightAisle';
    const x=side*wallX,id=side<0?'L':'R';
    box('wall',side*(half-.22),roof/2,mid,.44,roof,length);
    box(graphite,x,ledge/2,mid,.249,ledge,length);
    box(steel,side*(half-.67),ledge,mid,.16,.086,length);
    box(lamp,side*(half-.756),ledge+.015,mid,.02,.026,length,true);
    box(graphite,side*(half-.64),roof-.191,mid,.54,.382,length);
    box(lamp,side*(half-.921),roof-.33,mid,.036,.049,length-.35,true);
    box('pier',side*half*.295,roof-.074,mid,.215,.144,length);
    box(lamp,side*half*.295,roof-.16,mid,.036,.028,length-.22,true);
    for(let j=0;j<bayCount;j++){
      const z=front+(j+.5)*bayDepth,boundary=z-bayDepth/2;
      const panel=(k,x,y,z,w,h,t=1)=>art.quad(k,side*x,y,z,[0,0,side*w],[0,h,0],t);
      panel('wall'+id,wallX,(ledge+top)/2,z,bayDepth,top-ledge,[.72,1.05]);
      panel('dado',half-.653,ledge/2,z,bayDepth,ledge);
      const stripH=room.capacity===6?.865:1.22,cornice=ledge+stripH+.094;
      const angleY=-side*Math.PI/2;
      signs.quad('recess',side*(wallX-.032),ledge+.074+stripH/2,z,
        [0,0,side*(bayDepth-.234)],[0,stripH,0]);
      prop('standCoffer',side,side*(wallX-.196),cornice,z,bayDepth-.068).y=angleY;
      wash('cove',side*(wallX-.251),cornice-.055,z,bayDepth*1.225,.94).y=angleY;
      wash(lamp,side*(wallX-.199),top-.05,z,bayDepth*1.24,3.24).y=angleY;
      wash(lamp,side*(wallX-.939),roof-.456,z,2.51,bayDepth*1.1).x=Math.PI/2;
      if(j===bayCount-2){
        const signW=bayDepth*.697,sy=ledge+.06+stripH*.48;
        box(dark,side*(wallX-.113),sy,z,.138,signW/4+.13,signW+.156);
        signs.quad(side<0?'left':'right',side*(wallX-.19),sy,z,[0,0,side*signW],[0,signW/4,0]);
      }
      // Alternate hanging felt team banners and fluted acoustic bays.
      if(j===0||j===3){
        const h=(top-cornice)*.813,w=h*.49,fall=top-.48;
        const x=side*(wallX-.249),angle=side*Math.atan(.34/w);
        const at=z+(room.capacity===6&&j===0?.43:0);
        box(steel,x,fall,at,.067,.066,Math.hypot(.34,w)+.162).y=angle;
        for(const k of [-1,1]){
          const depth=.26-k*.17;
          box('metal',side*(wallX-depth/2),fall,at+k*w/2,depth,.044,.044);
        }
        signs.quad('flag'+id,x,fall-h/2,at,[.34,0,side*w],[0,h,0]);
      }
      if(j===0)continue;
      box('pier',side*(wallX-.049),(top+ledge)/2,boundary,.186,top-ledge,.52);
      const height=room.capacity===6?.77:1.19,heel=roof-2*height;
      prop('standCanopy',side,side*wallX,roof,boundary,1,height,1).y=angleY;
      const run=heel-cornice-.13;
      prop('luminousFin',side,side*(wallX-.194),heel-run*.5,boundary,.926,run/3.65,1).y=angleY;
      wash(lamp,side*(wallX-.372),heel-run*.5,boundary,1.86,run*1.42).y=angleY;
      box('metal',side*(wallX-.172),ledge+stripH*.5,boundary,.164,stripH+.19,.092);
    }
    for(let z=last.z+3.8;z>last.z+1.8;z-=.72){
      box(accent,side*.125,floor+.012,z,.288,.011,.043,true).y=-side*.47;
    }
  }
  function surface(y,start,end){
    const nx=room.capacity===6?5:9,nz=Math.round((end-start)/2.14);
    const w=(width-1.28)/nx,d=(end-start)/nz;
    for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
      const x=(i+.5-nx/2)*w;
      const value=(i===0||i===nx-1)?.63:Math.abs(x)<room.sideAisleEdge?.94:.77;
      art.quad('floor',x,y+.001,start+(j+.5)*d,[w,0,0],[0,0,-d],[value*.86,value]);
    }
  }
  surface(0,front,begin);
  for(const [i,row] of rows.entries()){
    const start=rowFloorStart(row.row,seats),end=rows[i+1]?rowFloorStart(rows[i+1].row,seats):back;
    const d=end-start,z=(start+end)/2,y=row.height;
    box('tiers',0,(y-.26)/2,z,width,y+.26,d);
    surface(y,start,end);
    if(i){
      box(graphite,0,y-.058,start-.009,width-1.45,.108,.018);
      box(steel,0,y-.012,start-.021,width-1.45,.024,.028);
    }
    for(const side of [-1,1]){
      const accent=side<0?'leftAisle':'rightAisle',edge=room.sideAisleEdge,rail=room.centerAisleHalfWidth;
      if(i){
        box('cove',side*(rail+.195),y-.139,start-.022,.314,.023,.051,true);
        wash('cove',side*(rail+.195),y-.158,start-.058,.726,.297);
      }
      for(const x of [rail,edge]){
        box(graphite,side*x,y+.004,z,.102,.006,d-.008);
        box(accent,side*x,y+.009,z,.027,.005,d-.073,true);
        wash(accent,side*x,y+.014,z,.42,d*1.34).x=-Math.PI/2;
      }
      box(marker,side*(rail+.13),y+.01,row.approachZ,.14,.009,.053,true);
      art.quad(row.label[0],side*(edge+.63),y+.013,row.approachZ,[.535,0,0],[0,0,-.535]);
      box(graphite,side*(half-.70),y+.129,z,.138,.257,d-.005);
      box(accent,side*(half-.786),y+.197,z,.027,.028,d-.08,true);
      const k=Math.max(1,Math.round(d/2.3)),stride=d/k;
      for(let j=0;j<k;j++){
        const L=start+stride*(j+.5);
        prop('aisleLamp',side,side*(half-.815),y+.017,L).y=-side*Math.PI/2;
        wash(accent,side*(half-.915),y+.012,L,2.53,1.7).x=-Math.PI/2;
        wash('cove',side*(half-1.13),y+.011,L,1.79,stride*1.57).x=-Math.PI/2;
      }
    }
  }
  for(const seat of seats){
    shadow(seat.x,seat.height+.013,seat.z+.034,1.96,1.425);
    shadow(seat.x,seat.height+.015,seat.z,1.22,.90);
  }
  signs.finish();
  const paintRig=fixtures(group,sets,paint),batches=[];
  for(const {key,parts} of sets.values()){
    if(key!=='wash'&&key!=='shadow')continue;
    const mesh=new T.InstancedMesh(plane,key==='wash'?spill:shade,parts.length);
    mesh.name=key;
    parts.forEach(({o},i)=>{o.updateMatrix();mesh.setMatrixAt(i,o.matrix);});
    mesh.computeBoundingSphere();group.add(mesh);batches.push({mesh,parts});
  }
  const paintAtlas=art.finish();
  function applyFinish(f){
    seating.apply(f);paintAtlas(f);paintRig(f);signs.paint(f);
    for(const {mesh,parts} of batches){
      parts.forEach(({color},i)=>mesh.setColorAt(i,new T.Color(f[color]??color)));
      mesh.instanceColor.needsUpdate=true;
    }
  }
  applyFinish.update=seating.update;
  return applyFinish;
}
