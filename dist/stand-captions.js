// Local-only sidecar subtitles. No external URLs or room events.
const maxBytes=2*1024*1024, maxCues=10000, maxShift=120;
const sizeError='请选择不超过 2 MB 的字幕文件。';
const formatError='请选择带时间码的 SRT 或 WebVTT 字幕。';
const plainError='仅支持纯文字字幕，请移除样式、标签或脚本。';
const clock=/^(?:(\d{1,2}):)?([0-5]\d):([0-5]\d)([.,])(\d{3})$/;

function timestamp(source,vtt){
  const match=clock.exec(source);
  if(!match||vtt&&match[4]!=='.'||!vtt&&match[1]===undefined)throw Error(formatError);
  const ms=(((Number(match[1]||0)*60+Number(match[2]))*60+Number(match[3]))*1000+Number(match[5]));
  if(ms>86400000)throw Error('字幕时间不能超过 24 小时。');
  return ms;
}

export function parseCaptions(text){
  if(typeof text!=='string'||text.length>maxBytes||new TextEncoder().encode(text).length>maxBytes)
    throw Error(sizeError);
  const data=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  if(!data)throw Error('字幕文件为空。');
  // Only plain cue text. Reject WebVTT style/region blocks, HTML elements,
  // inline WebVTT timestamp tags, SSA directives and binary control bytes.
  if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|<(?:[a-z/!?]|\d+:)|<\s+[a-z][^\n<>]*>|\{\\|^[ \t]*(?:STYLE|REGION)(?:[ \t]|$)/im.test(data))
    throw Error(plainError);
  const vtt=/^WEBVTT(?:[ \t]|\n|$)/.test(data);
  const blocks=data.split(/\n[ \t]*\n+/);
  if(vtt){
    const header=blocks.shift();
    if(header.includes('-->'))throw Error('请在 WEBVTT 标题和第一条字幕之间空一行。');
  }
  const result=[];
  for(const block of blocks){
    const part=block.trim();
    if(!part||vtt&&/^NOTE(?:[ \t]|\n|$)/.test(part))continue;
    const lines=part.split('\n');
    if(!lines[0].includes('-->')){
      if(!vtt&&!/^\d+$/.test(lines[0].trim()))throw Error(formatError);
      lines.shift();
    }
    const times=lines.shift()?.trim().split(/[ \t]+/);
    if(times?.length!==3||times[1]!=='-->')throw Error(formatError);
    const start=timestamp(times[0],vtt),end=timestamp(times[2],vtt);
    if(start>=end)throw Error('每条字幕的结束时间应晚于开始时间。');
    if(!lines.length||lines.some(line=>line.includes('-->')))throw Error(formatError);
    if(lines.length>6||lines.join('\n').length>500)throw Error('单条字幕最多 6 行、500 个字符。');
    if(result.length===maxCues)throw Error('每个文件最多支持 10,000 条字幕。');
    result.push({start,end,text:lines.join('\n')});
  }
  if(!result.length)throw Error('文件中没有可用的字幕。');
  // Avoid building thousands of native cue boxes on a single video frame.
  result.sort((a,b)=>a.start-b.start);
  let ends=[];
  for(const item of result){
    ends=ends.filter(t=>t>item.start);
    if(ends.length>=8)throw Error('同一时刻最多支持 8 条字幕。');
    ends.push(item.end);
  }
  return result;
}

export async function readCaptions(file){
  if(!file||!/\.(srt|vtt)$/i.test(file.name))throw Error(formatError);
  if(file.size>maxBytes)throw Error(sizeError);
  let text;
  try{
    const bytes=new Uint8Array(await file.arrayBuffer());
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':
      bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    text=new TextDecoder(encoding,{fatal:true}).decode(bytes);
  }catch{throw Error('字幕读取失败，请另存为 UTF-8 后重试。');}
  return parseCaptions(text);
}

// Keep the exact original times. Negative offsets can hide early cues but
// moving back to zero always recovers them. Never seek or pause the video.
export function cueWindow(item,shift){
  const delta=Math.round(1000*shift);
  if(item.end+delta<=0)return null;
  return [Math.max(0,item.start+delta)/1000,(item.end+delta)/1000];
}
export function cueText(value){
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}

