// The arena's mute preference also applies to matches and solo practice.
// One button per surface, synced with the existing control in the stands.
export function gameAudioButton(root,id,isActive,onEnable){
  const mute=document.getElementById('mute')
  if(!mute)return
  const button=document.createElement('button')
  button.type='button'
  button.id=id
  button.className='gameAudio'
  button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-4v14l-5-4H3z"/><path class="waves" d="M16 9q3 3 0 6m3-9q6 6 0 12"/><path class="slash" d="M16 10l5 5m0-5-5 5"/></svg>'
  function sync(){
    const quiet=mute.getAttribute('aria-pressed')==='true'
    button.setAttribute('aria-pressed',String(quiet))
    button.setAttribute('aria-label',quiet?'开启音效':'关闭音效')
    button.title=(quiet?'开启':'关闭')+'音效 (M)'
  }
  button.onclick=()=>{
    mute.click()
    sync()
    if(mute.getAttribute('aria-pressed')!=='true')onEnable?.()
    button.blur()
  }
  root.append(button)
  mute.addEventListener('click',sync)
  document.addEventListener('keydown',e=>{
    if(e.code!=='KeyM'||!isActive()||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
    if(e.target.closest?.('input,textarea,select,[contenteditable]'))return
    e.preventDefault()
    button.click()
  })
  sync()
}
