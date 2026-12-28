// The wall graphics, carpet, acoustic panels and wayfinding use one local atlas.
// All drawings are static. Switching rooms reuses the canvas for the same theme.
import * as T from './vendor/three.js';

const sheets=new WeakMap(),courts=new Map();
const css=hex=>'#'+hex.toString(16).padStart(6,'0');
const tau=2*Math.PI;
function noise(seed=72){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);}
function rect(c,fill,x,y,w,h){c.fillStyle=fill;c.fillRect(x,y,w,h);}
function line(c,style,width,...p){
  c.beginPath();c.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  c.strokeStyle=style;c.lineWidth=width;c.stroke();
}
function stripe(c,from,to,x,y,w,h,vertical=false){
  const fill=c.createLinearGradient(x,y,x+(vertical?0:w),y+(vertical?h:0));
  fill.addColorStop(0,from);fill.addColorStop(1,to);rect(c,fill,x,y,w,h);
}
function halo(c,x,y,w,h,color){
  c.save();c.translate(x,y);c.scale(w,h);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
  rect(c,g,-1,-1,2,2);c.restore();
}
function mark(c,x,y,w,h,color) {
  c.save();c.translate(x,y);c.transform(w/100,0,-h/180,h/100,0,0);
  for(let i=-1;i<=1;i++)rect(c,color,32*i-11,-50+Math.abs(i)*12,22,100-Math.abs(i)*24);
  c.restore();
}
function print(c,label,x,y,font,fill,max){
  c.fillStyle=fill;c.textAlign='center';c.textBaseline='middle';c.font=font;
  c.fillText(label,x,y,max);
}
function symbol(c,theme,x,y,scale,color){
  c.save();c.translate(x,y);c.scale(scale,scale);
  c.strokeStyle=color;c.fillStyle=color;c.lineJoin='round';c.lineCap='round';c.lineWidth=7;
  function arc(x,y,r,a=0,b=tau){c.beginPath();c.arc(x,y,r,a,b);c.stroke();}
  if(theme==='football'){
    arc(0,0,74);
    c.beginPath();
    for(let i=0;i<5;i++){const a=tau*i/5-Math.PI/2;c.lineTo(27*Math.cos(a),27*Math.sin(a));}
    c.fill();
    for(let i=0;i<5;i++){c.rotate(tau/5);line(c,color,6,0,-21,0,-54,-21,-71);line(c,color,6,0,-54,21,-71);}
  }else if(theme==='basketball'){
    c.rotate(-.48);
    arc(0,0,74);line(c,color,6,-74,0,74,0);line(c,color,6,0,-74,0,74);
    for(const s of [-1,1]){
      c.beginPath();c.moveTo(s*41,-60);c.bezierCurveTo(s*9,-25,s*9,25,s*41,60);c.stroke();
    }
  }else{
    c.beginPath();c.moveTo(-13,-37);c.bezierCurveTo(-60,-63,-74,-41,-82,18);
    c.bezierCurveTo(-92,81,-54,66,-30,31);c.lineTo(30,31);
    c.bezierCurveTo(54,66,92,81,82,18);c.bezierCurveTo(74,-41,60,-63,13,-37);c.closePath();c.stroke();
    line(c,color,8,-59,-6,-29,-6);line(c,color,8,-44,-21,-44,9);
    for(const [px,py] of [[35,2],[52,-14]]){c.beginPath();c.arc(px,py,7,0,tau);c.fill();}
  }
  c.restore();
}
const tiles={
 wallL:[0,0,512,768],wallR:[512,0,512,768],dado:[0,768,1024,256],
 flagL:[1024,0,256,512],flagR:[1280,0,256,512],acoustic:[1536,0,512,512],
 header:[1024,512,1024,128],floor:[1024,640,384,384],roof:[1408,640,384,384],
 exit:[1792,640,256,120],B:[1792,768,128,128],C:[1920,768,128,128],
 D:[1792,896,128,128],E:[1920,896,128,128],
};
function atlas(f){
  if(sheets.has(f))return sheets.get(f);
  const surface=document.createElement('canvas');
  surface.width=2048;surface.height=1024;
  const c=surface.getContext('2d'),random=noise();
  const base=css(f.wall),warm=css(f.rightWallLight),cool=css(f.leftWallLight);
  function tile(name,draw){
    const [x,y,w,h]=tiles[name];
    c.save();c.translate(x,y);c.beginPath();c.rect(0,0,w,h);c.clip();
    rect(c,'#0a111e',0,0,w,h);draw(w,h);c.restore();
  }
  for(const [id,tint] of [['L',cool],['R',warm]]){
    tile('wall'+id,(w,h)=>{
      stripe(c,'#10182a',base,0,0,w,h,true);
      for(let i=0;i<16;i++){
        rect(c,i%2?'#ffffff09':'#0a102325',i*32,0,32,h);
        rect(c,'#0406179e',i*32,0,4,h);
        rect(c,'#a2c6ff25',i*32+4,0,1.5,h);
      }
      for(let i=0;i<=3;i++){
        const y=i*h/3;rect(c,'#050915aa',0,y-3,w,4);rect(c,'#d0f0ff24',0,y+1,w,2);
      }
      halo(c,253,25,390,572,tint+'47');
      for(const x of [0,512]){
        halo(c,x,400,167,512,tint+'53');
        halo(c,x,387,48,395,tint+'55');
      }
      stripe(c,'#0a101734','#05081694',0,h-127,w,127,true);
    });
    tile('flag'+id,(w,h)=>{
      // A woven, shield-shaped banner. The bottom edge is cut by the mesh.
      stripe(c,tint,'#11192b',0,0,w,h,true);
      rect(c,'#09132b78',0,0,w,h);
      for(let j=-5;j<13;j++)line(c,'#ffffff0f',9,-60,j*47+130,310,j*47-145);
      rect(c,'#0911229e',0,0,w,66);
      for(const x of [12,w-14])rect(c,tint,x,0,2,h-15);
      mark(c,128,34,40,36,tint);
      print(c,f.wordmark,128,119,'italic 900 26px Arial','#ffffff',210);
      line(c,tint,2,66,151,190,151);
      symbol(c,f.theme,128,261,.91,'#ebf6ff');
      print(c,'G  S',128,377,'900 25px Arial',tint,130);
      for(let i=0;i<3;i++)line(c,i?'#f3f9ff98':tint,i?5:16,0,405+i*18,128,462+i*18,256,405+i*18);
      for(let i=1;i<255;i++){
        rect(c,'rgba(2,9,25,'+(.08+.06*Math.cos(i/9))+')',i,0,1,h);
      }
    });
  }
  tile('dado',(w,h)=>{
    stripe(c,base,'#090f1d',0,0,w,h,true);
    for(let i=0;i<8;i++){
      const x=i*128;
      rect(c,'#080b1677',x,0,4,h);
      rect(c,'#c1d8ff18',x+4,0,2,h);
      for(let j=0;j<12;j++)rect(c,'#03071448',x+20,57+10*j,88,4);
      for(const px of [x+12,x+116])for(const y of [18,h-17])rect(c,'#b0d2f447',px,y,3,3);
    }
    stripe(c,'#00000070','#00000000',0,0,w,51,true);
  });
  tile('header',(w,h)=>{
    stripe(c,'#1b2940','#070d19',0,0,w,h,true);
    for(let i=0;i<8;i++){
      const x=20+i*21;
      line(c,cool,8,x+30,31,x,94);
      line(c,warm,8,w-x,31,w-x-30,94);
    }
    print(c,'G R A N D S T A N D',w/2,67,'italic 900 58px Arial','#e1f4ff',578);
    rect(c,'#060d16',0,0,w,7);rect(c,'#060d16',0,h-7,w,7);
  });
  tile('acoustic',(w,h)=>{
    stripe(c,'#111825',base,0,0,w,h,true);
    for(let i=0;i<24;i++){
      rect(c,'#00000055',i*w/24,0,6,h);
      rect(c,'#dbe9ff18',i*w/24+6,0,2,h);
    }
    halo(c,256,256,360,420,css(f.rowMarker)+'2d');
  });
  tile('floor',(w,h)=>{
    rect(c,css(f.tiers),0,0,w,h);
    for(let y=0;y<h;y+=3)rect(c,y%2?'#00000016':'#d9ebff0c',0,y,w,1.2);
    for(let x=0;x<w;x+=3)rect(c,x%2?'#0000000d':'#e9efff08',x,0,1.1,h);
    for(let i=0;i<13000;i++)rect(c,i%2?'#0b11251c':'#dae5ff10',random()*w,random()*h,2,1);
    for(let x=0;x<=w;x+=192){
      rect(c,'#070c1859',x,0,1.7,h);rect(c,'#bccfee18',x+2,0,1.3,h);
      rect(c,'#070c1859',0,x,w,1.7);rect(c,'#bccfee18',0,x+2,w,1.3);
    }
    halo(c,192,160,240,196,'#c2ddff0d');
  });
  tile('roof',(w,h)=>{
    rect(c,'#11192b',0,0,w,h);
    for(let i=0;i<32;i++){rect(c,'#222c42',0,i*12,w,6);rect(c,'#080d1c',0,i*12+6,w,3);}
    rect(c,'#080d1c',0,0,10,h);rect(c,'#080d1c',w-10,0,10,h);
    stripe(c,'#050816bb','#05081600',0,0,w,171,true);stripe(c,'#05081600','#050816bb',0,h-171,w,171,true);
  });
  tile('exit',(w,h)=>{
    rect(c,'#107561',0,0,w,h);
    print(c,'出口  EXIT',w/2,h/2,'800 45px system-ui','#c7fff3',226);
  });
  for(const name of ['B','C','D','E'])tile(name,(w,h)=>{
    rect(c,'#141e2c',0,0,w,h);
    rect(c,css(f.rowMarker),0,0,w,7);
    print(c,name,w/2,72,'italic 900 86px Arial',css(f.rowMarker),108);
  });
  const map=new T.CanvasTexture(surface);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.name='Grandstand / '+f.theme;
  sheets.set(f,map);
  return map;
}

