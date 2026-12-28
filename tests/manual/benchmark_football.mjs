// Local simulation only. Each trial starts a new court and can include
// multiple first-to-three games. Team 0 takes the first kickoff.
// node tests/manual/benchmark_football.mjs [--arena /path/to/another/build]
// node tests/manual/benchmark_football.mjs --trials 100 --seconds 180
import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const {values:args}=parseArgs({options:{
  arena:{type:'string'},seed:{type:'string',default:'719'},
  trials:{type:'string',default:'32'},seconds:{type:'string',default:'180'}
}})
const seed=Number(args.seed),trials=Number(args.trials),seconds=Number(args.seconds)
for(const x of [seed,trials,seconds]){
  if(!Number.isSafeInteger(x)||x<1||x>0xffffffff)throw Error('Use positive 32-bit integers')
}
const root=args.arena?pathToFileURL(resolve(args.arena,'dist')+'/'):new URL('../../dist/',import.meta.url)
const {createCourt,advanceCourt,ballPosition}=await import(new URL('court-world.mjs',root))
const {coach}=await import(new URL('court-cpu.mjs',root))

const seedStride=179,hz=20
const team=()=>({
  passes:0,completedPasses:0,interceptedPasses:0,loosePasses:0,pendingPasses:0,
  keeperThrows:0,completedThrows:0,pendingThrows:0,ownRecoveries:0,lostLooseBalls:0,pendingLooseBalls:0,
  shots:0,goals:0,misses:0,shotsSaved:0,shotsBlocked:0,pendingShots:0,
  tackles:0,interceptions:0,saves:0,blocks:0,blocksStartedAtKick:0,wins:0
})
const teams=[team(),team()]
const checks={playerOutOfBounds:0,liveBallOutOfBounds:0,nonFinite:0,invalidPossession:0,
  unexpectedTransitions:0,scoreMismatch:0}
let maxHoldTicks=0,maxLooseTicks=0,scorelessTrials=0,scoreboardGoals=0

// Check at both decision and integration boundaries. The measured pitch is
// 12 x 20 m. The ball may legitimately leave it after a goal or a wide shot.
function validate(g){
  const {owner,flight}=g.ball
  const valid=flight?
    owner===-1&&!g.finish&&g.players[flight.from]&&
      (flight.kind==='kick'||flight.kind==='pass'&&flight.from!==flight.to&&
        g.players[flight.to]?.team===g.players[flight.from].team):
    Number.isInteger(owner)&&g.players[owner]&&(!g.finish||g.reset>0)
  if(!valid){checks.invalidPossession++;return false}
  for(const p of g.players){
    if(!Number.isFinite(p.x+p.z+p.vx+p.vz+p.energy))checks.nonFinite++
    const z=p.team?-p.z:p.z
    if(p.role==='keeper'?Math.abs(p.x)>2.650001||z<6.499999||z>9.500001:
        Math.abs(p.x)>5.900001||Math.abs(p.z)>9.800001)checks.playerOutOfBounds++
  }
  const b=ballPosition(g)
  if(!Number.isFinite(b.x+b.y+b.z))checks.nonFinite++
  if(!g.finish&&(Math.abs(b.x)>6.000001||Math.abs(b.z)>10.000001))checks.liveBallOutOfBounds++
  return true
}

