import {RIM_Z,HALF_LIMIT} from './hoops-half.mjs'
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const between = (n) => clamp(n, 0, 1)

export function stance(p) {
  return !!p.brace && p.energy > 4 && !p.gather && p.pose === 'idle'
}

// Contact normals point from the player into the opponent. Only a defender
// between the ball and the hoop can take away a lane. Trailing arms count less.
export function coverage(g, p) {
  const dz = RIM_Z-p.z
  const length = Math.max(.01, Math.hypot(p.x, dz))
  let pressure = 0, lane = 0
  for (const q of g.players) {
    if (q.team === p.team) continue
    const x = q.x-p.x, z = q.z-p.z
    const d = Math.max(.01, Math.hypot(x,z))
    const front = between((dz*z-p.x*x)/(d*length))
    const contest = q.pose === 'block' ? .55 : stance(q) ? .2 : 0
    pressure = Math.max(pressure, between((2.55-d)/1.9)*(.35+.65*front+contest))
    lane = Math.max(lane, between((1.65-d)/.7)*front*(stance(q) ? 1.3 : .94))
  }
  return {pressure:between(pressure),lane:between(lane)}
}

function bounds(p) {
  p.x = clamp(p.x,-5.83,5.83)
  p.z = clamp(p.z,-9.73,HALF_LIMIT)
  if(Math.abs(p.x)>=5.83 && p.x*p.vx>0)p.vx=0
  if((p.z<=-9.73&&p.vz<0)||(p.z>=HALF_LIMIT&&p.vz>0))p.vz=0
}

function resist(p, nx, nz, owner) {
  if(p.pose==='dunk'||p.pose==='layup')return 2.8
  if(p.pose==='steal' && !owner)return .65
  const set = between(1 - Math.max(0,Math.hypot(p.vx,p.vz)-.45)/3.1)
  // A planted stance on the baseline should be just as effective as one
  // facing the top of the key. Glancing contact catches only one shoulder.
  const rz=p.z-RIM_Z
  const goalSide = between((p.x*nx+rz*nz)/Math.max(.25,Math.hypot(p.x,rz)))
  const stamina = .64+.36*p.energy/100
  if(owner)return stamina * (stance(p)?2.45:p.pose==='dash'?1.48:1)
  return stamina * (1+goalSide*(set*1.15+(stance(p)?2+set*3.25:0)))
}

function register(contacts,p,other,nx,nz,load,impact,slide){
  // Retain the dominant side until a second contact is clearly stronger.
  // A double team should not flip the shoulders every simulation tick.
  const same=p.bodyLoad>0 && nx*p.bodyX+nz*p.bodyZ>.8
  const priority=load+(same?.09:0)
  if((contacts[p.slot]?.priority??0)<priority)
    contacts[p.slot]={nx,nz,load,impact,slide,priority,braced:stance(other)}
}

function react(p,hit,dt){
  // Impact is brief. A sustained lean should never repeat the initial jolt.
  const impact=Math.max(0,(p.bodyImpact||0)-dt*5.5)
  p.bodyImpact=Math.max(impact,hit?.impact||0)
  const slide=hit?.slide||0
  p.bodySlide=slide+((p.bodySlide||0)-slide)*Math.exp(-dt*24)
  if(Math.abs(p.bodySlide)<.001)p.bodySlide=0
  if(!hit){
    p.bodyLoad=Math.max(0,(p.bodyLoad||0)-dt*7)
    return
  }
  const previous=p.bodyLoad||0
  const decay=Math.exp(-dt*(hit.load>previous?38:13))
  p.bodyLoad=Math.max(hit.impact,hit.load+(previous-hit.load)*decay)
  p.metBrace=hit.braced
  p.bodyX=hit.nx
  p.bodyZ=hit.nz
}

