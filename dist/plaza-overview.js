// Nine small dioramas share the furniture, teams and destination palette of
// the rooms. World anchors are also the clickable sign centres on the map.
import * as T from './vendor/three.js';
import {setBuilder,floorSurface,accents,htmlColor,sides} from './plaza-set.js';
import {mapFloor} from './plaza-art.js';

const ink=0x0b1528,steel=0x354966,white=0xF1F3E6;
function miniature(set,i,x,z){
  const {box,model,ring,cylinder,line}=set;
  const hue=accents[i];
  const deck=[0x6d2d37,0x633c47,0x182d42,0x252b43,0x622f42,0xbb7949,0x237553,0x232d49,0x4a3b57][i];
  model('plazaPodium',x,0,z,[1,1,.933],0,{accent:hue,glowTrim:hue,deck});
  if(i<5||i===7||i===8){
    box(i===4?0x4f313d:steel,x,.553,z-.684,2.856,.882,.203);
    box(hue,x,1.016,z-.65,2.943,.065,.32,'light');
    for(const s of sides)box(hue,x+s*1.351,.548,z-.503,.036,.864,.038,'light');
  }
  if(i===0){
    box(ink,x,.545,z-.55,1.41,.863,.098);
    for(const s of sides){
      model('playerLocker',x+s*1.052,.123,z-.344,.424,-s*.28,{accent:s>0?0xbc3751:0x34749c});
      box(hue,x+s*.763,.128,z+.212,.055,.013,1.326,'light');
      for(let j=0;j<3;j++)box(white,x+s*.145,.134,z+.185+j*.219,.32,.017,.049,'light',[0,-s*.475,0]);
    }
  }else if(i===1){
    box(0x663c3b,x,.37,z-.118,2.61,.5,.456);
    box(0xe4a868,x,.626,z-.118,2.718,.092,.512);
    for(let k=-1;k<=1;k++){
      model('counterStool',x+.765*k,.122,z+.531,.51,0,{accent:hue});
      model('barBottle',x+.762*k,.673,z-.092,.912,0,{accent:[0x108a82,0x9c3a5c,0x3a67cc][k+1]});
    }
  }else if(i===2){
    for(let k=-1;k<=1;k++){
      const accent=[0xf15b43,0x33cfb3,0xffb53a][k+1];
      box(ink,x+.821*k,.538,z-.425,.781,.784,.156);
      model('shopKit',x+.821*k,.236,z+.269,.612,[-.512,0,0],{accent});
      box(accent,x+.821*k,.135,z+.537,.68,.029,.109,'light');
    }
  }else if(i===3){
    for(let k=-1;k<=1;k++){
      const height=k===0?.322:.137;
      box(ink,x+k*.849,.12+height/2,z+.213,.779,height,.674);
      const paint=k===0?{}:{metal:0xd6e3fc,edge:0xffffff,inside:0x7489a5};
      model('championCup',x+k*.849,.12+height,z+.215,k===0?.726:.615,0,paint);
    }
  }else if(i===4){
    box(ink,x,.66,z-.529,1.237,.582,.082);
    box(0xe2a26a,x,.673,z-.474,1.147,.486,.022,'light');
    for(const s of sides)model('clubSofa',x+s*.85,.12,z+.154,.646,-s*1.11);
    model('clubTable',x,.121,z+.264,[.26,.575,.568]);
  }else if(i===5){
    box(ink,x,.494,z-.497,.135,.757,.133);
    box(white,x,.716,z-.373,1.223,.553,.074);
    box(0xf56632,x,.673,z-.329,.444,.285,.033);
    box(white,x,.672,z-.301,.366,.216,.031);
    ring(0xff4f28,x,.608,z-.041,.263,.04);
    for(const s of sides)box(white,x+s*.673,.135,z-.04,.042,.022,1.58,'light');
    box(white,x,.136,z+.745,1.375,.021,.043,'light');
    model('mapBasket',x+.827,.322,z+.297,.192,[-.325,.18,.62]);
  }else if(i===6){
    model('goalPost',x,.123,z-.303,[.382,.316,.249]);
    for(let k=-4;k<=4;k++)line(white,[x+.184*k,.141,z-.596],[x+.184*k,.864,z-.527]);
    for(let l=1;l<=3;l++)line(white,[x-.954,.12+.182*l,z-.562],[x+.954,.12+.182*l,z-.562]);
    box(white,x,.134,z+.19,2.536,.023,.034,'light');
    for(const s of sides)box(white,x+1.252*s,.135,z-.296,.034,.021,.976,'light');
    model('mapSoccer',x,.336,z+.435,.224,[.38,-.22,.49]);
  }else if(i===7){
    box(steel,x,.48,z-.196,2.77,.125,.504);
    for(let k=-1;k<=1;k++){
      const accent=k===0?0xdf7df7:0x4fedd5;
      box(ink,x+k*.86,.779,z-.285,.81,.573,.127);
      box(accent,x+k*.86,.814,z-.205,.705,.356,.053,'light');
      box(accent,x+k*.86,.13,z+.433,.54,.014,.338,'light');
      model('simSeat',x+k*.86,.12,z+.483,.463,Math.PI,{accent,glowTrim:accent});
    }
  }else{
    for(const s of sides){
      model('softbox',x+s*1.252,.12,z+.128,.384,-s*.507);
      for(let j=0;j<3;j++)box(j%2?0x65dfdc:hue,x+s*(.78+.135*j),.557,z-.564,.071,.764,.076,'light',[0,0,-s*.223]);
    }
  }
}

