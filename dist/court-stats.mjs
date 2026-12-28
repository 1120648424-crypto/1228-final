// Observe transitions on the authoritative simulation, including CPU turns
// and dribble actions between ticks. Only the totals travel with snapshots.
const state=new WeakMap()
const line=()=>({shots:0,made:0,passes:0,complete:0,boards:0,stops:0,saves:0,assists:0})
export function trackCourt(g) {
  let prev=state.get(g)
  const owner=g.players[g.ball.owner],fl=g.ball.flight
  if(!prev||(prev.ended&&g.winner==null)){
    g.stats=[line(),line()]
    g.startedAt=g.time
    prev={score:[0,0],lastPass:null}
    state.set(g,prev)
  }
  const next=fl!==prev.flight
  if(next&&fl){
    const row=g.stats[g.players[fl.from].team]
    if(fl.kind==='pass'&&!fl.loose)row.passes++
    else if(['kick','shot','dunk','layup'].includes(fl.kind))row.shots++
  }
  for(let team=0;team<2;team++){
    if(g.score[team]>prev.score[team]){
      const row=g.stats[team],shot=g.finish??prev.flight
      row.made++
      if(shot&&(Number.isInteger(shot.assist)||(shot.kind==='kick'&&prev.lastPass?.to===shot.from&&shot.start-prev.lastPass.at<=3)))row.assists++
      prev.lastPass=null
    }
    prev.score[team]=g.score[team]
  }
  if(owner&&!g.finish&&!(g.reset>0)&&g.violationAt!==g.time){
    const row=g.stats[owner.team],old=prev.flight
    if(old&&next){
      const rival=owner.team!==g.players[old.from].team
      if(old.kind==='rebound')row.boards++
      else if(old.kind==='pass'&&!old.loose&&old.to===owner.slot){
        row.complete++
        prev.lastPass={to:owner.slot,at:g.time}
      }else if(rival&&!old.loose){
        if(old.kind==='kick'&&owner.role==='keeper')row.saves++
        else row.stops++
        prev.lastPass=null
      }
    }else if(prev.team!=null&&prev.team!==owner.team&&!prev.reset){
      // A time violation also switches owners, but is not a steal.
      if(owner.pose==='steal'||g.notice==='抢断')row.stops++
      prev.lastPass=null
    }
    if(prev.lastPass&&prev.lastPass.to!==owner.slot)prev.lastPass=null
  }
  if(fl?.kind==='rebound'||fl?.loose||g.reset>0||g.violationAt===g.time)prev.lastPass=null
  prev.flight=fl
  prev.team=owner?.team
  prev.ended=Number.isInteger(g.winner)
  prev.reset=g.reset>0
}

