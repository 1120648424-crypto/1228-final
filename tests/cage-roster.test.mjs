import test from 'node:test'
import assert from 'node:assert/strict'
import {createMiniGame,applyMiniGame,advanceFight,removeFighter,nextFightEvent,stamina} from '../dist/minigame-rules.mjs'

function ring(ids){
  const game=createMiniGame()
  const fighter=id=>game.fighters.find(p=>p.id===id)
  function act(id,command,at,target='',expected=204){
    const code=applyMiniGame(game,{id,name:id},'esports',command,{target},at)
    assert.equal(code,expected,id+' '+command+' at '+at)
  }
  for(const id of ids)act(id,'join',1000)
  return {game,fighter,act}
}

test('a heavy punch lands on schedule across unrelated joins, exits and disconnections',()=>{
  const {game,act,fighter}=ring('ab')
  act('a','heavy',2000,'b')
  const attacker=fighter('a'),windup=structuredClone(attacker)
  act('c','join',2100)
  act('d','join',2200)
  act('c','leave',2300)
  removeFighter(game,'d',2500)
  assert.deepEqual(attacker,windup)
  assert.equal(nextFightEvent(game),2535)
  advanceFight(game,2535)
  assert.equal(fighter('b').hp,76)
  assert.equal(attacker.stats.thrown,1)
  assert.equal(attacker.stats.landed,1)
  assert.equal(attacker.energy,68)
  assert.equal(nextFightEvent(game),Infinity)
})

test('a third player leaving preserves a guard or slip, its counter and the attacker’s stun',()=>{
  for(const move of ['guard','dodge']){
    const {game,act,fighter}=ring('abc')
    act('a','heavy',2000,'b')
    act('b',move,2420,'a')
    act('c','leave',2500)
    advanceFight(game,2535)
    assert.equal(fighter('b').hp,100)
    assert.equal(fighter('b').stats[move==='guard'?'parries':'dodges'],1)
    act('d','join',2540)
    assert.equal(fighter('b').counterTarget,'a')
    if(move==='guard')assert.equal(fighter('a').stunnedUntil,2985)
    act('b','punch',2550,'a')
    removeFighter(game,'d',2600)
    advanceFight(game,2705)
    assert.equal(fighter('a').hp,78)
    assert.equal(fighter('b').stats.counters,1)
  }
})

test('a departing target voids only unfinished attacks on them and refunds each attacker once',()=>{
  const {game,act,fighter}=ring('abcd')
  const a=fighter('a'),b=fighter('b'),slot=fighter('c').slot
  a.energy=73;a.last=1900
  act('a','heavy',2000,'c')
  act('d','heavy',2020,'a')
  act('b','punch',2180,'c')
  removeFighter(game,'c',2240)
  removeFighter(game,'c',2241)
  for(const p of [a,b]){
    assert.equal(p.attack,undefined)
    assert.equal(p.contactAt,undefined)
    assert.equal(p.move,undefined)
    assert.equal(p.stats.thrown,0)
    assert.ok(p.readyAt<=2240)
  }
  assert.equal(stamina(a,2240),73)
  assert.equal(stamina(b,2240),100)
  act('e','join',2242)
  assert.equal(fighter('e').slot,slot)
  const before=structuredClone(a)
  act('a','heavy',2243,'c',409)
  assert.deepEqual(a,before)
  act('a','punch',2244,'d')
  advanceFight(game,2600)
  assert.equal(a.hp,76)
  assert.equal(fighter('d').hp,88)
  assert.equal(fighter('e').hp,100)
  assert.equal(a.stats.thrown,1)
  assert.equal(a.stats.landed,1)
})

test('a disconnect on the contact tick resolves the hit and never refunds a landed punch',()=>{
  for(const time of [2535,2580]){
    const {game,act,fighter}=ring('abc')
    fighter('b').hp=24
    act('a','heavy',2000,'b')
    removeFighter(game,'b',time)
    const a=fighter('a')
    assert.equal(a.score,1)
    assert.equal(a.energy,68)
    assert.equal(a.readyAt,2910)
    assert.equal(a.stats.landed,1)
    assert.equal(a.stats.thrown,1)
    assert.equal(nextFightEvent(game),Infinity)
  }
})

test('combo windows and hit effects follow a fighter’s identity, including a same-ID rejoin',()=>{
  const {game,act,fighter}=ring('abcd')
  act('a','punch',2000,'b')
  act('c','punch',2000,'d')
  advanceFight(game,2155)
  act('b','leave',2200)
  assert.equal(fighter('a').comboUntil,0)
  assert.equal(fighter('a').comboTarget,undefined)
  assert.equal(fighter('c').comboTarget,'d')
  assert.deepEqual(game.impacts.map(h=>h.target),['d'])
  assert.equal(game.impact.target,'d')
  act('b','join',2250)
  act('a','heavy',2350,'b')
  act('c','heavy',2350,'d')
  advanceFight(game,2885)
  assert.equal(fighter('b').hp,76)
  assert.equal(fighter('d').hp,58)
  assert.equal(fighter('a').stats.combos,0)
  assert.equal(fighter('c').stats.combos,1)
})

test('an explicit KO target cannot redirect a punch and no opponent means no charge',()=>{
  const {game,act,fighter}=ring('abc')
  fighter('b').hp=12
  act('a','punch',2000,'b')
  advanceFight(game,2155)
  act('a','heavy',2400,'b',409)
  assert.equal(fighter('c').hp,100)
  act('c','leave',2500)
  const before=structuredClone(fighter('a'))
  for(const move of ['punch','heavy','guard','dodge'])act('a',move,2600,'',409)
  assert.deepEqual(fighter('a'),before)
  assert.equal(nextFightEvent(game),Infinity)
  act('b','join',6300)
  act('a','punch',6400)
  advanceFight(game,6555)
  assert.equal(fighter('b').hp,88)
})

test('entering and leaving sparring clears the old target, queued swings and timers',()=>{
  const {game,act,fighter}=ring('ab')
  act('a','heavy',2000,'b')
  act('b','leave',2120)
  assert.equal(game.bot.hp,100)
  assert.equal(fighter('a').energy,100)
  assert.equal(fighter('a').stats.thrown,0)
  assert.equal(nextFightEvent(game),4120)
  act('a','punch',2300,'practice')
  act('c','join',2350)
  assert.equal(game.bot,null)
  assert.equal(nextFightEvent(game),Infinity)
  act('a','heavy',2360,'practice',409)
  advanceFight(game,4150)
  assert.equal(fighter('c').hp,100)
  act('c','leave',4200)
  act('a','leave',4300)
  assert.equal(game.bot,null)
  assert.equal(game.sparring,undefined)
  assert.equal(nextFightEvent(game),Infinity)
})
