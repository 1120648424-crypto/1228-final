// Side sheets remain dismissible with a pointer on the stage. Keyboard users
// should finish the current sheet before tabbing back to the audience or video.
const el=id=>document.getElementById(id);
const focusable='button,input,select,textarea,summary,a[href],[contenteditable="true"],[tabindex]';
function visible(node){
  if(!node||node.matches(':disabled')||node.closest('[hidden],[inert]'))return false;
  // Blink can expose boxes inside a closed disclosure before a layout pass.
  // Only its first summary is tabbable, including for nested disclosures.
  for(let d=node.parentElement?.closest('details:not([open])');d;d=d.parentElement?.closest('details:not([open])')){
    if(!d.querySelector(':scope > summary')?.contains(node))return false;
  }
  return node.checkVisibility?.()!==false&&node.getClientRects().length>0&&
    getComputedStyle(node).visibility!=='hidden';
}
function items(panel){
  return [...panel.querySelectorAll(focusable)].filter(node=>node.tabIndex>=0&&visible(node));
}
const activeSheet=()=>[...document.querySelectorAll('aside:not([hidden])')].pop();
export function panelNavigation(){
  const launchers=new WeakMap();
  function record(sheet){
    const node=document.activeElement;
    const source=node?.closest('button');
    if(visible(source)&&!source.closest('aside,dialog')){
      launchers.set(sheet,source.closest('[popover]')?el(el('home').hidden?'roomMenu':'homeMore'):source);
    }else launchers.delete(sheet);
  }
  function focus(sheet){
    if(!sheet||sheet.hidden||sheet.contains(document.activeElement)||
      document.querySelector('dialog[open]'))return;
    const button=sheet.querySelector('.dismiss,#close,#chatClose');
    (visible(button)?button:items(sheet)[0])?.focus({preventScroll:true});
  }
  function restore(sheet,overHome,original){
    const previous=launchers.get(sheet);
    launchers.delete(sheet);
    const watching=document.body.classList.contains('watch-focus');
    const preferred=watching?
      [sheet.id==='chatPanel'?'watchChat':'watchSource','watchBack']:
      overHome?[sheet.id==='teamPanel'?'homeRoleBtn':'homeMore','sitStart']:
      [sheet.id==='panel'?'sourceSwitch':original,'roomMenu'];
    const candidates=[previous,...preferred.map(el)];
    candidates.find(visible)?.focus({preventScroll:true});
  }
  document.addEventListener('keydown',event=>{
    if(event.key!=='Tab'||event.altKey||event.metaKey||event.ctrlKey||event.defaultPrevented||
      document.querySelector('dialog[open],:popover-open'))return;
    const sheet=activeSheet();
    if(!sheet)return;
    const controls=items(sheet);
    if(!controls.length)return;
    const index=controls.indexOf(document.activeElement);
    if(index<0||(event.shiftKey?index===0:index===controls.length-1)){
      event.preventDefault();
      controls[event.shiftKey?controls.length-1:0].focus();
    }
  },true);
  return {record,focus,restore};
}

