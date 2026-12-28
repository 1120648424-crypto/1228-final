// A connection request owns all three shortcuts until it closes or times out.
let active
export function beginQuick(button,message){
  if(active||document.getElementById('home')?.hidden)return null
  const status=document.getElementById('quickStatus')
  const buttons=document.querySelectorAll('[data-quick-court],#quickFight')
  const setBusy=value=>{
    buttons.forEach(b=>{b.disabled=value})
    button.closest('.quickCourt')?.setAttribute('aria-busy',String(value))
  }
  const direct='#play='+(button.dataset?.quickCourt||'cage')
  const end=notice=>{
    if(active!==end)return
    active=null
    setBusy(false)
    if(globalThis.location?.hash===direct){
      try{history.replaceState(null,'',location.pathname+location.search)}catch{}
    }
    if(status)status.textContent=notice||''
  }
  active=end
  setBusy(true)
  if(status)status.textContent=message
  return end
}

// Direct links activate the same entry as a user click. Ignore room invitations,
// arbitrary fragments, additional parameters and active match overlays.
export function openSportLink(){
  const match=/^#play=(basketball|football|cage)$/.exec(location.hash)
  if(!match||active||document.getElementById('home')?.hidden||document.querySelector('dialog[open]'))return false
  const el=match[1]==='cage'?document.getElementById('quickFight'):
    document.querySelector('[data-quick-court="'+match[1]+'"]')
  if(!el||el.disabled)return false
  el.click()
  return true
}