export function surfaces(group){
  const points=[],uv=[],rgb=[],ix=[];
  function quad(key,x,y,z,U,V,brightness=1,flag=false){
    const [s,t,w,h]=tiles[key],i=points.length/3;
    const corners=flag?[[0,.12],[.5,0],[1,.12],[1,1],[0,1]]:[[0,0],[1,0],[1,1],[0,1]];
    for(const [u,v] of corners){
      points.push(x+(u-.5)*U[0]+(v-.5)*V[0],y+(u-.5)*U[1]+(v-.5)*V[1],z+(u-.5)*U[2]+(v-.5)*V[2]);
      uv.push((s+3+u*(w-6))/2048,1-(t+3+(1-v)*(h-6))/1024);
      const k=Array.isArray(brightness)?brightness[0]+v*(brightness[1]-brightness[0]):brightness;
      rgb.push(k,k,k);
    }
    for(let p=1;p<corners.length-1;p++)ix.push(i,i+p,i+p+1);
  }
  function finish(){
    const g=new T.BufferGeometry();
    for(const [name,data,n] of [['position',points,3],['uv',uv,2],['color',rgb,3]])g.setAttribute(name,new T.Float32BufferAttribute(data,n));
    g.setIndex(ix);
    const m=new T.MeshBasicMaterial({vertexColors:true});
    const mesh=new T.Mesh(g,m);mesh.name='Architectural finishes';group.add(mesh);
    return f=>{m.map=atlas(f);};
  }
  return {quad,finish};
}

