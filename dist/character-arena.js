// Stadium dressing for the sparring cage and practice courts. Each surface is
// painted once in local metres. No textures are uploaded during a match.
import * as T from './vendor/three.js';
import {asset,instances} from './blender-kit.js';
import actors from './blender/characters.mjs';
import sports from './blender/sports.mjs';
import {hoop} from './basketball.mjs';
import {cage} from './venue-layout.mjs';

const tau=Math.PI*2;
const maps=new Map();
function canvasMap(key,w,h,draw){
 if(maps.has(key))return maps.get(key);
 const cv=document.createElement('canvas');
 cv.width=w;cv.height=h;
 let state=397;
 const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
 draw(cv.getContext('2d'),w,h,random);
 const texture=new T.CanvasTexture(cv);
 texture.colorSpace=T.SRGBColorSpace;
 texture.anisotropy=4;
 maps.set(key,texture);
 return texture;
}
function mesh(parent,geo,mat,x=0,y=0,z=0){
 const part=new T.Mesh(geo,mat);
 part.position.set(x,y,z);
 parent.add(part);return part;
}
function fixtureBatch(parent,name,positions,palette){
 const group=instances(actors,name,positions.length,palette);
 const m=new T.Matrix4();
 positions.forEach(([x,y,z],i)=>group.setMatrixAt(i,m.makeTranslation(x,y,z)));
 group.computeBoundingSphere();parent.add(group);return group;
}
function spill(ctx,x,y,rx,ry,color){
 ctx.save();ctx.translate(x,y);ctx.scale(rx,ry);
 const fade=ctx.createRadialGradient(0,0,0,0,0,1);
 fade.addColorStop(0,color);fade.addColorStop(1,'rgba(5,13,36,0)');
 ctx.fillStyle=fade;ctx.fillRect(-1,-1,2,2);ctx.restore();
}

function stands(theme){
 return canvasMap('stands-'+theme,1536,512,(c,w,h,random)=>{
  const colors=theme==='football'?['#3be2c6','#7de3a4']:theme==='basketball'?['#3eb3ff','#ffab49']:['#ff635a','#508dff'];
  const sky=c.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,'#030712');
  sky.addColorStop(.58,'#101e37');
  sky.addColorStop(1,'#070e1d');
  c.fillStyle=sky;c.fillRect(0,0,w,h);
  // Stagger the rows and leave the four aisles clear. Individual audience
  // silhouettes are baked into one atlas behind the three-dimensional rails.
  const shirts=['#2c4771','#73524e','#263c5c','#244763','#183154','#39425b','#3c5474'];
  for(let row=0;row<14;row++){
   const y=192+row*20;
   c.fillStyle='#0a1529';c.fillRect(0,y+5,w,10);
   c.fillStyle='#2b3c5790';c.fillRect(0,y+5,w,2);
   for(let col=0;col<93;col++){
    const x=col*17+random()*5-3;
    if((col+3)%23<2){
     c.fillStyle='#a3d3fc52';c.fillRect(x,y+3,11,2);continue;
    }
    if(random()<.08)continue;
    const v=y-random()*8;
    c.fillStyle=shirts[Math.floor(random()*shirts.length)];
    c.beginPath();c.ellipse(x,v,7,9,0,0,tau);c.fill();
    c.fillStyle=random()<.5?'#6d5656':'#644743';
    c.beginPath();c.arc(x,v-10,4.6,0,tau);c.fill();
    c.fillStyle='#10162a';c.beginPath();c.arc(x,v-11,5,Math.PI,tau);c.fill();
    if(random()<.055){
     c.fillStyle=random()<.5?'#e1f2ff':'#6bc7ff';c.fillRect(x-5,v-12,1.5,2.2);
     spill(c,x-5,v-12,7,7,'#c4ebff89');
    }
   }
  }
  c.fillStyle='#060d1f72';c.fillRect(0,0,w,h);
  const logo=theme==='football'?'FOOTBALL':theme==='basketball'?'BASKETBALL':'FIGHT CLUB';
  for(const y of [177,360,472]){
   const bh=y===360?44:30;
   c.fillStyle='#071021';c.fillRect(0,y,w,bh);
   for(const side of [-1,1]){
    const accent=colors[side<0?0:1];
    c.fillStyle=accent;
    c.fillRect(side<0?0:w/2,y,w/2,2.8);c.fillRect(side<0?0:w/2,y+bh-2,w/2,1.5);
    c.save();c.translate(w/2+side*319,y+bh*.52);
    c.fillStyle='#dfebfc';c.font='italic 900 '+Math.round(bh*.44)+'px Arial';
    c.textAlign='center';c.textBaseline='middle';
    c.fillText(y===360?'GRANDSTAND   /   '+logo:logo,0,0);
    c.transform(1,0,-.35,1,0,0);
    for(const direction of [-1,1])for(let j=0;j<12;j++){
     c.fillStyle=accent;c.globalAlpha=1-j*.072;
     c.fillRect(direction*(171+j*10),-bh*.27,6,bh*.54);
    }
    c.restore();
   }
  }
  for(const side of [-1,1]){
   const accent=colors[side<0?0:1];
   spill(c,w/2+side*464,393,475,235,accent+'69');
   spill(c,w/2+side*308,322,135,172,accent+'64');
  }
  c.fillStyle='#101b30';c.fillRect(0,h-14,w,14);
 });
}

