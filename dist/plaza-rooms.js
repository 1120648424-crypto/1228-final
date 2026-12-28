import * as T from './vendor/three.js';
import {mergeGeometries} from './vendor/utils.js';
import {floorPlan} from './plaza-motion.mjs';
import {charm} from './fan-charms.js';
import {setBuilder,floorSurface,accents,htmlColor,sides} from './plaza-set.js';
import {glow,roomFloor} from './plaza-art.js';

export {accents};
const ink=0x111E30,black=0x090F1C,gunmetal=0x30435A,brass=0xE4AB69;
const jerseyColors=[0xee524c,0x1ba88f,0xeba32a,0x995ac8,0x4579db];
const cupMetal=[
  {metal:0xc47842,edge:0xffb974,inside:0x934823},
  {metal:0xdbe9ff,edge:0xfaffff,inside:0x849cba},
  {metal:0xffbe39,edge:0xfff1a6,inside:0xcf781a},
];

function backWall(set,i,title){
  const tint=htmlColor(accents[i]);
  const base=['#5c3030','#502d40','#19534d','#68492b','#713349','#753523','#214a38','#384578','#734062'][i];
  set.panel(0,1.89,-3.86,9.32,3.78,1008,(c,w,h)=>{
    c.scale(w/932,h/378);
    c.fillStyle='#0e1727';c.fillRect(0,0,932,378);
    glow(c,466,128,700,350,base+'ed');
    for(let x=0;x<932;x+=22){
      c.fillStyle='#0310215e';c.fillRect(x,0,6,378);
      c.fillStyle='#ffffff13';c.fillRect(x+6,0,1.8,378);
    }
    glow(c,466,64,690,68,tint+'48');
    for(const s of sides){
      c.save();c.translate(466,0);c.scale(s,1);
      c.fillStyle=tint;c.fillRect(233,65,205,3.4);
      for(let k=0;k<3;k++){
        c.fillStyle=[tint,tint+'b5',tint+'74'][k];
        c.beginPath();const x=250+16*k;
        c.moveTo(x,42);c.lineTo(x+10,42);c.lineTo(x+1,56);c.lineTo(x-9,56);c.fill();
      }
      c.restore();
    }
    c.fillStyle='#0b1322';c.beginPath();c.roundRect(231,28,470,79,11);c.fill();
    c.strokeStyle='#ffffff22';c.lineWidth=2;c.stroke();
    c.fillStyle=tint;c.beginPath();c.roundRect(244,39,79,57,6);c.fill();
    c.textAlign='center';c.textBaseline='middle';c.fillStyle='#101928';c.font='italic 950 46px Arial';
    c.fillText(String(i+1).padStart(2,'0'),283,69);
    c.fillStyle='#f3f6ff';c.font='900 45px system-ui';c.fillText(title,504,69,337);
    if(i===1)for(const y of [178,254]){
      glow(c,466,y,525,63,'#ffb25ec4');
      c.fillStyle='#ffcd87';c.fillRect(88,y,756,3);
    }
  });
}

function shell(set,i,title){
  const {box}=set;
  const accent=accents[i],warm=i===1||i===3||i===4;
  box(ink,0,-.131,0,9.6,.24,8);
  box(ink,0,1.89,-4,9.6,3.78,.15);
  backWall(set,i,title);
  for(const s of sides){
    box(ink,s*4.74,1.78,0,.15,3.56,8);
    box(gunmetal,s*4.63,.16,0,.108,.32,8);
    box(accent,s*4.565,.237,0,.019,.035,8,'light');
    for(const z of [-3.55,-1.2,1.2,3.55]){
      box(warm?0x674044:gunmetal,s*4.56,1.78,z,.23,3.56,.27);
      box(black,s*4.43,1.89,z,.052,2.82,.15);
      box(accent,s*4.395,1.89,z,.022,2.69,.061,'light');
    }
    for(const z of [-2.38,0,2.38]){
      box(warm?0x472d35:0x222f47,s*4.655,1.835,z,.114,2.914,2.014);
      for(let j=-3;j<=3;j++)box(warm?0x583942:0x34445b,s*4.577,1.85,z+j*.241,.054,2.61,.035);
    }
    // Low recessed aisle lights replace a full-resolution external trim atlas.
    box(black,s*4.1,.045,2.94,.68,.09,.48);
    box(gunmetal,s*4.1,.108,2.94,.566,.05,.378);
    for(const j of [-1,0,1])box(accent,s*4.1,.14,2.94+j*.112,.386,.02,.062,'light');
  }
}

