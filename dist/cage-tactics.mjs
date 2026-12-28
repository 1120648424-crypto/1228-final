// Times are measured against the room's hit timestamp, not the local animation.
export const parryWindow=185
export const guardWindow=570
export const counterWindow=850
export const practiceBreak=3000
export const knockoutBreak=4000

export function fightStats(){
  return {thrown:0,landed:0,blocks:0,parries:0,dodges:0,counters:0,combos:0,chain:0,best:0}
}

export function defence(p,contact){
  if(p.last>contact)return ''
  if(p.move==='dodge'&&p.dodgeUntil>=contact)return 'dodge'
  if(p.move==='guard'&&p.guardUntil>=contact)
    return contact-p.last<=parryWindow?'parry':'guard'
  return ''
}

const readWindup=180
const defenceGap=level=>1900-level*260

// A trainer can read repeated attacks, but never cancel a committed swing.
// Wait for the visible windup, and leave time to punish a mistaken defence.
export function readRhythm(game,p,move,now){
  const bot=game.bot
  const recent=now-p.previousAt<1700
  const repeat=recent&&p.previousStrike===move
  const restarting=recent&&p.previousStrike==='heavy'&&move==='punch'
  p.repeats=repeat?p.repeats+1:1
  p.previousAt=now
  p.previousStrike=move
  if(!bot?.hp||bot===p||bot.attack)return
  const level=game.sparring.level
  if(now-bot.defendedAt<defenceGap(level))return
  // After a clean J-K, watch the next jab through its recovery. A player
  // who breaks the rhythm can still draw a swing or attack on a new beat.
  const watch=level===3&&!(bot.counterUntil>now)
  if(watch&&restarting&&p.stats.combos>0&&!p.attack.counter)
    bot.next=Math.max(bot.next,p.readyAt+125)
  const predictable=move==='heavy'?p.repeats>=2||level===3||level===2&&p.attack.combo:
    p.repeats>=(level===1?3:2)
  if(!predictable)return
  const reaction=move==='punch'?(level===3?380:360):330-level*37
  const respond=Math.max(now+reaction,bot.readyAt)
  if(respond>=p.contactAt+(move==='punch'?245:0))return
  const next=Math.min(bot.next,respond)
  // An earlier timer must not make the fastest trainer commit before
  // the follow-up can be seen. The same read delay applies below.
  bot.next=watch&&p.attack.combo?Math.max(next,now+readWindup):next
}

const patterns=[
  ['heavy','punch','guard','punch','heavy','dodge','punch','heavy'],
  ['heavy','punch','heavy','dodge','punch','guard','heavy','punch'],
  ['heavy','guard','punch','heavy','punch','dodge','heavy','punch']
]
export function sparringMove(game,now,energy){
  const {bot,sparring, fighters:[player]}=game
  const level=sparring.level
  const pattern=patterns[level-1]
  const i=bot.turn
  const elapsed=now-player.last
  const defenceReady=now-bot.defendedAt>=defenceGap(level)
  const danger=player.attack?.type==='heavy'&&player.attack.at>now&&elapsed>=readWindup
  let move=pattern[i%pattern.length]
  if(bot.counterUntil>now)move='punch'
  else if(defenceReady&&danger)move=level>1?'dodge':'guard'
  else if(defenceReady&&player.previousStrike==='punch'&&player.repeats>=(level===1?3:2)&&elapsed<650)move='guard'
  else if(i===0)move='heavy'
  else if(bot.comboUntil>now&&level>1)move='heavy'
  else if(move==='guard'||move==='dodge'){
    if(!defenceReady||player.previousAt==null||now-player.previousAt>2600)move='punch'
  }
  if(move==='heavy'&&energy<32||move==='dodge'&&energy<18)move='punch'
  return move
}

export function sparringWindup(level,move){
  return move==='heavy'?[860,760,675][level-1]:[335,295,245][level-1]
}
export function sparringPause(bot,level,move){
  if(move==='guard'||move==='dodge')return move==='guard'?745:565
  if(move==='punch'&&level>1&&bot.attack?.counter)return 470
  if(move==='punch'&&level>1&&bot.turn%3===2)return 675
  return (move==='heavy'?1750:1390)-100*(level-1)+[0,115,-65,180][bot.turn%4]
}