export function practiceBackdrop(root,theme){
 const fight=theme==='esports',z=fight?-5.6:-4.3;
 const height=fight?2.67:4.4;
 const map=stands(theme);
 map.wrapS=T.RepeatWrapping;map.repeat.x=3;
 mesh(root,new T.PlaneGeometry(64.8,7.2),new T.MeshBasicMaterial({map}),0,3.58,z);
 fixtureBatch(root,'fightTruss',Array.from({length:11},(_,i)=>[(i-5)*2,height+.063,z+.32]));
 const lamps=[];
 for(const x of [-7.2,-5.35,-3.5,-1.65,1.65,3.5,5.35,7.2])lamps.push([x,height-.058,z+.44]);
 fixtureBatch(root,'practiceLight',lamps,{glowLight:fight?0xD9ECFF:0xFFEECD});
 const glow=canvasMap('lights',128,64,(c,w,h)=>spill(c,w/2,h/2,w/2,h/2,'#d5ebff9f'));
 const pool=new T.InstancedMesh(new T.PlaneGeometry(2.2,.81),
   new T.MeshBasicMaterial({map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending}),lamps.length);
 const m=new T.Matrix4();
 lamps.forEach(([x,y,d],i)=>pool.setMatrixAt(i,m.makeTranslation(x,y,d+.118)));
 root.add(pool);
 const rim=new T.DirectionalLight(fight?0x80b6ff:0xb4e4ff,.82);
 rim.position.set(3,3,-4);root.add(rim,rim.target);
}

function paintMat(c,w,h,random){
 const g=c.createRadialGradient(w/2,h/2,20,w/2,h/2,w*.48);
 g.addColorStop(0,'#394865');g.addColorStop(.74,'#24324a');g.addColorStop(1,'#0c182b');
 c.fillStyle=g;c.fillRect(0,0,w,h);
 c.save();c.translate(w/2,h/2);
 for(const s of [-1,1]){
  const tint=s===1?'#4095ff':'#ff564e';
  spill(c,s*w*.41,0,w*.34,w*.44,tint+'60');
 }
 function edge(r){
  c.beginPath();
  for(let j=0;j<8;j++)c.lineTo(r*Math.cos(j*Math.PI/4),r*Math.sin(j*Math.PI/4));
  c.closePath();
 }
 for(const [r,weight,color] of [[.442,3,'#a8b4c6'],[.425,10,'#070f1e'],[.404,2,'#6a839f'],[.265,2,'#7488a152']]){
  edge(r*w);c.lineWidth=weight;c.strokeStyle=color;c.stroke();
 }
 for(let i=0;i<8;i++){
  const angle=i*Math.PI/4;
  const col=Math.cos(angle)>.1?'#4095ff':Math.cos(angle)<-.1?'#ff564e':'#dceaff';
  c.save();c.rotate(angle);
  c.fillStyle=col;c.beginPath();
  for(const [x,y] of [[.419,-.012],[.398,-.063],[.363,-.063],[.389,0],[.363,.063],[.398,.063],[.419,.012]])c.lineTo(w*x,w*y);
  c.fill();c.fillStyle=col+'b3';
  for(let j=0;j<3;j++)c.fillRect(w*(.359-.012*j),-.023*w,w*.007,w*.046);
  c.restore();
 }
 c.textAlign='center';c.textBaseline='middle';
 c.font='italic 900 51px Arial';c.fillStyle='#e1eafa';
 c.fillText('GRANDSTAND',0,-7,w*.49);
 c.font='900 18px Arial';c.fillStyle='#9bb0cb';c.fillText('F I G H T    C L U B',0,31);
 c.restore();
 for(let j=0;j<20000;j++){
  c.fillStyle=j%2?'#effbff0a':'#0508171b';
  c.fillRect(random()*w,random()*h,1,2);
 }
}

