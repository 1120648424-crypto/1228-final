import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createMiniGame,advanceFight,applyMiniGame,nextFightEvent} from '../dist/minigame-rules.mjs'

const start=10000
function practice(level){
  const game=createMiniGame(),player={id:'solo',name:'Solo'}
  function advance(at){
    let due
    while((due=nextFightEvent(game))<=at)advanceFight(game,due)
  }
  function send(command,at){
    advance(at)
    return applyMiniGame(game,player,'esports',command,{},at)
  }
  assert.equal(send('join',start),204)
  game.sparring.level=level
  return {game,me:game.fighters[0],bot:game.bot,advance,send}
}

function thirdJab(jab){
  const room=practice(3)
  for(const [i,ms] of [309,649,1682,2147,jab].entries())
    assert.equal(room.send(i%2?'heavy':'punch',start+ms),204)
  assert.equal(room.me.stats.combos,1)
  return room
}

test('a fast trainer waits to see the repeated follow-up even across an earlier attack timer',()=>{
  for(const jab of [3060,3222]){
    const {game,me,bot,send,advance}=thirdJab(jab)
    const heavy=start+jab+413
    assert.equal(send('heavy',heavy),204)
    assert.equal(me.attack.combo,true)
    advance(heavy+179)
    assert.equal(bot.attack,undefined)
    assert.notEqual(bot.move,'dodge')
    advance(me.attack.at)
    assert.equal(game.impact.dodged,true)
    assert.equal(game.impact.damage,0)
  }
})

test('a change of rhythm draws a real commitment which a delayed K can still punish',()=>{
  const {game,me,bot,send,advance}=thirdJab(3222)
  advance(start+3800)
  const swing=bot.attack
  assert.equal(swing.type,'heavy')
  assert.equal(send('heavy',start+3800),204)
  assert.equal(bot.attack,swing)
  advance(me.attack.at)
  assert.equal(game.impact.combo,true)
  assert.equal(game.impact.damage,30)
  assert.equal(me.stats.combos,2)
})

// Replay independent human input cadences, using identical inputs at each
// level. Every tap is at least 190 ms apart, so an early buffered command
// always resolves before the next tap (175 ms acceptance plus 10 ms).
function pressSequence(level,combo,seed){
  const {me,bot,advance,send}=practice(level)
  function sample(lo,hi){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return Math.round(lo+(hi-lo)*seed/4294967296)
  }
  const cadence=sample(208,320)
  let tap=start+sample(260,760),move='punch'
  while(me.hp&&bot.hp&&tap<start+30000){
    advance(tap)
    if(!me.hp||!bot.hp)break
    const delay=me.readyAt-tap
    const at=delay>0&&delay<=175?me.readyAt+10:tap
    const ok=delay<=175&&send(move,at)===204
    if(!combo)tap+=cadence+sample(-18,18)
    else if(!ok)tap=at+sample(190,260)
    else{
      tap=at+(move==='punch'?sample(311,495):sample(866,1110))
      move=move==='punch'?'heavy':'punch'
    }
  }
  assert.ok(!me.hp||!bot.hp)
  return !bot.hp
}

test('matched input samples reward learning defence as the trainer levels up',t=>{
  for(const combo of [false,true]){
    const wins=[0,0,0]
    for(let i=0;i<512;i++){
      const seed=0x12cafe42^Math.imul(i+1,2654435761)
      for(let l=1;l<=3;l++)wins[l-1]+=Number(pressSequence(l,combo,seed))
    }
    t.diagnostic((combo?'JK':'J')+' victories out of 512 by level: '+wins.join(', '))
    assert.ok(wins[0]>wins[1]&&wins[1]>wins[2]&&wins[2]>0)
  }
})

test('properly timed blocks and slips still earn clean counter jabs at every level',()=>{
  for(const level of [1,2,3])for(const defence of ['guard','dodge']){
    const {me,bot,advance,send}=practice(level)
    for(let turn=0;turn<16&&me.hp&&bot.hp;turn++){
      advance(bot.next)
      if(!bot.attack)continue
      const contact=bot.attack.at
      assert.equal(send(defence,contact-95),204)
      assert.equal(send('punch',contact+200),204)
      assert.equal(me.attack.counter,true)
      advance(me.attack.at)
    }
    assert.equal(bot.hp,0)
    assert.equal(me.hp,100)
    assert.equal(me.stats.counters,5)
  }
})
