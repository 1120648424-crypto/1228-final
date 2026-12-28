import {RIM_Z,needsClear} from './dist/hoops-half.mjs'
import { createCourt, advanceCourt } from './dist/court-world.mjs';
import { perform } from './dist/court-skills.mjs';
import { coach } from './dist/court-cpu.mjs';
import {trackCourt} from './dist/court-stats.mjs'

const TICK_MS = 50;
const DT = 0.05;
const INPUT_TIMEOUT = 350;
const VALID_CMDS = new Set(['join', 'leave', 'input', 'shoot', 'pass', 'dash', 'skill', 'jump', 'hesi', 'finish', 'step', 'wrap', 'pump']);
const VALID_SPORTS = new Set(['basketball', 'football']);

/* ── per-room cache: sport → { g, timer, slots } ─────────────────── */
const roomCache = new WeakMap();

function getCache(room) {
  let c = roomCache.get(room);
  if (!c) { c = {}; roomCache.set(room, c); }
  return c;
}

/* ── helpers ─────────────────────────────────────────────────────── */

function findSlot(g, id) {
  for (let i = 0; i < g.players.length; i++) {
    if (g.players[i].id === id) return i;
  }
  return -1;
}

function findEmptyAI(g, team, role) {
  for (let i = 0; i < g.players.length; i++) {
    const p = g.players[i];
    if (p.team === team && p.role === role && p.id === '') return i;
  }
  return -1;
}

function realCount(g) {
  let n = 0;
  for (const p of g.players) { if (p.id !== '') n++; }
  return n;
}

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function resetPlayer(p) {
  p.name = '电脑' + (p.slot + 1);
  p.id = '';
  p.dx = 0;
  p.dz = 0;
  p.sprint = false;
  p.pose = 'idle';
  p.until = 0;
  p.gather = false;
  p.brace = false;
  p.simple = false
  p.runTime = 0
  p.bodyLoad=p.pad=0
  p.accelerating = p.winded = false
  delete p.switchAt
  delete p.plantAt
}

/* ── SSE send ────────────────────────────────────────────────────── */

function sendSSE(room, sport) {
  const cache = getCache(room);
  const entry = cache[sport];
  if (!entry) return;
  const g = entry.g;
  const payload = 'event: game\ndata: ' + JSON.stringify({ court: g }) + '\n\n';

  for (const member of room.members.values()) {
    if (!member.player || !member.response) continue;
    const slot = findSlot(g, member.player.id);
    if (slot < 0) continue;                       // not in this game
    const res = member.response;
    if (res.writableEnded || res.destroyed) continue;
    if (res.writableNeedDrain) continue;           // back-pressure → skip
    try { res.write(payload); } catch (_) { /* closed */ }
  }
}

/* ── timer lifecycle ─────────────────────────────────────────────── */

function startTimer(room, sport) {
  const cache = getCache(room);
  if (cache[sport]) return;                        // already running

  const g = createCourt(sport);
  trackCourt(g)
  const entry = { g, timer: null };
  cache[sport] = entry;

  // Integrate basketball at 40 Hz. Idle and sustained motion still stream at
  // 20 Hz. A direction change gets a snapshot on the next simulation step.
  const hoops = sport==='basketball'
  const dt=hoops ? DT/2 : DT
  let ticks=0
  entry.timer = setInterval(() => {
    const meta = getInputMeta(room, sport);
    for (const p of g.players) {
      if (!p.id) continue;
      const m = meta.get(p.id);
      if (!m)continue
      if (Date.now() - m.at > INPUT_TIMEOUT) {
        p.dx = 0; p.dz = 0; p.sprint = false; p.gather = p.brace = false
        // Movement heartbeats stop while idle. An action has its own short
        // deadline and cancellation sequence, independent of movement.
        m.tap=null
      }
      // Preserve one short directional tap that arrived between physics ticks.
      if(m.tap && p.dx===0 && p.dz===0 && !(g.reset>0)){
        p.dx=m.tap.dx;p.dz=m.tap.dz
        m.stopAfterTick=true
      }
      m.tap=null
      if(m.next) {
        const next=m.next
        if(g.reset>0 || next.owner!==g.ball.owner || g.time>next.deadline)m.next=null
        else if(p.cool<=g.time){
          m.next=null
          takeAction(g,p,next)
          entry.dirty=true
        }
      }
    }
    if (!hoops || ticks%2===0)coach(g)
    trackCourt(g)
    advanceCourt(g, dt)
    trackCourt(g)
    if(hoops)for(const p of g.players){
      const m=p.id&&meta.get(p.id)
      if(m?.stopAfterTick){p.dx=0;p.dz=0;m.stopAfterTick=false}
    }
    ticks++
    if (!hoops || ticks%2===0 || entry.dirty) {
      sendSSE(room, sport)
      entry.dirty=false
    }
  }, hoops ? TICK_MS/2 : TICK_MS);
  entry.timer.unref();
}

