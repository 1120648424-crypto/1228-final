import {VENUE_THEMES} from './venue-themes.mjs';
import {seatsForRoom} from './venue-layout.mjs';

const el=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
export function clockText(seconds){
  const n=Math.max(0,Math.floor(seconds||0));
  if(!Number.isFinite(n))return '--:--';
  return (n>=3600?Math.floor(n/3600)+':':'')+pad(Math.floor(n/60)%60)+':'+pad(n%60);
}

// Only a local lookup key and timestamps are saved, never the film or its path.
export function shelf(source){
  if(!source)return null;
  if(source.kind==='stand')return 'stand.moments.v1.reel';
  const f=source.file;
  let key=2166136261;
  for(const ch of [f.name,f.lastModified,f.size].join('/'))key=Math.imul(key^ch.charCodeAt(0),16777619);
  return 'stand.moments.v1.'+(key>>>0).toString(36);
}
// File choosers give us a new File object on every pick. Keep only a short,
// origin-scoped list of opaque keys with positions. Never resume a group film.
const positionsKey='stand.positions.v1';
let saved=[];
function positions(){
  try{
    const value=JSON.parse(localStorage.getItem(positionsKey)||'[]');
    if(Array.isArray(value))saved=value.filter(e=>Array.isArray(e)&&typeof e[0]==='string'&&Number.isFinite(e[1])&&Number.isFinite(e[2])).slice(0,60);
  }catch{}
  return saved;
}
export function savedPosition(source,duration){
  if(source?.kind!=='file'||source.localCopy||!Number.isFinite(duration))return 0;
  const key=shelf(source),entry=positions().find(e=>e[0]===key);
  if(!entry||Math.abs(entry[2]-duration)>.2||entry[1]<4||entry[1]>duration-3)return 0;
  return entry[1];
}
export function savePosition(source,offset,duration){
  if(source?.kind!=='file'||source.localCopy||!Number.isFinite(offset)||!Number.isFinite(duration)||duration<=0)return;
  const key=shelf(source);
  saved=positions().filter(e=>e[0]!==key).slice(0,59);
  if(offset>=4&&offset<=duration-3)saved.unshift([key,Math.round(offset*100)/100,duration]);
  try{localStorage.setItem(positionsKey,JSON.stringify(saved));}catch{}
}
const memory=new Map();
export function initCollection({current,locked,seek,view,notify}){
  const dialog=el('momentPanel');
  let node,key,stamps=[];
  function read(){
    const session=current();
    if(node===session?.node)return;
    node=session?.node;key=shelf(session?.source);
    let data=[];
    try{data=memory.get(key)||JSON.parse(localStorage.getItem(key)||'[]');}catch{}
    stamps=Array.isArray(data)?data.filter(t=>Number.isFinite(t)&&t>=0).slice(0,48):[];
  }
  function persist(){
    if(!key)return;
    memory.set(key,stamps.slice());
    if(memory.size>60)memory.delete(memory.keys().next().value);
    try{
      const index='stand.collections';
      const entries=JSON.parse(localStorage.getItem(index)||'[]');
      const keys=[key,...(Array.isArray(entries)?entries:[]).filter(k=>typeof k==='string'&&k.startsWith('stand.moments.v1.')&&k!==key)];
      for(const old of keys.splice(60))localStorage.removeItem(old);
      localStorage.setItem(index,JSON.stringify(keys));
      localStorage.setItem(key,JSON.stringify(stamps));
    }catch{notify('浏览器未开放存储，本次关闭前仍可回看。');}
  }
  el('saveMoment').onclick=()=>{
    read();
    if(!node||!Number.isFinite(node.duration))return notify('等待画面加载完成。');
    const t=Math.floor(node.currentTime*10)/10;
    if(stamps.some(other=>Math.abs(t-other)<.5))return notify('这一刻已经记下了。');
    if(stamps.length>=48)return notify('这段视频已存了 48 个时刻，可以先在「我的看台」中整理。');
    stamps.push(t);stamps.sort((a,b)=>a-b);
    notify('已记下 '+clockText(t)+' · 在「我的看台」回看');
    persist();
  };
  function render(){
    read();
    const list=el('momentList');
    list.replaceChildren();
    el('momentHint').textContent=!node?'播放内置回放或本地视频时，可以保存精彩时刻。':
      !stamps.length?'点播放器上的书签，把喜欢的瞬间留在这里。':
      (locked()?'同看期间由房主控制进度。':'选择时间，从这一刻前两秒开始回放。')+
      (node.dataset.film==='file'?'下次打开同一文件可找回书签。':'');
    for(const t of stamps){
      const card=document.createElement('div'),jump=document.createElement('button'),del=document.createElement('button');
      jump.textContent='▶  '+clockText(t);
      jump.disabled=locked();
      jump.onclick=()=>{
        if(node!==current()?.node||locked())return render();
        dialog.close();seek(Math.max(0,t-2));node.play().catch(()=>notify('点播放继续。'));
      };
      del.textContent='×';del.setAttribute('aria-label','移除 '+clockText(t));
      del.onclick=()=>{stamps=stamps.filter(s=>s!==t);persist();render();};
      card.append(jump,del);list.append(card);
    }
  }
  function open(){
    render();
    ticket(el('seatTicket'),view());
    if(!dialog.open)dialog.showModal();
  }
  el('openMoments').onclick=el('myStand').onclick=open;
  el('saveTicket').onclick=()=>{
    const a=document.createElement('a');
    a.href=el('seatTicket').toDataURL('image/png');
    a.download='看台纪念票-'+(view().seat||'看台')+'.png';
    document.body.append(a);a.click();a.remove();
  };
  return {open,refresh(){if(dialog.open)open();}};
}

