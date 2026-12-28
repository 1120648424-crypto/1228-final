import {normalizeLiveRoom} from './room-entry.mjs';

const key='stand.stations.v1',limit=12;
const names=Object.freeze({
  huya:'虎牙',bili:'哔哩哔哩',douyin:'抖音',douyu:'斗鱼',cctv:'央视',
  youtube:'YouTube',twitch:'Twitch',bvideo:'B 站视频'
});

// A pin can only be an official player ID. Discard URLs, arbitrary labels,
// query strings, credentials, direct media and malformed saved entries.
function station(kind,id){
  if(!Object.hasOwn(names,kind)||typeof id!=='string'||!/^[-\w]{1,64}$/.test(id))return;
  const normalized=normalizeLiveRoom(kind,id);
  if(!normalized)return;
  const caption=kind==='cctv'?(id==='cctv5'?'CCTV-5':'CCTV-5+'):names[kind]+' · '+normalized;
  return {kind,id:normalized,caption};
}
export function stations(load,save){
  let entries=[];
  try{
    const items=JSON.parse(load()||'[]');
    if(Array.isArray(items))for(const row of items.slice(0,limit)){
      const item=Array.isArray(row)&&station(row[0],row[1]);
      if(item&&!contains(item))entries.push(item);
    }
  }catch{}
  function contains(item){return entries.some(s=>s.kind===item.kind&&s.id===item.id);}
  function toggle(source){
    const item=station(source?.kind,source?.id);
    if(!item)return;
    const adding=!contains(item);
    if(adding&&entries.length>=limit)return '最多收藏 12 个频道，请先移除一个。';
    if(adding)entries.unshift(item);
    else entries=entries.filter(s=>s.id!==item.id||s.kind!==item.kind);
    try{save(JSON.stringify(entries.map(s=>[s.kind,s.id])));}
    catch{return adding?'本次打开期间已收藏，浏览器未允许保存。':'本次打开期间已移除。';}
    return (adding?'已收藏 · ':'已移除 · ')+item.caption;
  }
  return {toggle,contains,all:()=>entries.slice()};
}

export function bindStations({current,tune}){
  const get=id=>document.getElementById(id);
  const list=get('savedStations'),pin=get('pinStation'),status=get('pinFeedback');
  const shelf=stations(()=>localStorage.getItem(key),text=>localStorage.setItem(key,text));
  function render(){
    list.replaceChildren();
    for(const {kind,id,caption} of shelf.all()){
      const row=document.createElement('div');
      const select=document.createElement('button'),remove=document.createElement('button');
      select.type=remove.type='button';
      select.textContent=select.title=caption;
      select.onclick=()=>tune(kind,id);
      remove.className='station-remove';remove.textContent='×';
      remove.setAttribute('aria-label','移除 '+caption);
      remove.onclick=()=>{
        change({kind,id});
        (list.querySelector('button')||get('publicRoomId')).focus();
      };
      row.append(select,remove);list.append(row);
    }
    get('savedChannels').hidden=!list.childElementCount;
  }
  function update(){
    const source=current();
    const item=source&&station(source.kind,source.id);
    const pinned=!!item&&shelf.contains(item);
    pin.disabled=!item;
    pin.setAttribute('aria-pressed',String(pinned));
    pin.textContent=pinned?'★ 已收藏':'☆ 收藏频道';
    pin.title=item?(pinned?'取消收藏 ':'仅在此浏览器收藏 ')+item.caption:'填写平台和房间号后可收藏。网页与视频直链不会保存。';
    status.hidden=true;
  }
  function change(source){
    const message=shelf.toggle(source);
    if(!message)return;
    render();update();
    status.textContent=message;status.hidden=false;
  }
  pin.onclick=()=>change(current());
  render();update();
  return update;
}