function destroySession(room, sport) {
  const cache = getCache(room);
  const entry = cache[sport];
  if (!entry) return;
  if (entry.timer !== null) {
    clearInterval(entry.timer);
    entry.timer = null;
  }
  delete cache[sport];
}

/* ── per-tick input timeout & direction reset ────────────────────── */
// We track lastInputAt and lastN on a side-channel Map (not on g).
const inputMeta = new WeakMap();   // room → Map(sport → Map(playerId → {n, at}))

function getInputMeta(room, sport) {
  let rm = inputMeta.get(room);
  if (!rm) { rm = new Map(); inputMeta.set(room, rm); }
  let sm = rm.get(sport);
  if (!sm) { sm = new Map(); rm.set(sport, sm); }
  return sm;
}

/* ── main action dispatcher ──────────────────────────────────────── */

// Aim is sampled at the key press. Restoring the latest movement here keeps
// a late action from pulling a stationary player back into a running state.
function takeAction(g,p,action){
  const {dx,dz,sprint}=p
  p.dx=action.dx; p.dz=action.dz; p.sprint=action.sprint
  const ok=perform(g,p,action.cmd,action.power,action.quick)
  p.dx=dx; p.dz=dz; p.sprint=sprint
  if(ok)trackCourt(g)
  return ok
}

