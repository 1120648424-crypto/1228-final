import {keeperCountdown,perform} from './court-skills.mjs'
import {receiveBall,checkArc} from './hoops-half.mjs'
import {contestShot,contestRebound,rimBounce,reboundPosition,finishTravel,passPosition} from './hoops-air.mjs'
import {guidePlayer,movePlayer} from './hoops-motion.mjs'
import {resolveBodies, stance} from './hoops-contact.mjs'
import {advanceFootball,footballBall,resetFootballPlayer} from './football-motion.mjs'
export function createCourt(sport) {
  const isBasketball = sport === 'basketball';
  const players = [];
  const fieldPerTeam = isBasketball ? 2 : 2;
  const keeperPerTeam = isBasketball ? 0 : 1;
  
  for (let team = 0; team < 2; team++) {
    const baseZ = team === 0 ? 3 : -3;
    for (let i = 0; i < fieldPerTeam; i++) {
      players.push({
        slot: players.length, id: '', name: `球员${players.length + 1}`,
        team, role: 'field', x: (i === 0 ? -2 : 2), z: baseZ,
        vx: 0, vz: 0, energy: 100, hand: 1, pose: 'idle', until: 0,
        cool: 0, dx: 0, dz: 0, sprint: false
      });
    }
    if (!isBasketball) {
      players.push({
        slot: players.length, id: '', name: `门将${players.length + 1}`,
        team, role: 'keeper', x: 0, z: team === 0 ? 9 : -9,
        vx: 0, vz: 0, energy: 100, hand: 1, pose: 'idle', until: 0,
        cool: 0, dx: 0, dz: 0, sprint: false
      });
    }
  }
  
  if(isBasketball)placeHalfCourt(players,0,false)
  else for(const p of players)resetFootballPlayer(p)
  return {
    ...(isBasketball?{clearTeam:null,clearedTeam:null}:{}),
    sport, players, ball: { owner: 0, flight: null },
    score: [0, 0], time: 0, notice: '', noticeAt: -99,
    clock: isBasketball ? 24 : 45, reset: 0
  };
}

// Open the game behind the arc. After a make, the other side takes
// possession under the same hoop, with an outlet on the opposite wing.
function placeHalfCourt(players,holder,afterMake){
  const team=players[holder].team
  for(const p of players){
    p.beat=.5
    p.touch=null
    p.beatRate=1.36
    const attack=p.team===team
    const left=p.slot%2===0
    p.x=attack?(left?(afterMake?-1.05:-1.7):3.85):(left?-1.8:2.15)
    p.z=attack?(left?(afterMake?-7.26:-.86):-2.47):(left?-4.54:-5.28)
  }
}

// The 24 seconds belong to the possession, including time spent passing.
// Shots which left the player's hands on time can still reach the basket.
function runShotClock(g,step,attacker){
  g.clock-=step
  if(g.clock>1e-8)return
  const other=1-attacker.team
  g.violationAt=g.time
  g.ball.flight=null
  receiveBall(g,g.players.find(p=>p.team===other),attacker.team)
  g.notice='进攻超时！'+(other===0?'蓝':'橙')+'队获球权'
  g.noticeAt=g.time
}

function resetPositions(g) {
  for(const p of g.players){
    const side=p.team?-1:1
    const first=g.players.find(q=>q.team===p.team && q.role==='field')
    if(g.sport==='football'){
      if(g.finish?.points!==0){
        p.x=p.role==='keeper'?0:p===first?-2:2
        p.z=side*(p.role==='keeper'?9:3)
      }
      resetFootballPlayer(p)
    }
    Object.assign(p,{vx:0,vz:0,pose:'idle',cool:0,until:0,gather:false,bodyLoad:0,bodyImpact:0,bodySlide:0,pad:0,catchPoint:null,runTime:0,brace:false,accelerating:false})
  }
  if(g.sport==='basketball'){
    const p=g.players[g.ball.owner]
    const newGame=Number.isInteger(g.winner)
    placeHalfCourt(g.players,p.slot,!newGame)
    g.clearTeam=newGame?null:p.team
    g.clearedTeam=null
  }
}

