import {combatants} from './minigame-rules.mjs'
import {defence} from './cage-tactics.mjs'

const clamp=x=>Math.max(0,Math.min(1,x))
function ramp(x,a,b){
  const u=clamp((x-a)/(b-a))
  return u*u*(3-2*u)
}
const pulse=(x,a,b,c,d)=>ramp(x,a,b)*(1-ramp(x,c,d))
const delta=a=>Math.atan2(Math.sin(a),Math.cos(a))

// All cues use the server's contact time. In particular the training partner
// winds up longer than a human and the recovery outlives the attack record.
function action(p,events,time){
  const attack=p.attack||events.find(e=>e.actor===p.id&&e.at>=p.last&&e.type===p.move)
  const hit=events.find(e=>e.target===p.id&&!e.dodged&&!e.blocked)
  const caught=events.find(e=>e.target===p.id&&e.blocked)
  const turned=events.find(e=>e.actor===p.id&&e.parried)
  const evade=events.find(e=>e.target===p.id&&e.dodged)
  const heavy=attack?.type==='heavy'
  const counter=!!attack?.counter
  const contact=p.contactAt??attack?.at
  const elapsed=time-p.last
  const age=time-contact
  const wind=Math.max(1,contact-p.last)
  const recover=heavy?345:173
  const striking=!!attack && age<recover && elapsed>=0 && p.hp>0
  const drive=heavy?Math.min(224,wind*.48):wind*.83
  // A jab leaves the guard directly. Only the rear hand makes a full windup.
  const load=striking?(heavy?1:.26)*pulse(elapsed,0,(wind-drive)*.95,wind-drive,wind-9):0
  const step=striking?pulse(age,-drive*1.16,-12,24,recover):0
  const reach=striking?pulse(age,-drive*(heavy?.72:.85),-2,12,recover*(heavy?.7:.85)):0
  const turn=striking?pulse(age,-drive,-9,12,recover*.88):0
  const recoverGuard=striking?pulse(age,12,recover*.39,recover*.58,recover):0
  const impact=hit?time-hit.at:Infinity
  const recoil=pulse(impact,0,hit?.type==='heavy'?93:62,99,hit?.type==='heavy'?450:286)
  const shock=recoil*(hit?.type==='heavy'?1:.57)
  const evaded=evade?pulse(time-evade.at,-110,0,35,230):0
  const dodging=p.move==='dodge'&&p.dodgeUntil>p.last
  const duck=dodging?pulse(elapsed,0,119,p.dodgeUntil-p.last-93,p.dodgeUntil-p.last+82):0
  const slip=Math.max(duck,evaded)*(1-turn)
  const raised=p.move==='guard'&&p.guardUntil>p.last?
    pulse(elapsed,0,88,p.guardUntil-p.last-40,p.guardUntil-p.last+90):0
  const catchAge=caught?time-caught.at:Infinity
  const brace=pulse(catchAge,0,56,72,222)
  const cover=Math.max(raised,pulse(catchAge,-105,0,83,263))*(1-turn)
  const stun=turned?pulse(time-turned.at,0,85,151,434):0
  const fall=p.hp<=0?ramp(time-p.koAt,42,610):0
  return {p,heavy,counter,cover,brace,stun,blocked:!!attack?.blocked,combo:!!attack?.combo,side:heavy?1:-1,
    impact:!p.attack&&!attack?.dodged?attack:null,
    target:striking?attack.target:null,missed:!!attack?.dodged,
    contact,step,load,reach,turn,slip,shock,fall,recoverGuard,
    fold:p.hp<=0?pulse(time-p.koAt,0,192,249,539):0,
    open:0,breath:Math.sin(time*.0057+p.slot*1.91)}
}