// The foreground practice floor is a single plane with its markings printed
// together. The interactive game courts keep their independent physics meshes.
export function displayFloor(theme,room,group,{depth,mid}){
  const w=room.width-2.2,h=depth;
  const key=theme+room.capacity;
  if(!courts.has(key)){
    const cv=document.createElement('canvas'),rnd=noise(28);
    cv.width=1024;cv.height=640;
    const c=cv.getContext('2d'),W=cv.width,H=cv.height;
    const soccer=theme==='football';
    if(soccer){
      for(let j=0;j<10;j++)rect(c,j%2?'#28814d':'#247248',0,H*j/10,W,H/10);
      for(let i=0;i<22000;i++)rect(c,i%2?'#23493b32':'#d1ed883c',rnd()*W,rnd()*H,1,1+3*rnd());
    }else{
      rect(c,'#cd925f',0,0,W,H);
      const woods=['#daa571','#e4ac6f','#e5b77d','#e7b47f','#d2a470'];
      for(let i=0;i<52;i++){
        const x=i*W/52;
        for(let y=-rnd()*210;y<H;y+=210){
          rect(c,woods[Math.floor(rnd()*5)],x,y,W/52-1.7,208);
          for(let k=0;k<6;k++)rect(c,'#824a1918',x+rnd()*18,y+25*rnd(),.9,100+rnd()*60);
        }
      }
    }
    c.save();c.scale(W/w,H/h);
    const paint=soccer?'#efffe6':'#fff9de';
    const s=w*.5;
    c.lineWidth=.06;c.strokeStyle=paint;
    c.strokeRect(.19,.19,w-.38,h-.38);
    if(soccer){
      c.strokeRect(w*.25,.19,w*.5,h*.235);line(c,paint,.06,.19,h*.5,w-.19,h*.5);
      c.beginPath();c.arc(s,h*.5,h*.162,0,tau);c.stroke();
      c.beginPath();c.arc(s,h*.5,.081,0,tau);c.fillStyle=paint;c.fill();
    }else{
      const k=w*.135;
      rect(c,'#a15635ab',s-k,.19,k*2,h*.41);
      c.strokeRect(s-k,.19,k*2,h*.41);
      c.beginPath();c.arc(s,.19+h*.41,k,0,tau);c.stroke();
      const r=Math.min(h*.62,w*.42),z=.18*h;
      c.beginPath();c.moveTo(s+r,.19);c.lineTo(s+r,z);c.arc(s,z,r,0,Math.PI);c.lineTo(s-r,.19);c.stroke();
    }
    c.restore();
    stripe(c,'#0309207f','#03092000',0,0,W,110,true);
    stripe(c,'#03092000','#03092055',0,H-70,W,70,true);
    halo(c,W*.5,H*.35,470,215,'#fff8db24');
    const tex=new T.CanvasTexture(cv);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;tex.name=key;
    courts.set(key,tex);
  }
  const plane=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:courts.get(key)}));
  plane.name='Screening room / '+theme;plane.rotation.x=-Math.PI/2;
  plane.position.set(0,.006,mid);group.add(plane);
}
