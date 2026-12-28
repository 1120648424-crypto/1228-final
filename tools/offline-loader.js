(async()=>{
  const load=document.getElementById('soloLoad');
  try{
    if(!HTMLScriptElement.supports?.('importmap')||!window.DecompressionStream)
      throw new Error('请用新版 Chrome、Edge 或 Safari 打开。');
    // An immediate file: reload in a temporary browser profile can return
    // an empty local store before any app module runs. Hand off only the
    // reaction controls across that navigation in this tab. A nonempty
    // profile (including changes made in a second tab) always wins.
    if(location.protocol==='file:'){
      const bridge='stand.reactionReload.v1';
      const keys=['stand.reactions.order','arena.reactions.order','arena.recentPhrases',
        ...Array.from(document.getElementById('clipSlot').options,o=>'arena.clip.'+o.value)];
      const read=()=>keys.map(k=>localStorage.getItem(k));
      const header='data:audio/wav;base64,';
      const maxWav=header.length+4*Math.ceil(256*1024/3);
      const valid=(v,i)=>typeof v==='string'&&(i<3?v.length<=8192:
        v.length<=maxWav&&v.startsWith(header));
      try{
        const raw=sessionStorage.getItem(bridge);
        if(raw){
          sessionStorage.removeItem(bridge);
          const {path,at,values}=JSON.parse(raw),elapsed=Date.now()-at;
          if(path===location.pathname&&elapsed>=0&&elapsed<30000&&
             Array.isArray(values)&&values.length===keys.length&&read().every(v=>v===null)){
            values.forEach((v,i)=>{if(valid(v,i))localStorage.setItem(keys[i],v);});
          }
        }
      }catch{} // Storage may be disabled. The local player works without it.
      window.addEventListener('pagehide',event=>{
        try{
          sessionStorage.removeItem(bridge);
          if(event.persisted)return;
          const values=read().map((v,i)=>valid(v,i)?v:null);
          if(values.some(Boolean))sessionStorage.setItem(bridge,
            JSON.stringify({path:location.pathname,at:Date.now(),values}));
        }catch{}
      });
    }
    window.arenaFiles=Object.freeze(__ASSETS__);
    function decodeBase64(encoded){
      if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(encoded);
      const text=atob(encoded),part=new Uint8Array(text.length);
      for(let n=0;n<text.length;n++)part[n]=text.charCodeAt(n);
      return part;
    }
    function localMovie(name){
      const chunks=[];
      for(const part of document.querySelectorAll('script[data-stand-media="'+name+'"]')){
        chunks.push(decodeBase64(part.textContent));
        part.remove();
      }
      if(!chunks.length)throw Error('缺少本机视频，请重新解压看台。');
      return URL.createObjectURL(new Blob(chunks,{type:'video/mp4'}));
    }
    // Only the opener needs decoding for the first frame. Allocate the two
    // independent replay streams once, on the first explicit selection.
    let riverURL,reelURL;
    function river(){return riverURL??=localMovie('river');}
    const bytes=decodeBase64('__MODULES__');
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const graph=new Response(stream).json();
    const welcome=localMovie('welcome');
    const modules=await graph;
    const hls=URL.createObjectURL(new Blob([modules['dist/vendor/hls.min.js']],{type:'text/javascript'}));
    delete modules['dist/vendor/hls.min.js'];
    window.STAND_ASSETS=Object.freeze({get reel(){return reelURL??=localMovie('arena')},welcome,river,poster:window.arenaFiles.poster,hls});
    const imports={};
    for(const [name,text] of Object.entries(modules)){
      const source=text+'\n//# sourceURL=offline/'+name+'\n';
      imports['@solo/'+name]=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    }
    const map=document.createElement('script');
    map.type='importmap';map.textContent=JSON.stringify({imports});
    document.head.append(map);
    await import('@solo/dist/app.js');
    load.remove();
  }catch(error){
    console.error(error);
    load.textContent='暂时无法打开看台。'+error.message;
    load.setAttribute('role','alert');
    load.scrollIntoView({block:'nearest'});
  }
})();
