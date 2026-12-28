// Deterministic local simulation, without rendering, network or browser input.
// node tests/manual/benchmark_hoops.mjs [--arena /path/to/another/build]
// A trial starts a fresh court. A trial can contain several first-to-11 games.
import {parseArgs} from 'node:util'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const {values:args}=parseArgs({options:{
  arena:{type:'string'},seed:{type:'string',default:'21'},
  trials:{type:'string',default:'12'},seconds:{type:'string',default:'180'}
}})
const seed=Number(args.seed),trials=Number(args.trials),seconds=Number(args.seconds)
for(const x of [seed,trials,seconds]){
  if(!Number.isSafeInteger(x)||x<1||x>0xffffffff)throw Error('Use positive 32-bit integers')
}
const root=args.arena?pathToFileURL(resolve(args.arena,'dist')+'/'):new URL('../../dist/',import.meta.url)
const {createCourt,advanceCourt}=await import(new URL('court-world.mjs',root))
const {coach}=await import(new URL('court-cpu.mjs',root))
const {outsideArc}=await import(new URL('hoops-half.mjs',root))
const totals={shots:0,threes:0,twoPointJumpers:0,layups:0,dunks:0,made:0,blocks:0,
  assisted:0,passes:0,intercepted:0,steals:0,rebounds:0,offensiveRebounds:0,
  jumpingRebounds:0,wins:0,shotClockViolations:0}
const actions={bouncePasses:0,leadPasses:0,cut:0,catch:0,floater:0,putback:0,tips:0}
function run(){
  const g=createCourt('basketball')
  let passer
  for(let i=0;i<seconds*40;i++){
    const old=g.ball.flight,holder=g.players[g.ball.owner]
    if(i%2===0)coach(g)
    advanceCourt(g,.025)
    const flight=g.ball.flight,owner=g.players[g.ball.owner]
    if(!!owner===!!flight)throw Error('Possession and flight must be exclusive')
    for(const p of g.players){
      if(!Number.isFinite(p.x+p.z+p.vx+p.vz+p.energy)||Math.abs(p.x)>5.831||p.z< -9.731||p.z>-.179)
        throw Error('Invalid player state')
    }
    if(flight!==old&&flight&&flight.kind!=='rebound'){
      if(flight.kind==='pass'){
        totals.passes++
        if(flight.passType==='bounce')actions.bouncePasses++
        if(flight.passType==='lead')actions.leadPasses++
      }else{
        totals.shots++
        if(flight.kind==='dunk')totals.dunks++
        else if(flight.kind==='layup')totals.layups++
        else if(outsideArc(flight))totals.threes++
        else totals.twoPointJumpers++
        if(Object.hasOwn(actions,flight.play))actions[flight.play]++
        if(flight.tip)actions.tips++
      }
    }
    if(holder&&owner&&owner.team!==holder.team){
      if(g.notice.includes('超时'))totals.shotClockViolations++
      else totals.steals++
      passer=null
    }
    if(!old||old===flight)continue
    if(old.kind==='pass'){
      if(owner?.slot===old.to)passer={target:old.to,at:g.time}
      else{
        if(g.notice.includes('超时'))totals.shotClockViolations++
        else totals.intercepted++
        passer=null
      }
    }else if(old.kind==='rebound'){
      totals.rebounds++
      if(owner.team===g.players[old.from].team)totals.offensiveRebounds++
      if(owner.pose==='rebound')totals.jumpingRebounds++
    }else{
      if(g.finish===old){
        totals.made++
        if(g.winner!=null)totals.wins++
        if(passer?.target===old.from&&old.start-passer.at<=2.5)totals.assisted++
      }else if(owner)totals.blocks++
      passer=null
    }
  }
}

const original=Math.random
let current=seed
try{
  Math.random=()=>((current=(Math.imul(current,1664525)+1013904223)>>>0)/4294967296)
  for(let i=0;i<trials;i++)run()
}finally{Math.random=original}
console.log(JSON.stringify({seed,trials,secondsPerTrial:seconds,physicsHz:40,coachHz:20,totals,actions},null,2))