export function courtAction(room, member, params) {
  /* ---- parse & validate common params ---- */
  const cmd = params.get('cmd');
  if (!cmd || !VALID_CMDS.has(cmd)) return 400;

  const sport = params.get('sport');
  if (!sport || !VALID_SPORTS.has(sport)) return 400;

  if (cmd === 'jump' && sport !== 'basketball') return 400;

  /* ---- join (no game needed yet) ---- */
  if (cmd === 'join') {
    const teamStr = params.get('team');
    const role = params.get('role');
    if (teamStr !== '0' && teamStr !== '1') return 400;
    if (role !== 'field' && role !== 'keeper') return 400;

    // football requires keeper for one slot; basketball only field
    const team = Number(teamStr);
    if (sport === 'basketball' && role === 'keeper') return 400;
    {
      const cache0 = getCache(room);
      for (const key of Object.keys(cache0)) {
        if (key === sport) continue;
        const g0 = cache0[key] ? cache0[key].g : null;
        if (g0 && findSlot(g0, member.player.id) >= 0) return 409;
      }
    }

    // ensure game exists
    startTimer(room, sport);
    const cache = getCache(room);
    const g = cache[sport].g;

    // check if this member already occupies a seat in this sport
    const myId = member.player.id;
    if (myId && findSlot(g, myId) >= 0) {
      // already seated — idempotent join, return success
      return 204;
    }

    // find empty AI slot matching team+role
    const idx = findEmptyAI(g, team, role);
    if (idx < 0) return 409;   // no seat available

    const p = g.players[idx];
    p.id = myId;
    p.name = (member.fan && member.fan.name) || member.player.name;
    p.dx = 0;
    p.dz = 0;
    p.sprint = false;

    // init input meta
    const meta = getInputMeta(room, sport);
    meta.set(myId, { n: 0, at: Date.now() });

    return 204;
  }

  /* ---- all other commands require an active game & membership ---- */
  const cache = getCache(room);
  const entry = cache[sport];
  if (!entry) return 403;       // no game for this sport in room
  const g = entry.g;

  const myId = member.player.id;
  if (!myId) return 403;
  const slotIdx = findSlot(g, myId);
  if (slotIdx < 0) return 403; // not participating

  const p = g.players[slotIdx];

  /* ---- leave ---- */
  if (cmd === 'leave') {
    resetPlayer(p);

    // remove input meta
    const meta = getInputMeta(room, sport);
    meta.delete(myId);

    // destroy session if no real players remain
    if (realCount(g) === 0) {
      destroySession(room, sport);
    }
    return 204;
  }

  /* ---- input / action commands: parse shared fields ---- */
  const dx = clamp(params.get('dx'), -1, 1);
  const dz = clamp(params.get('dz'), -1, 1);
  const sprintStr = params.get('sprint');
  const sprint = sprintStr === '1';

  /* ---- input (continuous movement) ---- */
  if (cmd === 'input') {
    const nRaw = params.get('n');
    if (nRaw === null || !/^\d+$/.test(nRaw)) return 400;
    const n = Number(nRaw);
    if (!Number.isSafeInteger(n) || n < 0) return 400;

    const meta = getInputMeta(room, sport);
    const prev = meta.get(myId);
    if (!prev) return 403;

    // discard stale / out-of-order inputs
    if (n <= prev.n) return 204;   // already processed or duplicate — no-op success

    prev.n = n;
    prev.at = Date.now();
    if(sport==='football'&&params.get('cancel')==='1'){prev.next=null;prev.cancelAt=n}
    if (sport === 'basketball') {
      const gather = !needsClear(g,p) && n>(prev.lastAction||0) && params.get('gather') === '1' && g.ball.owner === p.slot && !(g.reset > 0);
      p.simple=params.get('controls')==='arrows'
      if(p.dx!==dx||p.dz!==dz||p.sprint!==sprint||gather!==p.gather||(!p.simple && p.brace!==(params.get('brace')==='1')))entry.dirty=true
      if(p.simple){
        if(dx||dz)prev.tap={dx,dz}
        if(params.get('cancel')==='1')prev.tap=null
      }else p.brace=params.get('brace')==='1'
      if(params.get('cancel')==='1'){prev.cancelAt=n;prev.next=null}
      if(gather)prev.next=null
      if(gather&&!p.gather){
        p.gatherAt=g.time
        const toRim=RIM_Z-p.z
        p.approach=(p.vz*toRim-p.vx*p.x)/Math.max(.01,Math.hypot(toRim,p.x))
      }
      p.gather = gather;
    }

    p.dx = dx;
    p.dz = dz;
    p.sprint = sprint;
    return 204;
  }

  if(sport==='basketball'){
    const meta=getInputMeta(room,sport).get(myId)
    const n=Number(params.get('n'))
    const power=Number(params.get('power'))
    if(cmd==='shoot'&&(!params.has('power')||!Number.isFinite(power)||power<0||power>100))return 400
    if(params.has('n')){
      if(!Number.isSafeInteger(n)||n<1)return 400
      if(n<=(meta.lastAction||0)||n<=(meta.cancelAt||0))return 204
      meta.lastAction=n
    }
    // A is contextual. A release between keydown and this tick is a valid
    // transition from marking the shooter to contesting the ball.
    if(cmd==='jump' && (g.reset>0||g.ball.owner===p.slot||p.cool>g.time))return 204
    // Stale shots must never turn into blocks (or vice versa).
    if(cmd!=='jump' && params.has('owner') && Number(params.get('owner'))!==g.ball.owner)return 204
    if(g.reset>0)return 409
    p.simple=params.get('controls')==='arrows'
    if(p.simple){
      const mine=g.ball.owner===p.slot
      if((cmd==='shoot'&&!mine)||(cmd==='skill'&&mine))return 204
    }
    if(cmd==='shoot'||cmd==='pump'||cmd==='pass')p.gather=false
    const action={cmd,dx,dz,sprint,power,quick:p.simple&&params.get('quick')==='1',owner:g.ball.owner,deadline:g.time+.26}
    entry.dirty=true
    meta.next=null
    if(p.cool>g.time && p.cool-g.time<=.225 && ['cross','wrap','hesi','stepback','dash','pump'].includes(p.pose)){
      meta.next=action
      return 204
    }
    return takeAction(g,p,action) ? 204 : 409
  }

  // Keep an aim from an action packet separate from continuous movement.
  if(!['shoot','pass','dash','skill'].includes(cmd))return 400
  const power=Number(params.get('power'))
  if(cmd==='shoot'&&(!params.has('power')||!Number.isFinite(power)||power<0||power>100))return 400
  const meta=getInputMeta(room,sport).get(myId)
  if(params.has('n')){
    const n=Number(params.get('n'))
    if(!Number.isSafeInteger(n)||n<1)return 400
    if(n<=(meta.lastAction||0)||n<=(meta.cancelAt||0))return 204
    meta.lastAction=n
  }
  if(params.has('owner') && Number(params.get('owner'))!==g.ball.owner)return 204
  if(g.reset>0)return 409
  entry.dirty=true
  meta.next=null
  const action={cmd,dx,dz,sprint,power,owner:g.ball.owner,deadline:g.time+.19}
  if(p.cool>g.time&&p.cool-g.time<=.16&&p.role!=='keeper'&&['cross','dash','steal'].includes(p.pose)){
    meta.next=action
    return 204
  }
  return takeAction(g,p,action)?204:409
}

/* ── leaveCourt (disconnect / forced removal) ────────────────────── */

export function leaveCourt(room, member) {
  const cache = getCache(room);
  if (!cache) return;

  for (const sport of Object.keys(cache)) {
    const entry = cache[sport];
    if (!entry) continue;
    const g = entry.g;
    const myId = member.player.id;
    if (!myId) continue;

    const idx = findSlot(g, myId);
    if (idx < 0) continue;

    resetPlayer(g.players[idx]);

    // clean input meta
    let rm = inputMeta.get(room);
    if (rm) {
      let sm = rm.get(sport);
      if (sm) sm.delete(myId);
    }

    // destroy if empty
    if (realCount(g) === 0) {
      destroySession(room, sport);
    }
  }
}