export function octagon(root){
 const floorMap=canvasMap('surround',256,256,(c,w,h)=>{
  c.fillStyle='#111a2b';c.fillRect(0,0,w,h);
  spill(c,w*.31,h*.51,61,63,'#e0292750');
  spill(c,w*.69,h*.51,61,63,'#1e6cea50');
 });
 mesh(root,new T.PlaneGeometry(14,14),new T.MeshBasicMaterial({map:floorMap}),0,-.005,0).rotation.x=-Math.PI/2;
 const deck=mesh(root,new T.CircleGeometry(cage.deck,8),
   new T.MeshBasicMaterial({map:canvasMap('fightMat',768,768,paintMat)}),0,.10,0);
 deck.rotation.x=-Math.PI/2;
 mesh(root,new T.CylinderGeometry(cage.deck,cage.deck,.10,8,1,true),new T.MeshStandardMaterial({color:0x15243C}),0,.05,0);
 const front=[],rear=[],rails=[],ghost=[];
 const frontGrey=new T.MeshBasicMaterial({color:0x95abcc,transparent:true,opacity:.12,depthWrite:false});
 const unitBar=new T.CylinderGeometry(1,1,1,8);
 const temp=new T.Object3D(),up=new T.Vector3(0,1,0),delta=new T.Vector3();
 function bar(list,a,b,r){
  delta.subVectors(b,a);
  temp.position.lerpVectors(a,b,.5);
  temp.scale.set(r,delta.length(),r);
  temp.quaternion.setFromUnitVectors(up,delta.normalize());
  temp.updateMatrix();
  list.push(temp.matrix.clone());
 }
 for(let i=0;i<8;i++){
  const a=i*Math.PI/4,b=(i+1)*Math.PI/4;
  const x=cage.fence*Math.cos(a),z=cage.fence*Math.sin(a);
  const nx=cage.fence*Math.cos(b),nz=cage.fence*Math.sin(b);
  const lattice=z+nz>0?front:rear;
  if(z>.1){
   bar(ghost,new T.Vector3(x,.16,z),new T.Vector3(x,cage.height,z),.064);
  }else{
   const corner=asset(actors,'fightCorner',{accent:i===0?0x2874ea:i===4?0xff5445:0x38516F});
   corner.position.set(x,0,z);corner.rotation.y=-a-Math.PI/2;
   root.add(corner);
  }
  for(const y of [.16,cage.height]){
   bar(y===cage.height&&z+nz>0?ghost:rails,new T.Vector3(x,y,z),new T.Vector3(nx,y,nz),.035);
  }
  // The closer weave stays almost transparent to protect the fighting line.
  const point=(u,v)=>[x+(nx-x)*u,.16+(cage.height-.16)*v,z+(nz-z)*u];
  for(let j=0;j<12;j++)for(let k=0;k<10;k++){
   lattice.push(...point(j/12,k/10),...point((j+1)/12,(k+1)/10),
                ...point(j/12,(k+1)/10),...point((j+1)/12,k/10));
  }
 }
 for(const list of [rails,ghost]){
  const group=new T.InstancedMesh(unitBar,list===rails?new T.MeshStandardMaterial({color:0x6885A5}):frontGrey,list.length);
  list.forEach((matrix,i)=>group.setMatrixAt(i,matrix));
  root.add(group);
 }
 for(const lattice of [front,rear]){
  const net=new T.BufferGeometry();
  net.setAttribute('position',new T.Float32BufferAttribute(lattice,3));
  root.add(new T.LineSegments(net,new T.LineBasicMaterial({color:0xb7cde1,transparent:true,opacity:lattice===front?.043:.205,depthWrite:false})));
 }
}