export function initCaptions(){
  const screen=document.getElementById('screen'),slot=document.getElementById('sources');
  if(!screen||!slot||document.getElementById('standCaptions'))return;
  const panel=document.createElement('section');
  panel.id='standCaptions';
  panel.hidden=true;
  panel.setAttribute('aria-labelledby','captionHeading');
  function add(parent,tag,id,text){
    const node=document.createElement(tag);
    if(id)node.id=id;
    if(text)node.textContent=text;
    if(tag==='button')node.type='button';
    parent.append(node);
    return node;
  }
  const header=add(panel,'div','captionHead');
  const title=add(header,'div');
  add(title,'b','captionHeading','本机字幕');
  const summary=add(title,'small','captionCount');
  const pick=add(header,'button','captionImport','导入');
  const file=add(panel,'input','captionFile');
  file.type='file';file.accept='.srt,.vtt';file.hidden=true;
  const controls=add(panel,'div','captionControls');
  const toggle=add(controls,'button','captionToggle','显示');
  const earlier=add(controls,'button','captionEarlier','提前');
  const reset=add(controls,'button','captionReset','0.0 秒');
  const later=add(controls,'button','captionLater','延后');
  const remove=add(controls,'button','captionRemove','移除');
  for(const [button,name] of [[earlier,'字幕提前 0.5 秒'],[later,'字幕延后 0.5 秒'],
                               [remove,'移除字幕'],[toggle,'显示字幕']]){
    button.title=name;button.setAttribute('aria-label',name);
  }
  const status=add(panel,'small','captionStatus');
  status.setAttribute('role','status');
  slot.before(panel);
  // Guests cannot change sources or scrub the film. They can still use CC
  // to reach their own settings, including in the focused player.
  const shortcuts=[];
  for(const [id,before] of [['captionOpen','dimStand'],['watchCaptions','watchAudio']]){
    const anchor=document.getElementById(before);
    if(!anchor)continue;
    const button=add(anchor.parentNode,'button',id);
    add(button,'span','','CC');
    button.setAttribute('aria-controls','panel');
    button.hidden=true;
    anchor.before(button);
    shortcuts.push(button);
    button.onclick=()=>{
      if(!video)return;
      document.getElementById('settings').click();
      queueMicrotask(()=>{
        if(!video||slot.parentElement.hidden)return;
        (track?toggle:pick).focus({preventScroll:true});
        panel.scrollIntoView({block:'nearest'});
      });
    };
  }

  let video,track,pending,items=[],shift=0,revision=0,busy=false;
  const selected=()=>screen.querySelector('video[data-film="file"]');
  function paint(){
    const loaded=!!track,showing=track?.track.mode==='showing';
    panel.hidden=!video;
    for(const button of shortcuts){
      button.hidden=!video;
      button.classList.toggle('cc-on',showing);
      button.title='本机字幕'+(loaded?(showing?' · 已开启':' · 已关闭'):' · 导入 SRT / VTT');
      button.setAttribute('aria-label',button.title);
    }
    controls.hidden=!loaded;
    summary.textContent=loaded?items.length+' 条 · 仅本机可见':'SRT / VTT · 仅本机可见';
    pick.textContent=busy?'读取中':loaded?'更换':'导入';
    pick.disabled=busy;
    toggle.setAttribute('aria-pressed',String(showing));
    toggle.textContent=showing?'已开':'已关';
    earlier.disabled=shift<=-maxShift;
    later.disabled=shift>=maxShift;
    reset.textContent=(shift>0?'+':'')+shift.toFixed(1)+' 秒';
    reset.setAttribute('aria-label','偏移 '+reset.textContent+'，点击归零');
    reset.title='点击归零';
  }
  function notice(text=''){
    status.textContent=text;
    status.hidden=!text;
  }
  function forget(){
    if(track){
      track.track.mode='disabled';
      track.remove();
      track=undefined;
    }
    items=[];shift=0;
  }
  function clear(){
    revision++;busy=false;file.value='';
    pending?.();
    forget();notice();paint();
  }
  function detach(){
    video?.textTracks?.removeEventListener('change',paint);
    video?.removeEventListener('stand-detach',detach);
    video=undefined;
    clear();
  }
  function attach(){
    const next=selected();
    if(next===video)return;
    detach();
    if(!next)return;
    video=next;
    video.addEventListener('stand-detach',detach,{once:true});
    video.textTracks?.addEventListener('change',paint);
    paint();
  }
  // WebKit clears cues asynchronously if the <track> has no source. Load
  // just a local VTT header, then fill the native track exclusively in memory.
  // Removing this element also removes the entry from fullscreen player menus.
  const unsupported='浏览器不支持本机字幕，请更新浏览器后重试。';
  function openTrack(){
    return new Promise((resolve,reject)=>{
      const node=document.createElement('track');
      node.kind='subtitles';node.srclang='und';node.label='本机字幕';
      const url=URL.createObjectURL(new Blob(['WEBVTT\n\n'],{type:'text/vtt'}));
      const timer=setTimeout(()=>finish(false),6000);
      function finish(loaded){
        clearTimeout(timer);
        node.onload=node.onerror=pending=null;
        URL.revokeObjectURL(url);
        if(loaded){track=node;resolve();}
        else{node.remove();reject(Error(unsupported));}
      }
      node.onload=()=>finish(true);
      node.onerror=pending=()=>finish(false);
      node.src=url;
      video.append(node);
      node.track.mode='hidden';
    });
  }
  function install(cues,delay,visible){
    const t=track.track,ready=[];
    for(const item of cues){
      const range=cueWindow(item,delay);
      if(range)ready.push(new VTTCue(...range,cueText(item.text)));
    }
    t.mode='hidden';
    const old=t.cues;
    for(let i=old.length-1;i>=0;i--)t.removeCue(old[i]);
    for(const cue of ready)t.addCue(cue);
    items=cues;shift=delay;
    t.mode=visible?'showing':'disabled';
    notice();
    paint();
  }
  pick.onclick=()=>file.click();
  file.onchange=async()=>{
    const input=file.files?.[0],owner=video;
    file.value='';
    if(!input||!owner)return;
    const request=++revision;
    busy=true;notice();paint();
    try{
      const parsed=await readCaptions(input);
      if(request!==revision||owner!==selected())return;
      if(typeof VTTCue!=='function')throw Error(unsupported);
      if(!track)await openTrack();
      if(request===revision&&owner===selected())install(parsed,0,true);
    }catch(error){
      if(request===revision)notice(error.message);
    }finally{
      if(request===revision){busy=false;paint();}
    }
  };
  toggle.onclick=()=>{
    if(!track)return;
    const t=track.track;
    t.mode=t.mode==='showing'?'disabled':'showing';
    paint();
  };
  function offset(value){
    if(!track||value===shift)return;
    try{install(items,Math.max(-maxShift,Math.min(maxShift,value)),track.track.mode==='showing');}
    catch(error){notice(error.message);}
  }
  earlier.onclick=()=>offset(shift-.5);
  later.onclick=()=>offset(shift+.5);
  reset.onclick=()=>offset(0);
  remove.onclick=clear;
  new MutationObserver(attach).observe(screen,{childList:true,subtree:true});
  attach();
}