function tunnel({model,box,panel}){
  box(black,0,1.307,-3.71,3.19,2.614,.24);
  panel(0,1.27,-3.578,2.92,2.54,384,(c,w,h)=>{
    c.fillStyle='#0b1421';c.fillRect(0,0,w,h);
    glow(c,w*.5,h*.54,w*.77,h*.62,'#e65d217c');
    for(let k=0;k<5;k++){
      const f=1-k*.153;
      c.strokeStyle=k<3?'#ffbf73':'#ffe7be';c.lineWidth=4*f;
      c.strokeRect((1-f)*w/2,(1-f)*h/2,w*f,h*f);
    }
    c.fillStyle='#ffc475';c.fillRect(w*.36,.34*h,w*.28,h*.29);
    c.fillStyle='#18273a';c.font='italic 950 46px Arial';c.textAlign='center';c.fillText('GS',w*.5,h*.53);
  });
  for(const s of sides){
    box(gunmetal,s*1.53,1.318,-3.505,.18,2.636,.32);
    box(0xffac62,s*1.437,1.311,-3.34,.052,2.614,.054,'light');
    for(let k=0;k<6;k++){
      const z=-3.1+k*1.17;
      const blue=(s<0)===(k%2===1);
      model('playerLocker',s*2.39,0,z,1,-s*Math.PI/2,{
        accent:blue?0x315b88:0xb93e53,glowTrim:blue?0x70ddff:0xffbf7b,
      });
      panel(s*2.134,1.63,z,.626,.345,112,(c,w,h)=>{
        c.fillStyle='#fcf4e3';c.textAlign='center';c.textBaseline='middle';
        c.font='italic 900 50px Arial';c.fillText(String(1+k+(s>0?6:0)).padStart(2,'0'),w/2,h/2);
      },-s*Math.PI/2);
    }
  }
  box(gunmetal,0,2.584,-3.506,3.27,.147,.342);
  box(0xffda8b,0,2.576,-3.32,2.91,.033,.022,'light');
}

function bar({model,box,cylinder}){
  for(const h of [1.286,2.013]){
    box(0x6d3f3a,0,h,-3.48,7.48,.098,.568);
    box(0xffc674,0,h+.02,-3.195,7.49,.035,.015,'light');
    for(let k=-8;k<=8;k++){
      const c=[0x268875,0xb9682a,0x89365b,0x345793,0x1c6971][(k+8+(h>2?2:0))%5];
      const tall=1+((k+8)%3)*.121;
      model('barBottle',k*.406,h+.05,-3.39,[1,tall,1],0,{accent:c,paper:k%2?0xedd9a2:0x7cd6c2});
    }
  }
  box(0x542c32,0,.534,-1.89,7,1.055,.95);
  box(0x211c27,0,1.045,-1.89,7.25,.05,1.072);
  box(0xc98956,0,1.11,-1.89,7.3,.1,1.112);
  for(let k=-22;k<=22;k++)box(k%2?0x8e4b34:0x743c2a,k*.155,.59,-1.396,.109,.838,.071);
  for(const y of [.109,.97])box(0xffb262,0,y,-1.332,7.15,.034,.042,'light');
  box(brass,0,.193,-1.22,6.98,.044,.045,'metal');
  for(let k=-2;k<=2;k++){
    const x=k*1.36;
    box(brass,x,.19,-1.306,.039,.043,.21,'metal');
    cylinder(ink,x,1.162,-1.53,.144,.005);
    model('counterStool',x,0,-.64,1,-.28,{accent:0x865693});
  }
}