export function advanceCourt(g, dt) {
  const step = Math.min(dt, 0.05);
  g.time += step;
  
  if (g.reset > 0) {
    g.reset -= step;
    if (g.finish && g.time >= g.restartAt) {
      resetPositions(g);
      delete g.finish;
      delete g.restartAt;
    }
    if (g.reset <= 0 && g.players[g.ball.owner]) g.players[g.ball.owner].receivedAt = g.time;
    if (g.reset <= 0 && Number.isInteger(g.winner)) {
      g.score = [0, 0];
      g.clock = g.sport === 'basketball' ? 24 : 45;
      g.notice = '新一局开始！';
      g.noticeAt = g.time;
      delete g.winner;
      for (const p of g.players) { p.energy = 100; p.winded=false }
    }
    return;
  }
  
  if(g.sport==='football'){
    // A human keeper may switch apps without closing the room. A live
    // opponent can never take the ball from a keeper's hands.
    if(keeperCountdown(g)===0&&perform(g,g.players[g.ball.owner],'skill')){
      g.notice='门将持球到时 · 自动出球'
    }
    return advanceFootball(g,step)
  }
  const hoops = g.sport === 'basketball';
  for (const p of g.players) {
    const owner = p.slot === g.ball.owner;
    const assisted=hoops&&p.simple&&p.id
    const walkSpeed=assisted?guidePlayer(g,p,step):0
    const braced = hoops && stance(p)
    const sprint = assisted ? p.accelerating : p.sprint && p.energy > 10 && !braced;
    const speed = assisted ? walkSpeed : hoops ? (braced ? (owner ? 1.74 : 2.25) : sprint ? 4.05 : 2.55) * (owner ? .94 : 1) : (sprint ? 6 : 4);
    const norm = Math.max(1, Math.hypot(p.dx, p.dz));
    let ax = p.dx * speed / norm, az = p.dz * speed / norm;
    const active = p.until > g.time;
    const phase = active ? (g.time - p.started) / (p.until - p.started) : 1;
    const attack = hoops ? -1 : p.team ? 1 : -1;
    if (hoops && active) {
      const pulse = Math.sin(Math.PI * phase);
      if (p.pose === 'stepback') {
        ax=p.retreat?p.retreat.x*5.6*pulse:ax*.35
        az=(p.retreat?.z??-attack)*5.6*pulse
      } else if (p.pose === 'dash') {
        ax = p.cutX * (3.5 + 3 * pulse);
        az = p.cutZ * (3.5 + 3 * pulse);
      } else if (p.pose === 'cross') {
        ax = p.hand * (phase < .26 ? -1.2 : 3.85 * pulse) + ax * .26;
        az *= .54;
      } else if (p.pose === 'wrap') {
        ax = p.hand * (phase < .28 ? -1.3 : 4.5*pulse) + .15*ax
        az = az*.58 + attack*1.1*pulse
      } else if (p.pose === 'pump') {
        ax *= .08; az *= .08
      } else if (p.pose === 'hesi') {
        ax *= .12;
        az *= .12;
        if (phase > .58) az += attack * 4;
      } else if (p.pose === 'dunk' || p.pose === 'layup') {
        // Move the actual player to the finish, keeping the landing in play.
        const fl = g.ball.flight;
        if (fl?.from === p.slot && fl.kind===p.pose) {
          const travel=finishTravel(fl,phase)
          const delta=travel-(fl.travel||0)
          fl.travel=travel
          p.x-=fl.x*delta
          p.z+=(fl.tz-fl.z)*delta
        }
        p.vx = p.vz = ax = az = 0;
      } else if (p.pose === 'steal' && !owner) {
        ax *= .16; az *= .16;
      } else if((assisted||!p.id)&&(p.pose==='block'||p.pose==='rebound')){
        // A jumping player keeps a little approach momentum but cannot
        // instantly change direction in the air.
        // Set the take-off velocity once. Preserve the contact response
        // during flight and bend into a short, controlled landing.
        if(phase<.11){
          const scale=Math.min(1,1.55/Math.max(.01,Math.hypot(p.vx,p.vz)))
          ax=p.vx*scale;az=p.vz*scale
        }else if(phase<.85){
          ax=.94*p.vx;az=.94*p.vz
        }else{
          const recover=(phase-.85)/.15
          ax*=recover*.55;az*=recover*.55
        }
      } else if (p.pose === 'shot' || p.pose === 'block') {
        if(assisted&&p.pose==='shot')ax=az=0
        else {ax*=.08;az*=.08}
      }
    }
    if (hoops && p.gather && owner && (!active || p.pose === 'idle')) {
      // Plant both feet on the gather even if an arrow is still down.
      // The braking curve carries the last step, never a stationary glide.
      if(assisted)ax=az=0
      else {ax*=.18;az*=.18}
    }
    
    const reversing = ax*p.vx+az*p.vz<0
    const response = hoops ? 1 - Math.exp(-step * (!ax&&!az ? 30 : reversing ? 22 : 15)) : step * 8;
    if(assisted)movePlayer(p,ax,az,step)
    else {
      p.vx += (ax - p.vx) * response;
      p.vz += (az - p.vz) * response;
    }
    p.x += p.vx * step;
    p.z += p.vz * step;
    
    // Energy
    if (sprint && Math.abs(p.dx) + Math.abs(p.dz) > 0.1) {
      p.energy = Math.max(0, p.energy - step * (assisted ? 14 : hoops ? 10 : 15));
    } else {
      p.energy = Math.min(100, p.energy + step * 8);
    }
    
    if (hoops) {
      const rate=1.36 + Math.min(1,Math.hypot(p.vx,p.vz)/4)*.63 + (braced?.53:0)
      p.beatRate=rate
      p.beat=(p.beat??.5)+rate*step
      if (active && ['cross','wrap'].includes(p.pose)) p.beat=.5
      if(g.time-(p.switchAt??-1)<.32)p.beat=.5
      if (p.beat>1000)p.beat%=1
    }
    // Bounds
    if (p.role === 'keeper') {
      const minZ = p.team === 0 ? 6.5 : -9.5;
      const maxZ = p.team === 0 ? 9.5 : -6.5;
      p.x = Math.max(-2.65, Math.min(2.65, p.x));
      p.z = Math.max(minZ, Math.min(maxZ, p.z));
    } else {
      p.x = Math.max(-6, Math.min(6, p.x));
      p.z = Math.max(-10, Math.min(10, p.z));
    }
    
    // Animation timeout
    if (g.time >= p.until && p.pose !== 'idle') {
      p.pose = 'idle';
    }
  }
  
  if (hoops) {resolveBodies(g,step);checkArc(g)}
  
if(hoops&&g.ball.flight){
  const fl=g.ball.flight
  if(fl.kind==='rebound'){
    contestRebound(g,fl)
    return
  }
  if(fl.kind!=='pass')contestShot(g,fl)
}
if(g.ball.flight){
  const fl=g.ball.flight;
  if(fl.kind==='pass'&&fl.to>=0){const t=g.players[fl.to];fl.tx=t.x;fl.tz=t.z;}
  if(g.time-fl.start>=fl.duration){
    g.ball.flight=null;
    if(fl.kind==='pass'){
      receiveBall(g,g.players[fl.to],g.players[fl.from].team,{kind:'pass',from:fl.from,cut:fl.cut})
      g.notice=fl.cut?'空切接球':fl.passType==='bounce'?'击地传球到位':'传球到位';g.noticeAt=g.time;
    }else{
      g.clock=g.sport==='basketball'?24:16;
      const shooter=g.players[fl.from],defTeam=1-shooter.team,oppK=g.players.find(p=>p.team===defTeam&&p.role==='keeper');
      if(!oppK&&fl.points===0){
        rimBounce(g,fl)
      }else{
          g.score[shooter.team]+=fl.points;g.reset=0.95;
          const df=g.players.filter(p=>p.team===defTeam&&p.role==='field');
          g.ball.owner=df.length>0?df[0].slot:oppK.slot;
          g.notice=(shooter.team===0?'蓝':'橙')+'队得分！'+'+'+fl.points;g.noticeAt=g.time;
          if(g.score[shooter.team]>=(g.sport==='basketball'?11:3)){g.winner=shooter.team;g.reset=5;g.notice=(shooter.team===0?'蓝':'橙')+'队赢得比赛！5秒后再开一局';g.noticeAt=g.time;}
          if (!hoops) resetPositions(g);
          else { g.clearedTeam=null;g.restartAt = g.time + .65; g.reset = g.winner == null ? 2.25 : 5; g.finish = fl; }
        }

    }
  }else{
    if(hoops&&fl.kind==='pass')runShotClock(g,step,g.players[fl.from])
    return
  }
}
for(const p of g.players){if(p.role==='field'){p.x=Math.max(-5.9,Math.min(5.9,p.x));p.z=Math.max(-9.8,Math.min(9.8,p.z));}}
if(hoops&&g.reset<=0&&g.ball.owner>=0)runShotClock(g,step,g.players[g.ball.owner])
}

export function ballPosition(g){
  if(g.sport==='football')return footballBall(g)
  const fl=g.ball.flight;
  if(fl){
    if(fl.kind==='rebound')return reboundPosition(fl,g.time)
    if(fl.kind==='pass')return passPosition(fl,g.time)
    const t=Math.min(1,(g.time-fl.start)/fl.duration);
    let h=0;
    switch(fl.kind){
      case 'shot':h=2.0;break;
      case 'dunk':h=0.9;break;
      case 'layup':h=0.47;break;
    }
    const x=fl.x+(fl.tx-fl.x)*t,z=fl.z+(fl.tz-fl.z)*t;
    const yStart=g.sport==='basketball'?1.5:0.18;
    const yEnd=fl.ty;
    const y=yStart+(yEnd-yStart)*t+4*t*(1-t)*h;
    return{x,y,z};
  }
  const p=g.players[g.ball.owner];
  if(!p)return{x:0,y:g.sport==='basketball'?1.5:0.18,z:0};
  if(g.sport==='basketball'){
    const phase=(g.time*3.5)%1;
    const y=0.23+(1.05-0.23)*4*phase*(1-phase);
    return{x:p.x+p.hand*0.36,y,z:p.z};
  }
}