// Lay everybody out first. Neither the order of rendering nor a previous
// frame's target position can change where a punch lands.
export function cageFrame(game,time){
  const events=game.impacts?.length?[...game.impacts].sort((a,b)=>b.at-a.at):game.impact?[game.impact]:[]
  const roster=combatants(game)
  const actors=roster.map((p,i)=>{
    const a=action(p,events,time)
    const win=events.find(e=>e.ko&&e.actor===p.id)
    a.win=win&&p.hp>0&&roster.every(other=>other===p||other.hp<=0)?
      pulse(time-win.at,475,860,2030,2660):0
    // Offset the four corners so the near fighter doesn't mask the far one.
    const angle=roster.length===2?(i*2-1)*Math.PI/2:(p.slot-1)*Math.PI/2+.37
    const radius=roster.length===2?.579:.701
    const x=Math.sin(angle)*radius,z=Math.cos(angle)*radius
    return {...a,x,z,homeX:x,homeZ:z,yaw:Math.atan2(-x,-z)}
  })
  const at=id=>actors.find(a=>a.p.id===id)
  for(const a of actors){
    a.rival=at(a.target)
    const incoming=actors.find(b=>b.target===a.p.id)
    const face=a.rival||incoming
    if(face){
      const yaw=Math.atan2(face.homeX-a.homeX,face.homeZ-a.homeZ)
      const cue=a.rival?a:incoming
      const focus=Math.min(1,cue.step*1.5+cue.load)
      a.yaw+=delta(yaw-a.yaw)*focus*(1-a.fall)
    }
    if(a.rival){
      const response=a.p.attack&&defence(a.rival.p,a.contact)
      a.missed ||= response==='dodge'
      a.blocked ||= response==='parry'||response==='guard'
      if(a.missed){
        const start=Math.max(a.rival.p.last,a.contact-97)
        const before=ramp(time,start,Math.max(start+1,a.contact))
        a.rival.slip=Math.max(a.rival.slip,before*a.reach)
      }else if(a.blocked){
        a.rival.cover=Math.max(a.rival.cover,a.reach)
      }else a.rival.open=Math.max(a.rival.open,a.reach)
    }
  }
  for(const a of actors){
    // Turn to the crowd so the raised gloves frame the winner's face.
    if(a.win)a.yaw+=delta(-a.yaw)*.78*a.win
    const side=a.p.slot<2?1:-1
    const lateral=side*(.174*a.slip-.035*a.shock+(a.counter?.063*a.step:0))
    const back=.047*a.load+.102*a.slip+.106*a.shock+.20*a.fall+.024*a.cover+.048*a.brace+.07*a.stun
    const x=Math.sin(a.yaw),z=Math.cos(a.yaw)
    a.x+=z*lateral-x*back
    a.z-=x*lateral+z*back
    a.lean=side
  }
  // A long target needs a lead-foot step. Simultaneous attacks share the
  // closure, so two heavy crosses can't drive both chests through each other.
  const pairs=[]
  for(let i=0;i<actors.length;i++)for(let j=i+1;j<actors.length;j++){
    const a=actors[i],b=actors[j]
    const aa=a.rival===b?a.step:0, bb=b.rival===a?b.step:0
    const gap=Math.hypot(a.homeX-b.homeX,a.homeZ-b.homeZ)
    const desired=.947+.028*Math.min(aa,bb)
    const amount=Math.max(aa,bb)
    const miss=(aa&&a.missed)||(bb&&b.missed)
    // Close only the distance of the step. Using the home gap as a hard
    // limit erased the windup and dragged the attacker along with the hit.
    const current=Math.hypot(a.x-b.x,a.z-b.z)
    const limit=current-Math.max(0,gap-desired)*amount
    pairs.push({a,b,amount,limit:miss?Infinity:limit,
      share:aa+bb>0 ? .15+.7*aa/(aa+bb) : .5})
    if(miss){
      const step=Math.max(0,gap-.93)*amount
      const striker=aa?a:b
      striker.x+=Math.sin(striker.yaw)*step
      striker.z+=Math.cos(striker.yaw)*step
    }
  }
  // Finish with separation only. Two simultaneous combinations can ask
  // the same fighter to close on two different opponents.
  for(let n=0;n<8;n++)for(const {a,b,amount,limit,share} of pairs){
    const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)
    const min=(a.fall||b.fall) ? .75 : .70
    const correction=d<min?d-min:n<5&&amount&&d>limit?d-limit:0
    if(!correction||d<.001)continue
    const shift=correction/d
    const part=correction>0?share:.5
    a.x+=dx*shift*part;a.z+=dz*shift*part
    b.x-=dx*shift*(1-part);b.z-=dz*shift*(1-part)
  }
  return actors
}
