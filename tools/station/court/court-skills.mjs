import {footballAim,footballBall,footballFlight,controlBall,overGoalLine,postInPath} from './football-motion.mjs'
import {footballOutlet} from './football-tactics.mjs'
import {RIM_Z,receiveBall,needsClear,outsideArc} from './hoops-half.mjs'
import {jumpType,passPosition,releaseTime} from './hoops-air.mjs'
import {makePass,nextPlay,rimTarget,retreat} from './hoops-play.mjs'
import {coverage,stance} from './hoops-contact.mjs'
function dist(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}
export function shotWindow(g, p) {

  const tz = g.sport==='football'?(p.team?9.5:-9.5):RIM_Z;
  const distance = dist(p.x, p.z, 0, tz);
  let pressure = 0;
  for (const e of g.players) {
    if (e.team === p.team) continue;
    const d = dist(p.x, p.z, e.x, e.z);
    if (d < 2.5) pressure = Math.max(pressure, 1 - d / 2.5);
    if (e.pose === 'block' && d < 2.5) pressure = Math.min(1, pressure + 0.4);
  }
  if (g.sport==='basketball') pressure=coverage(g,p).pressure
  const speed = Math.hypot(p.vx || 0, p.vz || 0);
  let margin = 15;
  margin -= speed * 2;
  margin -= distance * 0.8;
  if (p.energy < 40) margin -= (40 - p.energy) * 0.15;
  margin -= pressure * 5;
  margin = g.sport === 'basketball'
    ? Math.max(distance>8.3?3:7, margin + 2 - Math.max(0, distance - 7) * 1.6)
    : Math.max(5, margin);
  if(g.sport==='basketball' && p.simple)margin=Math.max(4,Math.floor(margin))
  return { ideal: g.sport==='basketball'?100:70, margin, pressure, distance };
}

// The reticle and power strip evaluate the same release line. A clear
// route past the post still leaves the goalkeeper a chance to save.
export function kickPreview(g,p,dx,power,win=shotWindow(g,p)){
  const target=footballAim(g,p,dx,power)
  const state=win.distance>13||overGoalLine(p)?'far':
    postInPath(g,p,target,power)?'post':power>=win.ideal-win.margin?'green':'aim'
  return {target,state}
}

// The assistant and the actual steal use the same reach and protection checks.
export function exposedBall(g,p,holder){
  return !(!holder || ['cross','hesi','wrap'].includes(holder.pose) ||
        (stance(holder) && (p.x-holder.x)*holder.hand<.39) ||
        g.time-(holder.receivedAt??-10)<.65 || p.energy<6 ||
        p.z-holder.z>.24 ||
        dist(p.x,p.z,holder.x+holder.hand*.33,holder.z-.24)>1.08);
}

// Use match time for both the countdown and the release. A goal-kick
// presentation ends before the clock starts, just like a save or back-pass.
export const keeperSeconds=8
export function keeperCountdown(g){
  const p=g.players[g.ball.owner]
  if(g.sport!=='football'||g.reset>0||!p?.id||p.role!=='keeper'||!(p.receivedAt>=0))return null
  return Math.max(0,Math.ceil(keeperSeconds-(g.time-p.receivedAt)-1e-8))
}