function ticket(canvas,{theme,capacity,seat,name,admitted}){
  const w=1440,h=548;
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  const colors={football:['#133736','#82e3b5'],basketball:['#45281c','#ffb679'],esports:['#26315b','#b9caff']};
  const [night,accent]=colors[theme]||colors.esports,amber='#ffb46e';
  const draw=(v,x,y,size,weight,color,align='left',max=820)=>{
    ctx.textAlign=align;ctx.fillStyle=color;
    ctx.font=weight+' '+size+'px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
    ctx.fillText(v,x,y,max);
  };
  const rect=(x,y,w,h,r,c)=>{ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fill();};
  const g=ctx.createLinearGradient(0,0,w,h);
  g.addColorStop(0,'#0a101c');g.addColorStop(.72,night);g.addColorStop(1,'#111927');
  rect(0,0,w,h,36,g);
  ctx.save();ctx.beginPath();ctx.roundRect(0,0,w,h,36);ctx.clip();
  for(let i=0;i<17;i++){
    ctx.strokeStyle='rgba(243,249,255,.08)';ctx.lineWidth=3;
    ctx.beginPath();ctx.ellipse(520,620,640+i*30,182+i*15,-.15,Math.PI,Math.PI*2);ctx.stroke();
  }
  ctx.restore();
  const mark=[35,38,40,38,35];
  mark.forEach((n,i)=>rect(66+12*i,51+5*(2-Math.abs(2-i)),9,n,2,amber));
  draw('看台   /   GRANDSTAND',146,92,35,770,'#f7f9fc');
  draw('观赛纪念票',65,225,88,840,'#fff');
  draw((VENUE_THEMES[theme]||'电竞')+'厅   ·   '+capacity+' 座',68,289,38,680,accent);
  const info=new Date(admitted||Date.now());
  const date=info.getFullYear()+'.'+pad(info.getMonth()+1)+'.'+pad(info.getDate())+'   '+pad(info.getHours())+':'+pad(info.getMinutes());
  draw('入座人    '+(name||'看台观众'),68,425,32,700,'#fff','left',740);
  draw('入场    '+date,68,482,30,510,'#c7d3e8');
  ctx.save();ctx.setLineDash([7,12]);ctx.strokeStyle='#ffffff52';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(878,28);ctx.lineTo(878,520);ctx.stroke();ctx.restore();
  draw('S E A T   /   席 位',1158,94,27,650,accent,'center');
  draw(seat||'看台',1157,234,127,860,'#fff','center',430);
  rect(993,292,330,7,4,accent);
  const seats=seatsForRoom(capacity);
  for(const s of seats){
    const col=s.column-3.5, x=1158+col*70+Math.sign(col)*24, y=338+(s.row-1)*46;
    rect(x-25,y-10,50,27,7,s.label===seat?amber:'#ffffff50');
  }
}