function gallery({model,box,panel,cylinder},i){
  const store=i===2;
  for(let k=-2;k<=2;k++){
    const x=1.62*k,n=2-Math.abs(k),metal=cupMetal[n],tint=store?jerseyColors[k+2]:metal.edge;
    box(gunmetal,x,1.27,-2.83,1.54,2.54,1.22);
    box(black,x,1.36,-2.202,1.455,2.266,.05);
    panel(x,1.394,-2.172,1.415,2.086,136,(c,w,h)=>{
      c.fillStyle='#0D1A29';c.fillRect(0,0,w,h);
      glow(c,w*.5,h*.25,w*.85,h*.86,htmlColor(tint)+'7a');
      for(let j=0;j<4;j++){
        c.strokeStyle='#fafbe927';c.lineWidth=2;c.strokeRect(7+j*4,9+j*4,w-14-j*8,h-18-j*8);
      }
    });
    box(tint,x,2.452,-2.062,1.396,.044,.273,'light');
    if(store){
      model('shopKit',x,1.015,-2.01,1,0,{accent:tint});
      panel(x,1.481,-1.942,.586,.482,116,(c,w,h)=>{
        c.font='italic 950 80px Arial';c.textAlign='center';c.textBaseline='middle';
        c.strokeStyle='#293045';c.lineWidth=9;c.fillStyle='#fffbf2';
        c.strokeText(['23','10','07','11','30'][k+2],w*.47,h*.54);
        c.fillText(['23','10','07','11','30'][k+2],w*.47,h*.54);
      });
      box(tint,x,.41,-2.094,.86,.036,.141,'light');
    }else{
      const y=1.26-Math.abs(k)*.19;
      box(ink,x,y/2,-1.42,1.141,y,1.031);
      for(const s of sides)box(gunmetal,x+s*.533,y/2,-.898,.055,y,.034);
      box(black,x,y-.075,-1.42,1.206,.15,1.117);
      box(tint,x,y-.054,-1.42,1.216,.038,1.126,'light');
      box(metal.metal,x,.086,-1.42,1.18,.05,1.065,'metal');
      model('championCup',x,y,-1.42,.87+n*.07,0,metal,'metal');
      panel(x,y*.493,-.893,.746,.306,114,(c,w,h)=>{
        c.fillStyle=htmlColor(tint);c.font='italic 950 41px Arial';c.textAlign='center';
        c.textBaseline='middle';c.fillText(['III','II','I'][n],w*.5,h*.542);
      });
    }
  }
  if(store)for(const s of sides){
    box(gunmetal,s*3,.393,.64,1.87,.785,1.23);
    box(black,s*3,.81,.64,1.92,.061,1.27);
    box(0x70efcf,s*3,.729,1.266,1.77,.026,.02,'light');
    box(ink,s*3,.379,1.259,1.706,.47,.054);
    for(const d of sides){
      const x=s*3+.46*d;
      cylinder(ink,x,.884,.64,.394,.087);
      cylinder(0x5aecd5,x,.907,.64,.401,.023,'light');
      cylinder(gunmetal,x,.944,.64,.364,.03);
    }
  }
}

function lounge({model,box,panel,cylinder}){
  box(black,0,1.58,-3.68,5.35,2.13,.14);
  panel(0,1.58,-3.59,5.15,1.947,808,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,'#6b3d46');g.addColorStop(1,'#221b31');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    glow(c,w*.46,h*.1,w*.67,h*1.02,'#f7a34451');
    c.lineWidth=2;c.strokeStyle='#edac6a83';
    for(let j=0;j<12;j++){
      c.beginPath();c.moveTo(-30+19*j,0);c.lineTo(-180+19*j,h*.5);c.lineTo(-30+19*j,h);
      c.moveTo(w+30-19*j,0);c.lineTo(w+180-19*j,h*.5);c.lineTo(w+30-19*j,h);c.stroke();
    }
    c.fillStyle='#f7ce95';c.textAlign='center';c.textBaseline='middle';c.font='italic 900 132px Georgia';
    c.fillText('VIP',w*.5,h*.397);
    c.font='bold 28px Arial';c.fillText('G R A N D S T A N D',w*.5,h*.75);
    c.strokeStyle='#e2aa76';c.strokeRect(11,11,w-22,h-22);
  });
  for(const s of sides){
    for(const z of [-.96,.06,1.08])model('clubSofa',s*3.1,0,z,1,-s*Math.PI/2);
    for(const d of sides){
      box(0x922c4b,s*3.11,.487,.06+d*1.476,1.231,.756,.19);
      box(0xd87067,s*3.11,.883,.06+d*1.476,1.219,.048,.192);
    }
    for(let k=0;k<6;k++)box(k%2?0x976243:0x5c3835,s*(2.786+k*.273),1.29,-3.775,.161,2.568,.137);
    box(0xffcb89,s*2.737,1.56,-3.586,.021,2.198,.068,'light');
    cylinder(ink,s*.92,.535,0,.152,.006);
    cylinder(brass,s*3.66,3.006,-3.16,.03,1.57,'metal');
    cylinder(brass,s*3.66,2.335,-3.16,.27,.128,'metal');
    cylinder(0xffdab2,s*3.66,2.106,-3.16,.254,.331,'light');
    cylinder(brass,s*3.66,1.914,-3.16,.266,.053,'metal');
  }
  model('clubTable',0,0,0);
}

