import {playbackRate,validRate} from './film-time.mjs';
import {localFilmInfo,normalizeLiveRoom,validPublicSource} from './room-entry.mjs';

// Anchor samples on receipt. A phone and a laptop need not share a wall clock.
export function standPosition(sample, now = performance.now()) {
  if (!sample || !Number.isFinite(sample.duration) || sample.duration <= 0 || !Number.isFinite(sample.time)) return 0;
  const time = Math.max(0, Math.min(sample.time, sample.duration));
  if (sample.paused) return time;
  const target = time + Math.max(0, now - (sample.receivedAt ?? now)) * playbackRate(sample.rate) / 1000;
  return sample.loop === false ? Math.min(target,sample.duration) : target % sample.duration;
}

const receivedClock = data => ({...data, receivedAt: performance.now()});

export function createVenueRoom({update, receive, quickProfile}) {
  const availability = ()=>fetch(new URL('./arena-mode', import.meta.url),{cache:'no-store',signal:AbortSignal.timeout(5000)})
    .then(async response=>{
      await response.text?.()
      return response.ok&&response.headers.get('X-Venue-Rooms')==='1'
    })
    .catch(() => false);
  let stream,retryTimer,handshakeTimer,pulseTimer;
  function closeStream(){
    clearTimeout(retryTimer);
    clearTimeout(handshakeTimer);
    clearTimeout(pulseTimer);
    stream?.close();
    stream=undefined;
  }
  let session;
  let revision = 0;
  let state,moveSeq=0,controlSeq=0,readySeq=0,hosting;

  // A real exit should not wait for the server's brief reconnect window.
  // Both the session and the old player ID protect a subsequent re-entry.
  function endHosting(){
    if(!hosting)return;
    const url=new URL('./arena-room/action',import.meta.url);
    url.search=new URLSearchParams({...hosting,action:'leave'});
    hosting=undefined;
    void fetch(url,{method:'POST',keepalive:true}).catch(()=>{});
  }

  function publish(status, selection, members = {}) {
    state = {status, ...selection, selfId: null, players: [], ...members};
    update(state);
  }

  async function join({theme, capacity, scope='default', platform, roomId,hostKey, requireHost=false}) {
    const attempt = ++revision;
    if(hosting&&(hosting.scope!==scope||!hostKey))endHosting();
    closeStream();
    session = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const selection = {theme, capacity, scope};
    const strict = requireHost && scope.startsWith('private:');
    const unavailable = strict ? 'offline' : 'local';
    if(!validPublicSource(scope,platform,roomId)){
      publish('missing',selection);
      return;
    }
    publish('connecting', selection);
    const available = await availability();
    if (attempt !== revision) return;
    if (!available) {
      publish(unavailable, selection);
      return;
    }

    const url = new URL('./arena-room/events', import.meta.url);
    url.search = new URLSearchParams({...selection, session,...(strict?{requireHost:'1',pulse:'1'}:{}),...(hostKey?{hostKey}:{}),...(platform&&roomId?{platform,roomId}:{})});
    let failures=0;
    function connect(){
      if(attempt!==revision)return;
      let connection;
      try { connection = new EventSource(url); }
      catch { publish(unavailable,selection); return; }
      stream = connection;
      const current=()=>attempt===revision&&connection===stream;
      function watchHandshake(){
        handshakeTimer=setTimeout(()=>{
          if(!current()||state.status!=='connecting')return;
          closeStream();
          publish(unavailable,selection);
        },12000);
      }
      function watchPulse(){
        clearTimeout(pulseTimer);
        pulseTimer=setTimeout(()=>{if(current())connection.onerror();},40000);
      }
      watchHandshake();
      connection.addEventListener('pulse',()=>{
        if(!strict||!current()||state.status!=='joined')return;
        watchPulse();
        void action('pulse');
      });
      connection.addEventListener('room',event=>{
        if(!current())return;
        clearTimeout(handshakeTimer);
        failures=0;
        const data=JSON.parse(event.data);
        if(strict&&data.invitationId){
          url.searchParams.set('invitationId',data.invitationId);
          watchPulse();
        }
        // The invitation, not the joining tab's last picker values, determines the hall.
        selection.theme=data.theme??selection.theme;
        selection.capacity=data.capacity??selection.capacity;
        if(data.playback)data.playback=receivedClock(data.playback);
        hosting=strict&&data.hostId&&data.hostId===data.selfId?{...selection,session,selfId:data.selfId}:undefined;
        publish('joined',selection,data);
      });
      connection.addEventListener('playback',event=>{
        if(!current()||state.status!=='joined'||state.source?.platform!=='stand'||!state.hostId)return;
        const sample=receivedClock(JSON.parse(event.data));
        if(sample.seq<(state.playback?.seq??0))return;
        state={...state,playback:sample};
        receive('playback',sample);
      });
      for(const reason of ['full','missing','ended','conflict','offline'])connection.addEventListener(reason,()=>{
        if(!current())return;
        closeStream();
        hosting=undefined;
        publish(reason,selection);
      });
      connection.onerror=()=>{
        if(!current())return;
        if(state.status!=='connecting'){
          watchHandshake();
          publish('connecting',selection);
        }
        // A native retry would reuse the URL from before we knew the room's
        // unique ID. Pin the retry to that ID for confirmed invitations.
        if(!current()||(!strict&&connection.readyState!==2))return;
        closeStream();
        if(++failures>(strict?4:2)){publish(unavailable,selection);return;}
        retryTimer=setTimeout(connect,500*failures);
      };
      for(const type of ['move','chat','voiceNote','reaction','game','fan']){
        connection.addEventListener(type,event=>{
          if(!current()||state.status!=='joined')return;
          const data=JSON.parse(event.data);
          if(type==='chat'||type==='voiceNote'||type==='game'||type==='fan'||data.id!==state.selfId)receive(type,data);
        });
      }
    }
    connect();
  }

  async function action(type, fields = {}) {
    if (state?.status === 'local') return ['voiceNote','playback','source','prepared'].includes(type)?503:204;
    if (state?.status !== 'joined') return 503;
    const attempt = revision;
    if(type==='move')fields={...fields,seq:++moveSeq};
    // Allow-list only the selected source and playback primitives. Never
    // stringify a File, a path, or any accidental fields in the UI's object.
    if(type==='source'){
      const {platform,roomId}=fields;
      if(typeof platform!=='string'||typeof roomId!=='string'||
         (normalizeLiveRoom(platform,roomId)!==roomId&&!(platform==='stand'&&localFilmInfo(roomId))))return 400;
      fields={platform,roomId,seq:++controlSeq};
    }
    if(type==='prepared'){
      const {round,ready}=fields;
      if(!Number.isSafeInteger(round)||round<1||typeof ready!=='boolean')return 400;
      fields={round,ready,seq:++readySeq};
    }
    if(type==='playback'){
      const {time,duration,paused,rate}=fields;
      if(rate!==undefined&&!validRate(rate))return 400;
      if(!Number.isFinite(time)||!Number.isFinite(duration)||typeof paused!=='boolean')return 400;
      fields={time,duration,paused,...(rate===undefined?{}:{rate}),seq:++controlSeq};
    }
    const {theme, capacity, scope, selfId} = state;
    // Quick matches skip the spectator lobby. Register the saved nickname
    // before the server copies it into a fighter or a court slot.
    if(quickProfile&&((type==='court'&&fields.cmd==='join')||(type==='game'&&fields.command==='join'))){
      const profile=quickProfile()
      if(profile){
        const status=await action('fan',profile)
        if(attempt!==revision||selfId!==state?.selfId)return 503
        if(status!==204)return status
      }
    }
    const url = new URL('./arena-room/action', import.meta.url);
    let query=fields,body;
    if(type==='voiceNote'){
      query={label:fields.label||''};
      body=fields.blob;
    }else if(type==='fan'){
      query={};
      body=JSON.stringify(fields);
    }
    url.search = new URLSearchParams({...query, theme, capacity, scope, session, selfId, action: type});
    let moveTimer = null;
    let controller = null;
    if (type === 'move') {
      controller = new AbortController();
      moveTimer = setTimeout(() => { controller.abort(); }, 1200);
    }
    try {
      const opts = { method: 'POST', body };
      if (controller) opts.signal = controller.signal;
      if (type==='playback'||type==='source'||type==='pulse'||type==='prepared')opts.signal=AbortSignal.timeout(5000);
      const response = await fetch(url, opts);
      return attempt === revision && selfId === state?.selfId ? response.status : 503;
    } catch {
      return 503;
    } finally {
      if (moveTimer !== null) { clearTimeout(moveTimer); moveTimer = null; }
    }
  }

  function leave(){
    revision++;
    endHosting();
    closeStream();
    session=undefined;state=undefined;
  }
  return {join, action, leave};
}
