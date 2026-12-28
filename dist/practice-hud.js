import {drill} from './minigame-rules.mjs'
import {practiceRecord,practiceReview} from './practice-feedback.mjs'

export function mountPractice(el,nudge){
  const meter=el('shotMeter'),buttons=el('hudSports')
  const record=document.createElement('span')
  record.id='practiceRecord'
  el('matchScore').after(record)
  let held,advice=''

  // A tap is smaller than the tightest tolerance. A hold crosses the court.
  // Use the game's own frame loop so no timer can outlive a practice session.
  function step(side,label){
    const button=document.createElement('button')
    button.type='button'
    button.className='practice-adjust'
    button.dataset.side=side<0?'left':'right'
    button.setAttribute('aria-label',label)
    button.title=label+'，按住连续移动'
    button.onpointerdown=e=>{
      if(e.button!==0||held)return
      e.preventDefault()
      button.setPointerCapture(e.pointerId)
      held={pointer:e.pointerId,side,start:performance.now()}
      nudge(side*5)
    }
    button.onlostpointercapture=button.onpointerup=button.onpointercancel=e=>{
      if(held?.pointer===e.pointerId)held=null
    }
    button.oncontextmenu=e=>e.preventDefault()
    button.onclick=e=>{if(!e.detail&&!e.pointerType)nudge(side*5)}
    return button
  }
  const left=step(-1,'向左微调'),right=step(1,'向右微调')
  buttons.prepend(left)
  buttons.append(right)
  window.addEventListener('blur',()=>{held=null})
  return {
    repeat(now,dt){
      return held&&now-held.start>185?held.side*dt*.145:0
    },
    get advice(){return advice},
    render(theme,points,score,next,busy,review){
      const {hits,attempts,accuracy}=practiceRecord(score,theme,points)
      record.textContent='命中 '+hits+' / '+attempts+(accuracy==null?'':' · '+accuracy+'%')
      const d=review?drill(theme,{attempts:Math.max(0,attempts-1)}):next
      el('matchKind').textContent=(theme==='football'?'点球':'投篮')+' · LV.'+d.level
      if(busy)held=null
      left.disabled=right.disabled=busy
      meter.hidden=busy&&!review
      meter.style.setProperty('--low',(d.power-d.window)+'%')
      meter.style.setProperty('--window',d.window*2+'%')
      meter.dataset.goal=d.power
      meter.toggleAttribute('data-review',!!review)
      advice=review?practiceReview(review,d):''
      if(review){
        meter.dataset.power=review.power
        meter.dataset.ready=String(review.scored)
        meter.style.setProperty('--charge',review.power/100)
      }
    }
  }
}