function streetCourt({model,box,line,ring}){
  // Same fixtures as the 2v2 court, scaled to the training room.
  model('basketFrame',0,0,-3.93,[1.12,.676,.5]);
  box(0xc8dfef,0,2.23,-3.083,2.004,.695,.032);
  const z=-2.67;
  ring(0xed5021,0,1.98,z,.41,.036);
  box(0xc35023,0,1.983,-3.077,.2,.069,.231);
  const knot=(a,l)=>{
    const r=.39-.145*l/4;
    return [r*Math.cos(a),1.966-l*.128,z+r*Math.sin(a)];
  };
  for(let k=0;k<14;k++)for(let j=0;j<4;j++){
    const a=(k+(j%2)*.5)*Math.PI/7;
    for(const s of sides)line(0xfff5dc,knot(a,j),knot(a+s*Math.PI/14,j+1));
  }
  model('hoopsBall',1.92,.26,.72,.26,[-.2,.35,.43]);
}

function pitch({model,line}){
  model('goalPost',0,0,-2.86,[1.032,1.015,.711]);
  function knot(u,t){
    return [(u-.5)*5.16,2.39*t,-3.71+.256*t+.07*Math.sin(Math.PI*t)];
  }
  for(let j=0;j<=26;j++){
    const u=j/26;
    for(let k=0;k<12;k++)line(0xbedcd8,knot(u,k/12),knot(u,(k+1)/12));
    line(0xbedcd8,knot(u,1),[(u-.5)*5.16,2.39,-2.86]);
  }
  for(let j=0;j<=12;j++){
    const t=j/12;
    line(0xf2fffd,knot(0,t),knot(1,t));
    for(const s of sides)line(0xD7E6EB,knot(s>0?1:0,t),[2.58*s,2.39*t,-2.86]);
  }
  for(let j=1;j<4;j++)for(const s of sides){
    const bottom=knot(s>0?1:0,0),top=knot(s>0?1:0,1);
    line(0xf2fffd,[bottom[0],0,-2.86-.85*j/4],[top[0],2.39,-2.86-.594*j/4]);
    if(s===1)line(0xf2fffd,[-2.58,2.39,-2.86-.594*j/4],[2.58,2.39,-2.86-.594*j/4]);
  }
  model('matchBall',-.86,.27,.54,.27,[.38,-.22,.49]);
}

