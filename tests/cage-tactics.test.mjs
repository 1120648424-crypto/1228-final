import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from '../dist/vendor/three.js'
import {applyMiniGame,createMiniGame,advanceFight,nextFightEvent,gameSnapshot,removeFighter} from '../dist/minigame-rules.mjs'
import {guardWindow,parryWindow,practiceBreak,knockoutBreak} from '../dist/cage-tactics.mjs'
import {cageRig,animateCage} from '../dist/cage-fighter.js'
import {supporter} from '../dist/supporter.js'
import {cageFrame} from '../dist/cage-motion.mjs'
import {trainingLog} from '../dist/coach.js'

function room(n=2){
  const game=createMiniGame()
  const players=Array.from({length:4},(_,i)=>({id:'p'+i,name:'P'+i}))
  function send(i,move,at,target=1-i,status=204){
    assert.equal(applyMiniGame(game,players[i],'esports',move,{target:'p'+target},at),status,move)
  }
  for(let i=0;i<n;i++)send(i,'join',1000)
  return {game,send}
}

test('one tap covers a finite window and uses the scheduled contact even when the server wakes late',()=>{
  for(const [lead,damage,parried] of [[guardWindow+1,24,false],[guardWindow,6,false],
      [parryWindow+1,6,false],[parryWindow,0,true],[70,0,true]]){
    const {game,send}=room()
    const at=2535
    const commands=[[0,'heavy',2000],[1,'guard',at-lead]].sort((a,b)=>a[2]-b[2])
    for(const command of commands)send(...command)
    advanceFight(game,at+600)
    assert.equal(game.fighters[1].hp,100-damage)
    assert.equal(game.impact.damage,damage)
    assert.equal(game.impact.blocked,lead<=guardWindow)
    assert.equal(game.impact.parried,parried)
    assert.equal(game.fighters[1].stats.parries,Number(parried))
    assert.equal(game.fighters[1].energy,90)
    assert.equal(nextFightEvent(game),Infinity)
  }
})

test('perfect guard interrupts recovery, but its counter bonus belongs only to that attacker',()=>{
  for(const opponent of [0,2]){
    const {game,send}=room(3)
    send(0,'heavy',1200)
    send(1,'guard',1600)
    advanceFight(game,1735)
    assert.equal(game.impact.parried,true)
    send(0,'punch',2150,1,429)
    send(1,'punch',1755,opponent)
    advanceFight(game,1910)
    assert.equal(game.impact.counter,opponent===0)
    assert.equal(game.fighters[opponent].hp,opponent===0?78:88)
  }
})

test('defence consumes one impact, respects stamina and cannot overlap a new attack',()=>{
  const {game,send}=room(3)
  send(0,'heavy',1200)
  send(2,'heavy',1200,1)
  send(1,'guard',1600)
  advanceFight(game,1735)
  assert.deepEqual(game.impacts.map(h=>h.damage),[0,24])
  game.fighters[1].energy=1
  send(1,'guard',1740,0,422)
  send(1,'__proto__',1740,0,400)
  const duel=room()
  duel.send(0,'heavy',1250)
  duel.send(1,'dodge',1420)
  duel.send(1,'punch',1740)
  advanceFight(duel.game,1785)
  assert.equal(duel.game.fighters[1].hp,76)
  assert.equal(duel.game.impact.dodged,false)
})

test('training reads a repeated jab after a delay and yields a clean ring to a real opponent',()=>{
  const {game,send}=room(1)
  for(const t of [1050,1390,1730])send(0,'punch',t)
  assert.equal(game.bot.move,undefined)
  advanceFight(game,1885)
  assert.ok(nextFightEvent(game)>1885&&nextFightEvent(game)<2500)
  advanceFight(game,nextFightEvent(game))
  assert.equal(game.bot.move,'guard')
  send(1,'join',2400)
  assert.equal(game.bot,null)
  assert.equal(game.sparring,undefined)
  assert.equal(game.fighters[0].stats.thrown,0)
  assert.equal(game.fighters[0].hp,100)
  removeFighter(game,'p1',2600)
  assert.equal(game.sparring.level,1)
  assert.equal(game.sparring.round,1)
})