function paintField(c,w,h,random,soccer){
 const line=(x,y,a,b,color)=>{c.fillStyle=color;c.fillRect(x,y,a,b);};
 const width=16,depth=12,scale=w/width;
 const dx=x=>w*.5+x*scale,dz=z=>(z+3)*scale;
 if(soccer){
  for(let j=0;j<12;j++)line(0,h*j/12,w,h/12,j%2?'#24714b':'#216243');
  for(let j=0;j<42000;j++){
   line(random()*w,random()*h,1,2+random()*2,j%2?'#86c27839':'#173e2d3a');
  }
  c.strokeStyle='#d2efe3';c.lineWidth=3;
  c.strokeRect(dx(-5.75),dz(.85),11.5*scale,8.4*scale);
  c.strokeRect(dx(-3),dz(.85),6*scale,1.3*scale);
  c.strokeRect(dx(-4.35),dz(.85),8.7*scale,4.4*scale);
  c.beginPath();c.arc(dx(0),dz(3.66),.08*scale,0,tau);c.fillStyle='#e0f2eb';c.fill();
  c.beginPath();c.arc(dx(0),dz(3.36),2.42*scale,.89,Math.PI-.89);c.stroke();
  spill(c,dx(0),dz(.88),scale*3.6,scale*.8,'#06271db7');
 }else{
  line(0,0,w,h,'#162c48');
  c.save();c.beginPath();c.rect(dx(-6),dz(-.98),12*scale,10*scale);c.clip();
  for(let x=0;x<w;x+=14){
   for(let y=-random()*120;y<h;y+=116){
    line(x,y,14,116,'#593725');
    line(x+.5,y+.5,13.5,115.5,['#dfac77','#deac77','#d59d64','#d89f6b','#deb07a'][Math.floor(random()*5)]);
    for(let j=0;j<16;j++)line(x+random()*14,y+random()*87,.7,random()*28+4,'#7c472019');
   }
  }
  line(dx(-1.68),dz(-1),3.36*scale,4.75*scale,'#1e3857ef');
  c.lineWidth=4;c.strokeStyle='#fff9eb';
  c.strokeRect(dx(-6),dz(-.98),12*scale,10*scale);
  c.strokeRect(dx(-1.68),dz(-.98),3.36*scale,4.73*scale);
  c.beginPath();c.arc(dx(0),dz(3.75),1.68*scale,0,Math.PI);c.stroke();
  c.setLineDash([10,11]);c.beginPath();c.arc(dx(0),dz(3.75),1.68*scale,Math.PI,tau);c.stroke();c.setLineDash([]);
  c.beginPath();c.arc(dx(0),dz(0),.97*scale,0,Math.PI);c.stroke();
  c.beginPath();c.arc(dx(0),dz(.4),5.47*scale,0,Math.PI);c.stroke();
  for(const s of [-1,1]){
   for(let k=0;k<4;k++)line(dx(s*1.77)-8,dz(.5+.72*k),16,4,'#fff9eb');
   line(dx(s*5.47)-2,dz(-1),4,scale*1.4,'#fff9eb');
   spill(c,dx(4*s),dz(4.1),.7*scale,6*scale,'#fff1bf59');
  }
  c.restore();
 }
 const fade=c.createRadialGradient(w*.5,h*.48,92,w*.5,h*.48,w*.54);
 fade.addColorStop(0,'#00000000');fade.addColorStop(1,'#0813267a');
 line(0,0,w,h,fade);
}