function esports({model,box,panel}){
  for(const s of sides){
    const x=s*2.53,side=s<0?0x49e6d5:0xe882eb;
    box(black,x,.525,-2.28,3.5,1.049,1.11);
    box(gunmetal,x,1.021,-2.28,3.542,.067,1.151);
    box(side,x,.956,-1.711,3.445,.036,.035,'light');
    for(const d of sides){
      const a=x+.81*d;
      box(gunmetal,a,1.335,-2.53,.096,.567,.09);
      box(black,a,1.065,-2.485,.613,.051,.328);
      box(black,a,1.814,-2.547,1.45,.847,.106);
      panel(a,1.813,-2.48,1.37,.76,236,(c,w,h)=>{
        const accent=htmlColor(side);
        c.fillStyle='#111a30';c.fillRect(0,0,w,h);glow(c,w*.74,h*.46,w*.93,h,accent+'78');
        c.fillStyle=accent;c.fillRect(10,12,65,4);c.fillRect(10,h-19,36,5);c.fillRect(54,h-19,30,5);
        c.font='italic 900 74px Arial';c.fillText('0'+(s<0?(d<0?1:2):(d<0?3:4)),12,h*.69);
        c.fillStyle='white';c.font='italic 900 26px Arial';c.fillText('READY',128,h*.643);
        c.strokeStyle='#ffffff66';c.lineWidth=2;c.strokeRect(3,4,w-6,h-8);
      });
      box(ink,a,1.077,-1.971,.881,.044,.28);
      for(let j=0;j<4;j++)box(side,a,1.104,-2.058+.061*j,.828,.013,.024,'light');
      box(0x637298,a+.538,1.081,-1.983,.139,.064,.214);
      model('simSeat',a,0,-.91,1,Math.PI,{accent:side,glowTrim:side});
    }
  }
}

function studio({model,box,panel}){
  box(gunmetal,0,1.37,-2.08,6.81,2.74,.16);
  panel(0,1.37,-1.981,6.764,2.692,1008,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,w,h);g.addColorStop(0,'#183e62');g.addColorStop(1,'#8f3e49');
    c.fillStyle=g;c.fillRect(0,0,w,h);
    glow(c,w*.5,h*.82,w*.58,h,'#FFAA5268');
    c.save();c.translate(w/2,h*1.19);
    for(let j=0;j<26;j++){
      c.rotate(Math.PI/26);c.beginPath();c.moveTo(0,0);c.lineTo(-w*.98,0);c.lineTo(-w*.98,-w*.049);
      c.fillStyle='#fcdc9614';c.fill();
    }
    c.restore();
    c.strokeStyle='#efc67d';c.lineWidth=3;c.strokeRect(15,16,w-30,h-32);
    c.fillStyle='#ffeabe';c.font='italic 950 68px Arial';c.textAlign='center';
    c.fillText('GRANDSTAND',w*.5,h*.26);
    for(const s of sides)for(let j=0;j<3;j++){
      const x=w*.5+s*(w*.262+j*28),y=h*.216;
      c.fillStyle=['#ffbe65','#63ead1','#fffbf5'][j];c.beginPath();
      for(let k=0;k<8;k++){
        const a=k*Math.PI/4,r=k%2===0?17:6;
        c.lineTo(x+r*Math.cos(a),y+r*Math.sin(a));
      }
      c.fill();
    }
  });
  for(const s of sides)model('softbox',s*3.82,0,-.57,1,-s*.892);
}

const glassGeo=mergeGeometries([
  new T.CylinderGeometry(.098,.098,.27,16).translate(0,.135,0),
  new T.TorusGeometry(.069,.015,6,16).translate(.1,.137,0),
]);
const tube=new T.CylinderGeometry(1,1,1,16);
const glassMat=new T.MeshStandardMaterial({color:0xffefd8,transparent:true,opacity:.3,depthWrite:false});
const amberMat=new T.MeshStandardMaterial({color:0xffb536}),foamMat=new T.MeshStandardMaterial({color:0xfff3cf});

