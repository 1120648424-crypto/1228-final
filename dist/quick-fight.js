import {beginQuick} from './quick-entry.js'
import {createVenueRoom} from './venue-room.js'

// The lobby and spectator view share the same game and the same fight rules.
// Only the connection for the direct entry has a separate lifetime.
export function quickFight({open,update,receive,close,quickProfile}){
  const button=document.getElementById('quickFight')
  const home=document.getElementById('home')
  const status=document.getElementById('quickStatus')
  let client=null,timer,opened=false,finishQuick
  function finish(message=''){
    if(!client)return
    const current=client
    client=null
    clearTimeout(timer)
    current.leave()
    finishQuick?.(message)
    finishQuick=null
    if(opened){
      opened=false
      close()
      document.body.classList.remove('quick-fight')
      home.hidden=false
      button.focus({preventScroll:true})
    }
  }
  button.addEventListener('click',()=>{
    if(client||home.hidden)return
    finishQuick=beginQuick(button,'正在匹配对手…')
    if(!finishQuick)return
    const c=createVenueRoom({
      quickProfile,
      update(state){
        if(client!==c)return
        if(state.status==='joined'){
          clearTimeout(timer)
          if(opened){update(state);return}
          if(home.hidden||document.querySelector('dialog[open]'))return finish()
          if(state.game.fighters.length>=4)return finish('八角笼已满')
          opened=true
          status.textContent=''
          document.body.classList.add('quick-fight')
          home.hidden=true
          open(state)
        }else if(opened||state.status==='full'||state.status==='local'){
          finish(state.status==='full'?'房间已满':'连接中断，请重新进入')
        }
      },
      receive(type,data){
        if(c===client&&opened&&type==='game'&&!data.court)receive(data)
      }
    })
    client=c
    timer=setTimeout(()=>finish('匹配超时，请重试'),8000)
    c.join({theme:'esports',capacity:6,scope:'quick:esports'}).catch(()=>{
      if(client===c)finish('连接失败，请重试')
    })
  })
  return {active:()=>opened,send:fields=>client.action('game',fields),finish}
}
