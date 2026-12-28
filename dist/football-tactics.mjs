import {passLead} from './football-motion.mjs'

// Separate the space to receive from the space to pass. A free player
// behind a defender may still need to change their run to show for the ball.
export function passingLane(g,p,end){
  const x=end.x-p.x,z=end.z-p.z
  const squared=x*x+z*z
  let lane=6,space=6
  for(const d of g.players){
    if(d.team===p.team)continue
    const t=((d.x-p.x)*x+(d.z-p.z)*z)/Math.max(.01,squared)
    space=Math.min(space,Math.hypot(end.x-d.x-d.vx*.18,end.z-d.z-d.vz*.18))
    // An overarm throw clears a field player's feet in the first half.
    if(t<.05||t>.96||(p.role==='keeper'&&t<.61))continue
    const lead=.07+.13*t
    lane=Math.min(lane,Math.hypot(d.x+d.vx*lead-p.x-t*x,d.z+d.vz*lead-p.z-t*z))
  }
  return {lane,space}
}

// A deliberate direction takes priority. From the goal, with no direction
// held, pick an unobstructed outlet instead of always throwing to slot zero.
export function footballOutlet(g,p){
  let best,score=-Infinity
  const input=Math.hypot(p.dx,p.dz)
  for(const q of g.players){
    if(q.slot===p.slot||q.team!==p.team)continue
    const x=q.x-p.x,z=q.z-p.z
    const alignment=input>.1?(p.dx*x+p.dz*z)/(input*Math.max(.01,Math.hypot(x,z))):0
    let quality=alignment
    if(p.role==='keeper'){
      const {lane,space}=passingLane(g,p,passLead(p,q))
      const clear=Math.min(2,lane)*.54+Math.min(3,space)*.44+(q.id?.35:0)
      quality+=clear*(input>.1?.055:1)
    }else if(q.role==='keeper')quality-=.32
    if(quality>score){score=quality;best=q}
  }
  return best
}

// A return run belongs to the pass, not the player's permanent role. Keep
// tactical memory local to the simulation and out of network snapshots.
const runs=new WeakMap()
export function rememberRun(g,fl){
  const passer=g.players[fl.from],mate=g.players[fl.to]
  if(passer.role!=='field'||mate.role!=='field')return
  if(runs.get(passer)?.start===fl.start)return
  runs.set(passer,{start:fl.start,mate,until:fl.start+fl.duration+1.23})
}

export function returningRun(g,p,mate){
  const run=runs.get(p)
  return run?.mate===mate&&run.until>g.time&&p.receivedAt<run.start
}

// Start wide, then either overlap a tight marker, show short or cut inside.
// Commit to the chosen run for a few steps to avoid oscillating from one
// side of the defender to the other as the two lanes change in quality.
const choices=new WeakMap()
export function supportRun(g,p,carrier){
  const last=choices.get(p)
  const overlap=returningRun(g,p,carrier)
  if(last?.carrier===carrier&&last.overlap===overlap&&g.time<last.until)return last
  const dir=p.team?1:-1
  const side=Math.abs(carrier.x)<1.48?(Math.sign(p.x)||1):-Math.sign(carrier.x)
  const depth=Math.min(7.28,carrier.z*dir+(overlap?4.24:3.04))
  let best
  const consider=(width,advance,bias)=>{
    const x=side*width,z=dir*Math.min(7.35,depth+advance)
    const {lane,space}=passingLane(g,carrier,{x,z})
    const score=Math.min(2,lane)*.65+Math.min(2.1,space)+bias-.10*Math.hypot(p.x-x,p.z-z)
    if(!best||score>best.score)best={x,z,score,overlap,carrier,until:g.time+.36}
  }
  consider(Math.abs(depth)>5.8?2.43:3.76,0,.78)
  if(best.score<3.3){
    consider(4.87,.46,0)
    consider(1.78,.87,.09)
    if(!overlap)consider(3.9,-1.89,-.11)
  }
  choices.set(p,best)
  return best
}
