// Paint illumination and furnishing contact into the room floor in metres.
// No shadow maps or texture uploads during walking / seating animations.
import {accents,htmlColor,sides} from './plaza-set.js';

const TAU=Math.PI*2;
const randomSeed=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);

export function glow(c,x,y,rx,ry,color){
  c.save();c.translate(x,y);c.scale(rx,ry);
  const g=c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
  c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
}
function shadow(c,x,z,w,d){
  glow(c,x+.05,z-.035,w*1.02,d*.98,'#010714cc');
  glow(c,x,z,w*.63,d*.65,'#000411ea');
}
function line(c,color,size,points,closed=false){
  c.strokeStyle=color;c.lineWidth=size;c.beginPath();c.moveTo(...points[0]);
  for(const p of points.slice(1))c.lineTo(...p);
  if(closed)c.closePath();c.stroke();
}
function halo(c,x,y,r,color,width,a=0,b=TAU){
  c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.arc(x,y,r,a,b);c.stroke();
}
function wood(c,sport,random){
  const plank=sport?.225:.305;
  const samples=sport?['#CA8D56','#D8A768','#D4975B','#D99E5E','#E6AF72']:
    ['#603F3D','#754947','#5C3E3D','#7D5351','#583B3A'];
  c.fillStyle=sport?'#996444':'#241E25';c.fillRect(-4.8,-4,9.6,8);
  for(let x=-4.8;x<4.8;x+=plank){
    for(let z=-4-random()*2;z<4;z+=2.6){
      c.fillStyle=samples[Math.floor(random()*samples.length)];
      c.fillRect(x,z,plank-.012,2.585);
      for(let i=0;i<16;i++){
        c.fillStyle=i%2?'#ffedb615':'#28160f12';
        c.fillRect(x+random()*plank,z+random()*2.1,.008+random()*.008,.12+random()*.46);
      }
    }
  }
  const finish=c.createLinearGradient(-4.8,-4,4.8,4);
  for(let j=0;j<=8;j++)finish.addColorStop(j/8,j%2?'#fbe7b90e':'#2615141c');
  c.fillStyle=finish;c.fillRect(-4.8,-4,9.6,8);
}
function basketball(c){
  c.fillStyle='#24385c';c.fillRect(-1.57,-3.49,3.14,2.938);
  c.fillStyle='#233657';c.fillRect(-4.8,-4,9.6,.52);
  for(const s of sides){
    c.fillRect(s*4.19,-4,s*.62,8);
    c.fillStyle='#ed6939';c.fillRect(s*4.12,-4,s*.094,8);c.fillStyle='#233657';
  }
  const lineInk='#fff6e3';
  line(c,lineInk,.055,[[-4.09,4],[-4.09,-3.46],[4.09,-3.46],[4.09,4]]);
  line(c,lineInk,.052,[[-1.57,-3.45],[-1.57,-.552],[1.57,-.552],[1.57,-3.45]]);
  halo(c,0,-.552,1.57,lineInk,.048,0,Math.PI);
  for(let i=0;i<12;i++)halo(c,0,-.552,1.57,lineInk,.043,Math.PI+i*Math.PI/12,Math.PI+(i+.59)*Math.PI/12);
  for(const s of sides){
    for(let i=0;i<4;i++)c.fillRect(s*1.57,-1.021-i*.509,s*(i===3?.28:.16),.055);
    c.fillRect(s*3.7,-3.47,.047,1.2);
  }
  halo(c,0,-2.27,3.72,lineInk,.067,0,Math.PI);
  halo(c,0,-2.27,.9,lineInk,.045,0,Math.PI);
  shadow(c,0,-3.58,1.52,1.18);shadow(c,1.92,.72,.56,.455);
}
function turf(c,random){
  const lines='#f1fff4';
  for(let i=0;i<10;i++){
    c.fillStyle=i%2?'#2C8D63':'#257A53';c.fillRect(-4.8,-4+i*.8,9.6,.808);
  }
  glow(c,-.8,-.23,6.32,4.6,'#C3FD7443');
  for(let i=0;i<17000;i++){
    c.fillStyle=i%2?'#113C3C43':'#CEFBAE35';
    c.fillRect(-4.8+9.6*random(),-4+8*random(),.012+random()*.018,.023+random()*.049);
  }
  line(c,lines,.056,[[-4.5,4],[-4.5,-2.86],[4.5,-2.86],[4.5,4]]);
  line(c,lines,.057,[[-3.39,-2.86],[-3.39,.79],[3.39,.79],[3.39,-2.86]]);
  line(c,lines,.047,[[-2.84,-2.86],[-2.84,-1.48],[2.84,-1.48],[2.84,-2.86]]);
  halo(c,0,-.26,2.15,lines,.052,.52,Math.PI-.52);
  halo(c,0,-.26,.038,lines,.076);
  glow(c,0,-2.7,3.87,1.13,'#05243885');
  shadow(c,-.86,.54,.54,.44);
}
function tile(c,i,random){
  const colors={0:'#293446',2:'#283B4D',3:'#26313F',7:'#253451',8:'#2D354B'};
  c.fillStyle=colors[i];c.fillRect(-4.8,-4,9.6,8);
  for(let x=-4.8;x<4.79;x+=1.2)for(let z=-4;z<3.99;z++){
    c.fillStyle=random()>.5?'#ffffff07':'#0309180a';c.fillRect(x,z,1.2,1);
    c.strokeStyle='#0B112576';c.lineWidth=.016;c.strokeRect(x,z,1.2,1);
    c.fillStyle='#ADB6DB30';c.fillRect(x+.019,z+.023,1.154,.008);
  }
  for(let i=0;i<5100;i++){
    c.fillStyle=i%2?'#0b153219':'#cfebff12';
    c.fillRect(random()*9.6-4.8,random()*8-4,.011,.017);
  }
}
export function roomFloor(c,i){
  const random=randomSeed(31+i),edge=htmlColor(accents[i]);
  if(i===6)turf(c,random);
  else if([1,4,5].includes(i)){
    wood(c,i===5,random);
    if(i===5)basketball(c);
  }else tile(c,i,random);
  if(i===0){
    c.fillStyle='#932D3B';c.fillRect(-1.47,-4,2.94,8);
    for(const s of sides){
      c.fillStyle='#DB4E4875';c.fillRect(1.292*s,-4,.19*s,8);
      c.fillStyle='#fcbb75';c.fillRect(1.47*s,-4,.044*s,8);
      for(let j=0;j<6;j++){
        const z=-3.1+j*1.17;
        shadow(c,2.39*s,z,.97,1.07);glow(c,1.56*s,z,.27,.27,'#FF943895');
        c.fillStyle='#ffddae';c.fillRect(1.49*s,z-.073,.16*s,.141);
      }
    }
    for(const z of [-2.44,-2.12,-1.8,3.5,3.84])line(c,'#FFB47F',.08,[[-.38,z],[0,z-.17],[.38,z]]);
    glow(c,0,-3.62,1.9,2.6,'#FFB04A72');
  }else if(i===1){
    for(const s of sides)glow(c,s*4.12,-1.28,1.62,3.53,'#A46AFF73');
    c.fillStyle='#0E132C68';c.fillRect(-3.76,-1.5,7.52,2.057);
    c.strokeStyle='#efbd817c';c.lineWidth=.027;c.strokeRect(-3.7,-1.452,7.4,1.953);
    glow(c,0,-1.426,6.12,1.93,'#FF902FD9');
    for(let j=-2;j<=2;j++)shadow(c,1.36*j,-.64,.91,.93);
  }else if(i===2){
    glow(c,0,-2.29,7.78,2.23,'#4AFFCE6E');
    for(const s of sides){
      shadow(c,s*3,.64,2.61,1.73);glow(c,s*3,1.21,1.82,.79,'#3FFFD879');
      line(c,'#8CFFE1B3',.027,[[4.39*s,2],[2.14*s,2],[1.55*s,1.34],[1.55*s,-.8],[2*s,-1.29],[4.56*s,-1.29]]);
    }
  }else if(i===3){
    c.strokeStyle='#DDA457AD';c.lineWidth=.027;c.strokeRect(-3.95,-.34,7.9,3.84);
    halo(c,0,1.42,1.485,'#ebc58773',.021);halo(c,0,1.42,1.392,'#ebc58773',.044);
    for(let k=-2;k<=2;k++){
      shadow(c,k*1.62,-1.23,1.48,1.47);
      glow(c,k*1.62,-.891,1.26,1.68,'#FFC6515A');
    }
    for(let j=0;j<20;j++){
      const a=j*TAU/20;
      line(c,'#EBBC767A',.023,[[Math.cos(a)*1.13,1.42+Math.sin(a)*1.13],[Math.cos(a)*1.31,1.42+Math.sin(a)*1.31]]);
    }
  }else if(i===4){
    c.fillStyle='#50273d';c.fillRect(-3.86,-1.96,7.72,4.24);
    for(const inset of [.06,.17,.41]){
      c.strokeStyle=inset===.17?'#ad684e':'#cc9972';c.lineWidth=inset===.17?.053:.013;
      c.strokeRect(inset-3.86,inset-1.96,7.72-inset*2,4.24-inset*2);
    }
    for(const s of sides){
      for(let j=-10;j<=10;j++){
        const x=j*.323,z=.16+s*1.835;
        line(c,'#D49869B5',.015,[[x-.105,z],[x,z+.077],[x+.105,z],[x,z-.077]],true);
      }
      glow(c,4*s,-2.39,1.87,2.45,'#FF952682');shadow(c,s*2.95,.06,1.86,3.61);
    }
    shadow(c,0,0,2.98,1.61);
  }else if(i===7){
    for(const s of sides){
      const glowInk=s<0?'#5B92FF':'#CD75FA';
      glow(c,s*2.53,-1.52,3.12,1.81,glowInk+'b3');
      line(c,glowInk+'a1',.031,[[s*.63,-3.95],[s*.63,.09],[s*1.28,.84],[s*3.67,.84],[s*4.57,1.87]]);
      line(c,glowInk+'66',.018,[[s*.54,-3.95],[s*.54,.13],[s*1.23,.95],[s*3.61,.95],[s*4.57,2.069]]);
      for(const d of sides)shadow(c,s*2.53+d*.81,-.91,1.11,1.14);
    }
    for(let x=-3.8;x<3.8;x+=.12)for(let z=1.5;z<3.44;z+=.12){
      c.fillStyle='#c5deff35';c.fillRect(x,z,.021,.021);
    }
  }else if(i===8){
    glow(c,0,-1.32,3.65,4.73,'#C283B47A');
    halo(c,0,0,1.982,'#FFE5A7',.039);
    halo(c,0,0,1.866,'#F5A976',.095);
    glow(c,0,0,2.26,2.26,'#ffa2616c');
    shadow(c,.86,.05,1.05,.66);
    for(const s of sides)shadow(c,s*3.82,-.57,.97,.82);
  }
  for(const s of sides){
    glow(c,s*4.58,0,.638,9,'#010811B3');
    glow(c,s*4.55,-.65,1.12,5.4,edge+'2f');
    shadow(c,4.1*s,2.94,.95,.68);glow(c,s*4,2.91,.88,1.04,edge+'89');
  }
  glow(c,0,-3.97,10,.75,'#050924c4');
  glow(c,0,1,4.38,4.9,'#E9EDFF13');
}

export function mapFloor(c,spots){
  c.fillStyle='#18293f';c.fillRect(-6.5,-6.8,13,13.6);
  for(let i=-26;i<26;i++){
    c.fillStyle='#bee3ff0b';c.fillRect(i*.25,-6.8,.012,13.6);c.fillRect(-6.5,i*.25,13,.012);
  }
  for(const s of sides){
    for(const edge of [-1,1]){
      c.fillStyle='#7cabc934';c.fillRect(2*s+edge*.38,-6.8,.018,13.6);
      c.fillRect(-6.5,1.5*s+edge*.33,13,.018);
    }
    for(let j=-23;j<24;j++){
      c.fillStyle='#A1C5EB57';c.fillRect(s*2,j*.27,.032,.12);c.fillRect(j*.27,s*1.5,.12,.032);
    }
  }
  for(const [i,[x,z]] of spots.entries()){
    shadow(c,x,z+.34,2.89,1.67);glow(c,x,z,2.21,1.52,htmlColor(accents[i])+'57');
  }
  glow(c,0,-6.56,9,3.1,'#010A1DDD');glow(c,0,5.92,9,1.86,'#010A1DDD');
}