export function buildOverview(overview,spots,locations){
  floorSurface(overview,13.2,13.6,848,c=>mapFloor(c,spots),-.024);
  const set=setBuilder(overview);
  const signs=spots.map(([x,z],i)=>{
    miniature(set,i,x,z);
    const position=new T.Vector3(x,1.566,z-.56);
    set.panel(position.x,position.y,position.z,3.27,.624,328,(c,w,h)=>{
      const hue=htmlColor(accents[i]);
      c.fillStyle='#0c1526';c.beginPath();c.roundRect(2,2,w-4,h-4,12);c.fill();
      c.lineWidth=2;c.strokeStyle=hue+'89';c.stroke();
      c.fillStyle=hue;c.beginPath();c.roundRect(9,9,54,h-18,7);c.fill();
      c.textAlign='center';c.textBaseline='middle';c.fillStyle='#0a1424';c.font='italic 950 33px Arial';
      c.fillText(String(i+1).padStart(2,'0'),35,h*.53);
      c.fillStyle='#f8fbff';c.font='bold 42px system-ui';c.fillText(locations[i],192,h*.51,238);
    },[-Math.atan2(16,11),0,0]);
    return position;
  });
  set.finish(true);
  const frame=new T.Group(),trim=setBuilder(frame);
  for(const x of sides)for(const z of sides){
    trim.box(0xffdf8d,x*1.611,.125,z*.791,.061,.071,.418,'light');
    trim.box(0xffdf8d,x*1.419,.125,z*.973,.448,.071,.063,'light');
  }
  trim.finish();overview.add(frame);
  return {signs,frame};
}

// Project each sign and the front edge of its model only once. The orthographic
// camera is fixed and pointer coordinates are fractions of the CSS canvas size.
export function overviewPicker(signs,spots,cam){
  const targets=signs.map((anchor,i)=>{
    const [x,z]=spots[i];
    const center=anchor.clone().project(cam);
    const edge=new T.Vector3(x+1.71,0,z+.985).project(cam);
    return {
      u:(1+center.x)/2,half:(edge.x-center.x)/2,
      top:(1-center.y)/2-(z<0?.066:.032),bottom:(1-edge.y)/2
    };
  });
  return (u,v)=>targets.findIndex(t=>Math.abs(u-t.u)<=t.half&&v>=t.top&&v<=t.bottom);
}
