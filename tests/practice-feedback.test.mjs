import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assessAttempt,practiceRecord,practiceReview,practiceHint} from '../dist/practice-feedback.mjs'
import {applyMiniGame,createMiniGame,drill,sports,keeperX} from '../dist/minigame-rules.mjs'

const me={id:'self',name:'甲'}

for(const theme of ['football','basketball']){
  const sport=sports[theme]
  test(theme+' meter and server agree on both edges of every target and power window',()=>{
    for(let attempts=0;attempts<15;attempts++){
      const d=drill(theme,{attempts})
      for(const side of [-1,1])for(const da of [0,d.tolerance,d.tolerance+1]){
        for(const dp of [0,4,5,d.window,d.window+1]){
          const power=d.power+side*dp,aim=d.target+side*da
          if(Math.abs(aim)>100||power<0||power>100)continue
          const game=createMiniGame()
          game.scores.self={attempts,[theme]:0,best:0,streak:0}
          const t=Math.round((1+attempts)*Math.PI*2*790)
          const cue=assessAttempt(theme,d,power,aim,keeperX(t))
          assert.equal(cue.aligned,da<=d.tolerance)
          assert.equal(cue.powered,dp<=d.window)
          assert.equal(applyMiniGame(game,me,theme,sport.command,{power,aim},t),204)
          const ball=game.balls[theme]
          assert.equal(cue.result,ball.result)
          assert.equal(cue.scored,ball.scored)
          assert.equal(game.scores.self[theme],cue.scored?sport.points:0)
        }
      }
    }
  })

  test(theme+' record counts hits independently of points, misses and other players',()=>{
    const game=createMiniGame(),other={id:'peer',name:'乙'}
    assert.deepEqual(practiceRecord(undefined,theme,sport.points),{hits:0,attempts:0,accuracy:null})
    for(const [index,player] of [me,me,other,me].entries()){
      const d=drill(theme,game.scores[player.id])
      const params={aim:d.target,power:index===3?d.power-29:d.power}
      const t=Math.round((index+1)*Math.PI*2*790)
      assert.equal(applyMiniGame(game,player,theme,sport.command,params,t),204)
      assert.equal(applyMiniGame(game,player,theme,sport.command,params,t+10),409)
      const review=practiceReview(game.balls[theme],d)
      if(index===3)assert.ok(review.includes('提高 29')&&review.includes('目标 '+d.power))
    }
    assert.deepEqual(practiceRecord(game.scores.self,theme,sport.points),{hits:2,attempts:3,accuracy:67})
    assert.equal(game.scores.self.best,2)
    assert.equal(game.scores.self.streak,0)
    assert.equal(game.scores.peer.attempts,1)
    const d=drill(theme,game.scores.self)
    assert.ok(practiceHint(theme,d,{latched:true}).includes('再点一次'))
    assert.ok(practiceHint(theme,d,{latched:false}).includes('松手'))
    for(const [result,dx,word] of [['left',-23,'右'],['right',23,'左']]){
      const review=practiceReview({result,aim:d.target+dx,power:d.power},d)
      assert.ok(review.includes('向'+word+'调 23'))
    }
  })
}

test('a blocked penalty cannot show a release cue, but a more precise finish may clear the keeper',()=>{
  const d=drill('football')
  const x=d.target*.0165
  const result=(offset,dp)=>assessAttempt('football',d,d.power+dp,d.target,x+offset)
  assert.equal(result(.15,0).result,'saved')
  assert.equal(result(.5,5).result,'saved')
  assert.equal(result(.5,4).result,'perfect')
  assert.equal(result(.65,6).result,'good')
  assert.equal(result(0,-30).result,'early')
  assert.match(practiceReview({result:'saved',aim:d.target,power:d.power},d),/门将/)
})