function goal(root,room){
 const width=Math.min(room.screenWidth*.48,4.8);
 const frame=asset(actors,'practiceGoal');
 frame.position.z=.86;frame.scale.x=width/4.8;root.add(frame);
 const lines=[];
 const pt=(u,v)=>[width*(u-.5),.027+.866*v,.12+.44*v-.054*Math.sin(Math.PI*v)];
 for(let i=0;i<=32;i++){
  const u=i/32;
  for(let j=0;j<8;j++)lines.push(...pt(u,j/8),...pt(u,(j+1)/8));
  lines.push(...pt(u,1),...pt(u,1).slice(0,2),.86);
 }
 for(let j=0;j<=8;j++){
  lines.push(...pt(0,j/8),...pt(1,j/8));
  for(const s of [0,1])lines.push(...pt(s,j/8),...pt(s,j/8).slice(0,2),.86);
 }
 for(let i=1;i<5;i++)lines.push(-width/2,.891,.56+i*.06,width/2,.891,.56+i*.06);
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(lines,3));
 root.add(new T.LineSegments(g,new T.LineBasicMaterial({color:0xf0faf6,transparent:true,opacity:.74,depthWrite:false})));
}

function basket(root){
 root.add(asset(actors,'practiceBoard'));
 mesh(root,new T.BoxGeometry(1.76,1.04,.045),
   new T.MeshStandardMaterial({color:0xaedff6,roughness:.2,transparent:true,opacity:.29,depthWrite:false}),
   0,2.65,-hoop.depth);
 const rim=mesh(root,new T.TorusGeometry(hoop.radius,hoop.tube,8,48),
   new T.MeshStandardMaterial({color:0xf3521c,roughness:.43}),0,hoop.height,0);
 rim.rotation.x=-Math.PI/2;
 const net=[],sides=16,rows=5;
 const knot=(i,j)=>{
  const angle=(i+.5*(j%2))*tau/sides,r=T.MathUtils.lerp(hoop.netTop,hoop.netBottom,Math.pow(j/rows,.75));
  return [r*Math.cos(angle),hoop.height-.012-hoop.netDepth*j/rows,r*Math.sin(angle)];
 };
 for(let j=0;j<rows;j++)for(let i=0;i<sides;i++){
  net.push(...knot(i,j),...knot(i,j+1),...knot(i,j),...knot(i+(j%2?1:-1),j+1));
 }
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(net,3));
 root.add(new T.LineSegments(g,new T.LineBasicMaterial({color:0xfff9e9})));
}

export function practiceCourt(root,room,soccer){
 const texture=canvasMap(soccer?'green':'wood',1280,960,(...args)=>paintField(...args,soccer));
 mesh(root,new T.PlaneGeometry(16,12),new T.MeshBasicMaterial({map:texture}),0,.005,3).rotation.x=-Math.PI/2;
 mesh(root,new T.PlaneGeometry(54,20),new T.MeshStandardMaterial({color:soccer?0x153727:0x0d2140}),0,-.006,4).rotation.x=-Math.PI/2;
 if(soccer)goal(root,room);else basket(root);
}

export function matchBall(parent,soccer){
 const part=asset(sports,soccer?'matchBall':'hoopsBall');
 part.scale.setScalar(soccer?.24:hoop.ball+hoop.seam);
 parent.add(part);
 return part;
}

export function practiceShadow(parent,width,depth){
 const tex=canvasMap('shadow',128,128,(c,w,h)=>spill(c,64,64,64,64,'#040c1ef0'));
 const shadow=mesh(parent,new T.PlaneGeometry(width,depth),
   new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,opacity:.74}));
 shadow.rotation.x=-Math.PI/2;
 return shadow;
}

export function keeper(parent){
 const goalie=asset(actors,'practiceKeeper');
 const arms=[-1,1].map(s=>{
  const arm=asset(actors,'practiceArm');
  arm.position.set(s*.121,.51,0);
  arm.scale.x=s;
  goalie.add(arm);return arm;
 });
 const shade=practiceShadow(parent,1.03,.54);
 parent.add(goalie);
 return {goalie,arms,shade};
}