test('practice renews stamina and HP, preserves KOs and changes pace after wins and losses',()=>{
  const {game,send}=room(1)
  let t=1020
  for(const level of [2,3,3]){
    game.bot.hp=12
    game.fighters[0].hp=27
    send(0,'punch',t)
    advanceFight(game,t+155)
    const score=game.fighters[0].score
    const [winner]=cageFrame(game,t+1250)
    assert.equal(winner.win,1)
    assert.ok(Math.abs(winner.yaw)<.5)
    assert.equal(nextFightEvent(game),t+155+practiceBreak)
    t=nextFightEvent(game)
    advanceFight(game,t)
    assert.equal(game.sparring.level,level)
    assert.equal(game.fighters[0].score,score)
    assert.equal(game.fighters[0].hp,100)
    assert.equal(game.fighters[0].energy,100)
    assert.equal(game.fighters[0].stats.landed,0)
    assert.equal(game.bot.hp,100)
    t+=10
  }
  game.fighters[0].hp=12
  advanceFight(game,nextFightEvent(game))
  assert.equal(game.bot.contactAt-game.bot.last,675)
  const ko=nextFightEvent(game)
  advanceFight(game,ko)
  assert.equal(nextFightEvent(game),Infinity)
  send(0,'join',ko+knockoutBreak-1,1,409)
  send(0,'join',ko+knockoutBreak)
  assert.equal(game.fighters[0].score,3)
  assert.equal(game.sparring.round,5)
  assert.equal(game.sparring.level,2)
})

test('trainer advice counts parries separately from landed and received punches',()=>{
  const log=trainingLog(),{game,send}=room()
  send(0,'heavy',1200)
  send(1,'guard',1600)
  advanceFight(game,1735)
  send(1,'punch',1750)
  advanceFight(game,1905)
  log.fight(game.impacts,'p1')
  log.fight(game.impacts,'p1')
  assert.match(log.summary('fight'),/命中 1 次，成功闪避 0 次，受击 0 次。格挡 1 次，其中精准格挡 1 次/)
})

test('the physical guard intercepts a jab or cross before contact with the face', t=>{
  const {document,Image}=globalThis
  const gradient={addColorStop(){}}
  const ctx=new Proxy({measureText:()=>({width:40}),createRadialGradient:()=>gradient,
    createLinearGradient:()=>gradient},{get:(o,k)=>o[k]||(()=>{})})
  globalThis.document={createElement:()=>({getContext:()=>ctx}),getElementById:()=>null}
  globalThis.Image=class{}
  t.after(()=>{globalThis.document=document;globalThis.Image=Image})
  const point=o=>o.getWorldPosition(new T.Vector3())
  for(const style of ['fan','theshy-goat','faker-squirrel','milk-dragon']){
    for(const type of ['punch','heavy']){
      const {game,send}=room()
      const root=new T.Group(),actors=new Map()
      for(const player of game.fighters){
        const model=supporter(player.slot)
        root.add(model)
        model.userData.setAppearance({style:player.slot?style:'fan'})
        actors.set(player.id,{model,rig:cageRig(model,player.slot)})
      }
      send(0,type,1100)
      const at=game.fighters[0].contactAt
      send(1,'guard',at-125)
      advanceFight(game,at)
      animateCage(gameSnapshot(game,at),at,actors)
      const source=actors.get('p0'),other=actors.get('p1').rig
      const palm=point(source.rig.arms[type==='heavy'?1:0].glove)
      const distance=Math.min(...other.arms.map(a=>point(a.glove).distanceTo(palm)))
      assert.ok(distance>=.15&&distance<.29,style+' '+type+' '+distance)
      assert.ok(point(other.head).distanceTo(palm)>.335)
      assert.equal(source.burst.material.color.getHex(),0x71ffe4)
    }
  }
})
