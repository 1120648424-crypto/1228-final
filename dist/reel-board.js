import {fetchReelFixtures} from './reel-fixtures.mjs';
import {programme} from './reel-programme.mjs';

async function updateCalendar(signal){
  if(location.protocol==='http:'&&document.documentElement.dataset.reelFeed==='on'){
    // The local host can also check the official publisher of a potential
    // trailer. Never send the selected sport, room details or any user text.
    const response=await fetch('./arena-reel',{method:'POST',mode:'same-origin',credentials:'omit',
      headers:{'X-Stand-Reel':'1'},redirect:'error',cache:'no-store',referrerPolicy:'origin',signal});
    if(!response.ok||!/^application\/json\b/i.test(response.headers.get('content-type')||''))throw Error();
    return response.json();
  }
  // Same public calendar in standalone and static deployments. No CORS
  // proxies, script tags, published credentials, or address derived from data.
  return fetchReelFixtures({signal});
}

export function reelBoard(change){
  let current=programme(null),pending,enabled=false,refreshAt=0,alarm,lastChecked=0;
  function list(){
    const now=Date.now();
    if(!enabled||!current.asOf||now-current.asOf>=600000||current.asOf-now>60000)return [];
    return current.games.filter(g=>g.ts>now);
  }
  function cancel(){
    clearTimeout(alarm);
    pending?.abort();pending=null;
  }
  function schedule(){
    clearTimeout(alarm);
    if(!enabled||pending||document.hidden||navigator.onLine===false)return;
    const delay=refreshAt-Date.now();
    // Leave a beat for local startup, shared-room deep links and /arena-mode.
    alarm=setTimeout(()=>query(false),delay>300000||delay<=0?1100:delay);
  }
  async function query(force){
    if(!enabled||pending||document.hidden||navigator.onLine===false){change();return;}
    const now=Date.now();
    if(force&&now>=lastChecked&&now-lastChecked<30000){change();return;}
    const job=pending=new AbortController();
    const abort=setTimeout(()=>job.abort(),12500);
    change();
    try{
      const data=await updateCalendar(job.signal);
      if(job.signal.aborted)throw Error();
      if(job!==pending)return;
      current=programme(data);
    }catch{
      if(job!==pending)return;
      current=programme(null);
    }finally{
      clearTimeout(abort);
      if(pending===job){
        pending=null;
        lastChecked=Date.now();
        refreshAt=lastChecked+(current.unavailable.length?90000:300000);
        schedule();change();
      }
    }
  }
  function enable(on){
    if(on===enabled)return;
    enabled=on;
    if(on)schedule();
    else cancel();
  }
  window.addEventListener('online',()=>{if(enabled){refreshAt=0;schedule();change();}});
  window.addEventListener('offline',()=>{
    cancel();current=programme(null);refreshAt=0;
    if(enabled)change();
  });
  return {list,enable,refresh:()=>query(true),info:()=>({pending:!!pending,enabled,
    asOf:enabled?current.asOf:0,failed:current.unavailable.length,cooldown:lastChecked+30000-Date.now()})};
}