function run(trial){
  let state=(seed+Math.imul(trial,seedStride))>>>0
  Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)
  const g=createCourt('football'),players=g.players
  let old=null,owner=players[g.ball.owner],loose=false,hold=0,free=0
  const initial=scoreboardGoals
  // Both versions advance AI at 20 Hz, then integrate two 25 ms substeps.
  // An AI can win possession inside coach(), before the physics handles it.
  function observe(){
    if(!validate(g))return false
    const f=g.ball.flight,p=players[g.ball.owner]
    if(old&&old.kind==='pass'){
      const a=teams[players[old.from].team]
      // A missed pass changes the existing flight in place. It can also be
      // picked up in the second substep of the very same server tick.
      if(old.loose&&!loose){a.loosePasses++;loose=true}
    }
    if(old&&old!==f){
      const from=players[old.from],a=teams[from.team]
      if(!p){checks.unexpectedTransitions++}
      else if(old.kind==='pass'){
        if(loose){
          if(p.team===from.team)a.ownRecoveries++
          else a.lostLooseBalls++
        }else if(p.slot===old.to){
          a.completedPasses++
          if(from.role==='keeper')a.completedThrows++
        }else if(p.team!==from.team){
          a.interceptedPasses++
          teams[p.team].interceptions++
        }else checks.unexpectedTransitions++
      }else if(g.finish===old){
        // A wide kick also returns possession to the keeper. It is a goal
        // kick, not a save. Count a scored finish only on this transition.
        if(old.points===1){
          a.goals++
          if(g.winner===from.team)a.wins++
        }else if(old.points===0)a.misses++
        else checks.unexpectedTransitions++
      }else if(p.team===from.team)checks.unexpectedTransitions++
      else if(p.role==='keeper'){a.shotsSaved++;teams[p.team].saves++}
      else{
        a.shotsBlocked++
        teams[p.team].blocks++
        // A run of same-tick blocks on one side can reveal a slot-order bias.
        if(p.started===old.start)teams[p.team].blocksStartedAtKick++
      }
    }
    if(f&&f!==old){
      if(owner?.slot!==f.from)checks.unexpectedTransitions++
      const from=players[f.from],a=teams[from.team]
      loose=false
      if(f.kind==='pass'){
        a.passes++
        if(from.role==='keeper')a.keeperThrows++
      }else a.shots++
    }
    if(owner&&p&&owner.slot!==p.slot){
      if(owner.team!==p.team&&p.pose==='steal'&&!g.finish&&g.reset<=0)teams[p.team].tackles++
      else checks.unexpectedTransitions++
    }
    if(owner!==p||g.reset>0)hold=0
    old=f;owner=p
    return true
  }
  for(let i=0;i<seconds*hz;i++){
    const blue=g.score[0],orange=g.score[1]
    coach(g)
    if(!observe())return
    if(owner&&g.reset<=0)maxHoldTicks=Math.max(maxHoldTicks,++hold)
    free=old?.loose?free+1:0
    maxLooseTicks=Math.max(maxLooseTicks,free)
    advanceCourt(g,1/hz)
    if(!observe())return
    scoreboardGoals+=Math.max(0,g.score[0]-blue)+Math.max(0,g.score[1]-orange)
  }
  if(old){
    const a=teams[players[old.from].team]
    if(old.kind==='kick')a.pendingShots++
    else if(old.loose)a.pendingLooseBalls++
    else{
      a.pendingPasses++
      if(players[old.from].role==='keeper')a.pendingThrows++
    }
  }
  if(initial===scoreboardGoals)scorelessTrials++
}

const original=Math.random
try{for(let i=0;i<trials;i++)run(i)}finally{Math.random=original}
const totals=Object.fromEntries(Object.keys(teams[0]).map(k=>[k,teams[0][k]+teams[1][k]]))
for(const [i,a] of teams.entries()){
  const opp=teams[1-i]
  if(a.passes!==a.completedPasses+a.interceptedPasses+a.loosePasses+a.pendingPasses||
     a.loosePasses!==a.ownRecoveries+a.lostLooseBalls+a.pendingLooseBalls||
     a.shots!==a.goals+a.misses+a.shotsSaved+a.shotsBlocked+a.pendingShots||
     a.interceptedPasses!==opp.interceptions||a.shotsSaved!==opp.saves||a.shotsBlocked!==opp.blocks)
    checks.unexpectedTransitions++
}
if(totals.goals!==scoreboardGoals)checks.scoreMismatch++
// A pass is complete only when the intended receiver gains direct control.
// Exclude unfinished flights at the fixed horizon from outcome percentages.
const pct=(n,d)=>d?Math.round(10000*n/d)/100:null
const rates={completedPassPct:pct(totals.completedPasses,totals.passes-totals.pendingPasses),
  completedFieldPassPct:pct(totals.completedPasses-totals.completedThrows,
    totals.passes-totals.keeperThrows-totals.pendingPasses+totals.pendingThrows),
  goalsPerShotPct:pct(totals.goals,totals.shots-totals.pendingShots),
  blueGoalSharePct:pct(teams[0].goals,totals.goals),blueWinSharePct:pct(teams[0].wins,totals.wins)}
const timing={longestHoldSec:maxHoldTicks/hz,longestLooseSec:maxLooseTicks/hz,scorelessTrials}
console.log(JSON.stringify({seed,seedStride,trials,secondsPerTrial:seconds,coachHz:hz,physicsHz:2*hz,
  totals,blue:teams[0],orange:teams[1],rates,timing,checks},null,2))
if(Object.values(checks).some(Boolean))process.exitCode=1