export function perform(g, p, cmd, power = 0, quick = false) {
  function setPose(actor, pose, dur, cool, cost, notice) {
    actor.started = g.time; actor.pose = pose; actor.until = g.time + dur; actor.cool = g.time + cool;
    actor.energy = Math.max(0, (actor.energy || 0) - cost); g.notice = notice; g.noticeAt = g.time;
  }

  if (g.reset > 0) return false;
  const holding=g.sport==='football'&&p.role==='keeper'&&g.ball.owner===p.slot
  const openLane=holding&&cmd==='skill'
  if(holding&&(cmd==='shoot'||openLane))cmd='pass'
  const liveBoard=g.sport==='basketball'&&p.touch?.kind==='board'&&g.time-p.receivedAt<.52
  const quickRelease=(p.simple||liveBoard) && p.slot===g.ball.owner && (cmd==='pass'||cmd==='shoot')
  if (p.cool > g.time && !quickRelease && !(p.role === 'keeper' && g.ball.owner === p.slot && cmd === 'pass')) return false;

  const automatic=quick && p.simple && g.sport==='basketball' && cmd==='shoot' && g.ball.owner===p.slot
  const oneTap=cmd==='finish'||automatic
  const sport = g.sport;
  const isFootball = sport === 'football';
  const hasBall = g.ball.owner === p.slot;
  const teammates = g.players.filter(q => q.team === p.team && q.slot !== p.slot);


  if(cmd==='jump'){
    const pose=jumpType(g,p)
    if(!pose||p.energy<6)return false
    p.brace=false
    p.gather=false
    p.accelerating=false
    setPose(p,pose,.68,.78,6,pose==='block'?'起跳封盖':'起跳争板')
    return true
  }

  if (!isFootball && hasBall) {
    if(needsClear(g,p)&&(cmd==='shoot'||cmd==='finish')){
      p.gather=false
      return false
    }
    if (cmd === 'pump') {
      if(p.energy<2)return false
      p.gather=false
      setPose(p,'pump',.43,.22,2,'投篮假动作')
      return true
    }
    if (cmd === 'wrap') {
      if(p.energy<7)return false
      p.fromHand=p.hand
      p.hand=p.simple&&Math.abs(p.dx)>.12?Math.sign(p.dx):-p.hand
      if(p.hand===p.fromHand)setPose(p,'cross',.42,.26,6,'同侧虚晃突破')
      else setPose(p,'wrap',.5,.33,7,'背后换手')
      return true
    }
    if (cmd === 'step') cmd = 'dashBack';
    if (cmd === 'hesi') {
      if (p.energy < 4) return false;
      setPose(p, 'hesi', .56, .35, 4, '犹豫步');
      return true;
    }
    if (cmd === 'finish') {
      const d = dist(p.x, p.z, 0, RIM_Z);
      if (d > 3.1) return false;
      // One-button finish. Smothered or exhausted players can miss.
      const win = shotWindow(g, p);
      power = win.pressure > .88 || p.energy < 8 ? 45 : win.ideal;
      p.sprint = true;
      cmd = 'shoot';
    }
  }
  if(isFootball && cmd==='pass'){
    const passer=g.players[g.ball.owner]
    if(!passer||passer.team!==p.team||(!hasBall&&passer.id))return false
    const target=hasBall?footballOutlet(g,openLane?{...p,dx:0,dz:0}:p):p
    if(!target)return false
    g.ball.flight=footballFlight(g,passer,{kind:'pass',from:passer.slot,to:target.slot,
      tx:target.x,tz:target.z,points:0})
    g.ball.owner=-1
    setPose(passer,'pass',.34,.40,3,passer.role==='keeper'?(openLane?'门将快发':'门将手抛球'):
      g.ball.flight.through?'直塞前插':'脚内侧传球')
    return true
  }

  if(isFootball&&!hasBall&&(cmd==='skill'||cmd==='shoot')){
    if(p.role==='keeper'){
      p.hand=Math.sign(p.dx)||Math.sign(g.ball.flight?.tx-p.x)||p.hand||1
      setPose(p,'dive',.69,.73,6,'侧扑')
      return true
    }
    const f=g.ball.flight
    const rival=g.players[f?.from??g.ball.owner]
    if(!rival||rival.team===p.team||p.energy<5)return false
    const at=footballBall(g),gap=dist(p.x,p.z,at.x,at.z)
    const intercept=f&&f.kind==='pass'&&g.time-f.start>=(f.contact||0)&&gap<1.46&&at.y<1
    const tackle=!f&&gap<1.14&&rival.role!=='keeper'&&rival.pose!=='cross'&&g.time-rival.receivedAt>.23
    if(intercept||tackle){
      controlBall(g,p,at)
      g.clock=16
    }
    setPose(p,'steal',.32,.54,5,intercept?'拦截传球':tackle?'抢断':
      f?.kind==='kick'?'伸脚封堵中':f?'尝试断球':'抢断扑空')
    return true
  }
  // One teammate in a half-court game. Requesting the ball can only direct
  // a computer teammate, never another human's possession.
  if (cmd === 'pass') {
    const passer=g.players[g.ball.owner]
    if(!passer||passer.team!==p.team||(!hasBall&&passer.id))return false
    const target=hasBall?teammates[0]:p
    if(!target)return false
    const flight=makePass(g,passer,target)
    g.ball.owner=-1
    g.ball.flight=flight
    passer.gather=false
    setPose(passer,'pass',.29,.40,3,flight.passType==='bounce'?'击地传球':flight.cut?'传给空切队友':'胸前传球')
    return true
  }

  if (cmd === 'dash' || cmd === 'dashBack') {
    if (p.energy < 8) return false;
    const attack = isFootball&&p.team ? 1 : -1;
    if (!isFootball && hasBall && (cmd === 'dashBack' || p.dz * attack < -.55)) {
      p.retreat=p.simple?retreat(p):null
      setPose(p, 'stepback', .44, .34, 8, '后撤步');
    } else {
      const len = Math.hypot(p.dx, p.dz);
      p.cutX = len ? p.dx / len : 0;
      p.cutZ = len ? p.dz / len : attack;
      setPose(p, 'dash', isFootball ? .22 : .36, .32, 8, '突破');
    }
    return true;
  }

  // Basketball interception
  if (cmd === 'skill' && p.role !== 'keeper' && g.ball.flight?.kind === 'pass') {
    const f = g.ball.flight;
    const t=(g.time-f.start-releaseTime(f))/(f.duration-releaseTime(f))
    const {x,y,z}=passPosition(f,g.time)
    const reach=y<.58?.76:1.25
    const passer = g.players.find(q => q.slot === f.from);
    if (passer && passer.team !== p.team && t >= 0.06 && t <= 0.95 && dist(p.x, p.z, x, z) < reach && (p.energy || 0) >= 5) {
      receiveBall(g,p,passer.team)
      g.ball.flight = null;
      g.clock = 24;
      setPose(p, 'steal', 0.32, 0.55, 5, '拦截传球');
      return true;
    }
  }

  // skill with ball → crossover
  if (hasBall && cmd === 'skill') {
    if(p.energy<6||p.role==='keeper')return false
    p.fromHand = p.hand;
    p.hand = p.dx !== 0 ? Math.sign(p.dx) : -p.hand;
    setPose(p, 'cross', isFootball ? .36 : .42, isFootball ? .37 : .26, 6, !isFootball&&p.fromHand===p.hand?'同侧虚晃':'变向');
    return true;
  }

  // A reaching defender must be in front or next to the exposed hand.
  if (!hasBall && cmd === 'skill') {
    const holder = g.players.find(q => q.team !== p.team && g.ball.owner === q.slot);
    if (!isFootball && !exposedBall(g,p,holder)) {
      setPose(p,'steal',.46,1.05,6,'抢断扑空')
      return true
    }
    if (holder && dist(p.x, p.z, holder.x, holder.z) <= 1.55 && holder.pose !== 'cross') {
      receiveBall(g,p,holder.team)
      g.clock = 24;
      setPose(p, 'steal', 0.3, 0.5, 5, '抢断');
      return true;
    }
    return false;
  }

  // basketball block (no ball, shoot cmd)
  if (!isFootball && !hasBall && cmd === 'shoot') {
    const flight = g.ball.flight;
    if (flight && flight.kind !== 'pass' && flight.kind !== 'rebound' && g.time - flight.start <= 0.32) {
      const shooter = g.players.find(q => q.slot === flight.from);
      if (shooter && shooter.team !== p.team && dist(p.x, p.z, shooter.x, shooter.z) < 2.1) {
        receiveBall(g,p,shooter.team)
        g.ball.flight = null;
        g.clock = 24;
        setPose(p, 'block', 0.3, 0.5, 5, '盖帽');
        return true;
      }
    }
    setPose(p, 'block', 0.35, 0.5, 4, '盖帽');
    return true;
  }

  // shoot with ball
  if (hasBall && cmd === 'shoot') {
    const tz = isFootball?(p.team?9.5:-9.5):RIM_Z;
    const distance = dist(p.x, p.z, 0, tz);

    if (isFootball) {
      const aim=footballAim(g,p,p.dx,power)
      const win=shotWindow(g,p)
      const hit=power>=win.ideal-win.margin && distance<=13
      const tx=hit?aim.x:(Math.sign(aim.x)||1)*3.13
      g.ball.flight=footballFlight(g,p,{kind:'kick',from:p.slot,to:-1,
        tx,tz:aim.z,ty:aim.y,power,points:hit?1:0})
      g.ball.owner=-1
      const notice=g.ball.flight.overLine?'越过底线 · 球门球':
        hit?(power===100?'大力射门':'推射'):(distance>13?'距离太远':'蓄力不足')
      setPose(p,'kick',.48,.6,8,notice)
      return true
    }

    // basketball shot
    const win = shotWindow(g, p);
    const perfect=!oneTap&&power>=100
    let hit=perfect||power>=win.ideal-win.margin

    let kind, poseName, dur;
    const approach=(p.vz*(tz-p.z)-p.vx*p.x)/Math.max(distance,.01)
    const gathered=g.time-p.gatherAt<.23&&p.approach>1.35
    const driving=p.sprint&&(!p.simple||approach>1.35||gathered)
    const lane=coverage(g,p).lane
    if (distance < 2.35 && driving && p.energy > 15 && lane<.78 && !liveBoard) {
      kind = 'dunk'; poseName = 'dunk'; dur = .87;
    } else if (distance <= 3.1) {
      kind = 'layup'; poseName = 'layup'; dur = .99;
      if(Math.abs(p.x)>.38)p.hand=Math.sign(p.x)
    } else {
      kind = 'shot'; poseName = 'shot';
      dur = Math.min(1.18, .68 + .046 * distance);
    }

    const play=nextPlay(g,p,kind,lane)
    if(play.play==='putback')dur=play.tip?.475:.69+(play.settle??0)
    if(play.play==='floater')dur=.89
    if(play.play==='catch')dur-=.099
    if(automatic){
      // One press, one server-side shot. An open lane or a planted jumper
      // is rewarded, with no precision timing or power meter.
      const speed=Math.hypot(p.vx,p.vz)
      const base=kind==='dunk'?1:kind==='layup'?.965:Math.max(.06,1.17-.078*distance)
      const moving=kind==='shot'?Math.min(.16,speed*.048):0
      const rhythm=play.play==='catch'?.078*(1-win.pressure):play.play==='floater'?.045:0
      const chance=base+rhythm-win.pressure*(kind==='dunk'?.09:.37)-moving-Math.max(0,20-p.energy)*.008
      hit=distance<=13&&Math.random()<Math.max(.03,chance)
      power=hit?win.ideal:(p.hand===1?85:55)
    }
    p.release={time:g.time,quick:!!automatic,perfect,power,ideal:win.ideal,margin:win.margin,pressure:win.pressure,kind,distance,...play}
    p.gather=false
    let points = 0;
    if (hit) {
      points = outsideArc(p) ? 3 : 2;
    }

    g.ball.owner = -1;
    g.ball.flight = {
      kind, from: p.slot, to: -1, auto:!!automatic, hand:p.hand,
      x: p.x, z: p.z, ...rimTarget(p,power,hit), ...play,
      start: g.time, duration: dur, points
    };
    const label=play.play==='putback'?(play.tip?'空中补篮':'抢板补篮'):
      play.play==='floater'?'抛投':play.play==='catch'?(outsideArc(p)?'接球三分':'接球跳投'):
      (play.play==='cut'?'空切':'')+(kind==='dunk'?'扣篮':kind==='layup'?'上篮':outsideArc(p)?'三分出手':'跳投出手')
    const miss=oneTap?(p.energy<8?'体能不足':'贴防干扰'):(power<win.ideal?'蓄力不足':'蓄力过头')
    const feedback=perfect?label+' · 完美出手':automatic||hit?label:label+' · '+miss
    setPose(p, poseName, kind==='shot'?(play.play==='catch'?.69:.86):dur, .65, kind==='dunk'?10:7, feedback)
    return true;
  }

  return false;
}