// During the last 14 cm before contact, brake only the player moving into
// the lane. Do not shove a stationary defender or damp lateral footwork.
function approach(p,nx,nz,softness){
  const into=Math.max(0,p.vx*nx+p.vz*nz)
  p.vx-=nx*into*softness
  p.vz-=nz*into*softness
}

// All contacts are resolved in the server's half-court coordinates.
export function resolveBodies(g, dt) {
  const players = g.players
  const contacts=[]
  for(const p of players) {
    const width=stance(p)?.09:0
    p.pad=(p.pad||0)+(width-(p.pad||0))*(1-Math.exp(-17*dt))
    bounds(p)
  }
  for(let pass=0;pass<24;pass++) {
    let solved = true
    for(let i=0;i<players.length;i++) for(let j=i+1;j<players.length;j++) {
      const a=players[i], b=players[j]
      const dx=b.x-a.x, dz=b.z-a.z, d=Math.hypot(dx,dz)
      const opposing=a.team!==b.team
      const gap=opposing ? .77+Math.max(a.pad,b.pad) : .65
      const drive=opposing&&(a.slot===g.ball.owner||b.slot===g.ball.owner)
      if(d>=gap && (pass||!drive||d>=gap+.14)) continue
      // Co-located players need distinct separation axes in a packed corner.
      const fallback=(i*players.length+j)*2.39996323
      const nx=d>1e-6?dx/d:Math.cos(fallback), nz=d>1e-6?dz/d:Math.sin(fallback)
      const normal=(a.vx-b.vx)*nx+(a.vz-b.vz)*nz
      const closing=Math.max(0,normal)
      const touching=gap-d>1e-6 || (d<=gap && closing>1e-6)
      let bump=0
      if(opposing && !pass){
        const squeeze=between(1-(d-gap)/.14)
        const lateral=(a.vz-b.vz)*nx-(a.vx-b.vx)*nz
        if(!touching && closing>0){
          const brake=(1-Math.exp(-dt*14))*squeeze
          approach(a,nx,nz,brake)
          approach(b,-nx,-nz,brake)
        }
        if(touching || closing>0 || (normal>-.35&&Math.abs(lateral)>.4)){
          // Rebound only on a fresh hard collision, not on continuing pressure.
          const sustained=a.bodyLoad>.22 && nx*a.bodyX+nz*a.bodyZ>.8
          if(touching&&!sustained)bump=between((closing-1.55)/2.4)
          const load=touching ? between(.29+.22*closing) : .18*squeeze
          const slide=clamp(lateral/3.4,-1,1)*squeeze
          register(contacts,a,b,nx,nz,load,bump,slide)
          register(contacts,b,a,-nx,-nz,load,bump,slide)
        }
      }
      if(!touching)continue
      if(gap-d>.0005)solved=false
      // Weight the initial hit by stance. Subsequent passes only distribute
      // residual overlap so a packed group can settle against a boundary.
      const ma=pass?1:resist(a,nx,nz,a.slot===g.ball.owner)
      const mb=pass?1:resist(b,-nx,-nz,b.slot===g.ball.owner)
      const wa=mb/(ma+mb), wb=1-wa
      const impulse=closing+Math.min(.46,.12*closing)*bump
      a.vx-=nx*impulse*wa; a.vz-=nz*impulse*wa
      b.vx+=nx*impulse*wb; b.vz+=nz*impulse*wb
      // Transfer the part of the correction lost at the sidelines.
      const ox=a.x, oz=a.z, bx=b.x, bz=b.z
      a.x-=nx*(gap-d)*wa; a.z-=nz*(gap-d)*wa
      bounds(a)
      const rest=gap-d-((ox-a.x)*nx+(oz-a.z)*nz)
      b.x+=nx*rest; b.z+=nz*rest
      bounds(b)
      const missing=rest-((b.x-bx)*nx+(b.z-bz)*nz)
      a.x-=nx*missing; a.z-=nz*missing
      bounds(a)
    }
    if(solved)break
  }
  for(const p of players)react(p,contacts[p.slot],dt)
}