// Occupancy and picking live in room coordinates, independent of mesh detail.
export function interior(i,title){
  const root=new T.Group(),walls=[],seats=[],drinks=[],hits=[],displays=[];
  const block=(x,z,w,d)=>walls.push([x,z,w/2+.32,d/2+.32]);
  const hit=(type,x,y,z,w,h,d,data)=>hits.push({type,data,bounds:new T.Box3(
    new T.Vector3(x-w/2,y-h/2,z-d/2),new T.Vector3(x+w/2,y+h/2,z+d/2))});
  function seat(x,y,z,yaw,ax,az){
    const place={x,y,z,yaw,approach:{x:ax,z:az},number:seats.length+1};
    seats.push(place);hit('sit',x,y,z,.9,.62,.86,place);
    return place;
  }
  function drink(x,y,z,place){
    const cup=new T.Group(),base=new T.Vector3(x,y,z);
    const liquid=new T.Mesh(tube,amberMat),foam=new T.Mesh(tube,foamMat);
    cup.add(new T.Mesh(glassGeo,glassMat),liquid,foam);cup.position.copy(base);
    const mug={cup,base,place,left:3,fill(count){
      this.left=count;
      const level=.074*count;
      liquid.visible=foam.visible=!!count;
      liquid.scale.set(.093,level,.093);liquid.position.y=.012+level/2;
      foam.position.y=.024+level;foam.scale.set(.098,.033,.098);
    }};
    mug.fill(3);drinks.push(mug);place.mug=mug;root.add(cup);
    hit('drink',x,y+.16,z,.48,.48,.48,mug);
  }
  const set=setBuilder(root);
  floorSurface(root,9.6,8,i===5||i===6?864:624,c=>roomFloor(c,i));
  shell(set,i,title);
  for(const s of sides)block(s*4.1,2.94,.68,.48);
  if(i===0){
    tunnel(set);hit('main',0,1.3,-3.52,3,2.6,.32);block(0,-3.65,3.26,.6);
    for(const s of sides){
      for(let j=0;j<6;j++)hit('dress',s*2.39,1.23,-3.1+j*1.17,.42,2.46,.98);
      block(s*3.45,0,2.86,8);
    }
  }else if(i===1){
    bar(set);block(0,-2.65,7.3,2.7);
    for(let j=-2;j<=2;j++){
      const x=1.36*j;
      drink(x,1.16,-1.53,seat(x,.785,-.64,-.28,x,.22));
      block(x,-.64,.66,.66);
    }
  }else if(i===2||i===3){
    gallery(set,i);
    for(let k=-2;k<=2;k++)hit(i===2?'dress':'trophy',k*1.62,1.35,i===2?-2:-1.42,1.38,2.5,i===2?.32:1.02,k+3);
    block(0,-2.36,8,i===2?1.27:3.16);
    if(i===2)for(const s of sides){
      block(s*3,.64,1.87,1.23);
      for(const d of sides){
        const id=(s<0?['duck','bunny']:['ufo','frog'])[d===1?1:0];
        const item=charm(id);
        item.position.set(s*3+.46*d,.96,.64);item.scale.setScalar(2.12);
        item.rotation.y=-s*.29;set.sample(item);displays.push({id,item});
      }
    }
  }else if(i===4){
    lounge(set);hit('main',0,1.58,-3.68,5.35,2.13,.15);
    for(const s of sides){
      for(const z of [-.96,.06,1.08]){
        const place=seat(s*2.59,.65,z,-s*1.49,s*1.81,z);
        hit('sit',s*3.3,.61,z,.92,1.12,.98,place);
        if(z===.06)drink(s*.92,.53,0,place);
      }
      for(const place of seats.slice(-3))place.mug=drinks.at(-1);
      block(s*3.08,.06,1.61,3.17);
    }
    block(0,0,2.76,1.27);
  }else if(i===5){
    streetCourt(set);hit('main',1.92,.26,.72,.85,.85,.85);hit('main',0,2.06,-3.05,2.1,1.65,1.56);
    block(0,-3.12,2.08,1.28);block(1.92,.72,.5,.5);
  }else if(i===6){
    pitch(set);hit('main',-.86,.27,.54,.85,.85,.85);hit('main',0,1.21,-2.86,5.36,2.45,.31);
    block(0,-3.29,5.32,1.04);block(-.86,.54,.54,.54);
  }else if(i===7){
    esports(set);
    for(const s of sides){
      const x=s*2.53;block(x,-2.35,3.52,1.24);
      for(const d of sides){
        const a=x+.81*d;block(a,-.91,.85,.93);
        const place=seat(a,.69,-1.12,Math.PI,a-d*.81,-.91);
        hit('sit',a,.92,-.57,.82,.77,.19,place);hit('main',a,1.76,-2.5,1.44,1,.4);
      }
    }
  }else{
    studio(set);block(0,-2.73,6.96,1.86);
    for(const s of sides)block(s*3.82,-.57,.4,.4);
    hit('main',.86,.61,.05,.82,1.28,.82);block(.86,.05,.54,.56);
  }
  set.finish();
  return {root,displays,seats,drinks,hits,...floorPlan(walls)};
}
