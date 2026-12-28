// A capture grant gives us a track, not necessarily a decoded video frame.
export function monitorCapture(video,signal,report,timeout=10000){
  let callback,received=false,timer=null;
  if(signal.aborted)return;
  const clear=()=>{
    clearTimeout(timer);timer=null;
    if(callback!=null)video.cancelVideoFrameCallback?.(callback);
    callback=null;
  };
  const frame=()=>{
    if(signal.aborted||received)return;
    received=true;
    clear();
    if(!video.paused)report('live');
  };
  function fallback(){
    if(video.readyState>=2&&video.videoWidth>0&&video.currentTime>0)frame();
  }
  const startTimer=()=>{
    if(!video.paused&&!received&&timer==null)
      timer=setTimeout(()=>{timer=null;if(!video.paused)report('stalled');},timeout);
  };
  video.addEventListener('pause',()=>{clearTimeout(timer);timer=null;},{signal});
  video.addEventListener('playing',()=>{startTimer();report(received?'live':'waiting');},{signal});
  // A live capture can stop delivering frames after its first successful
  // playback. On a new buffering period, wait for a *fresh* decoded frame.
  const observe=()=>{
    if(video.requestVideoFrameCallback)callback=video.requestVideoFrameCallback(frame);
    startTimer();
  };
  video.addEventListener('waiting',()=>{
    if(!received||video.paused)return;
    received=false;
    observe();
    report('waiting');
  },{signal});
  signal.addEventListener('abort',clear,{once:true});
  if(!video.requestVideoFrameCallback)video.addEventListener('timeupdate',fallback,{signal});
  observe();
  report('waiting');
}

// Shared video is already published before loading. Do not submit it again.
// A guest with a seekable video follows the owner's first playback snapshot.
export function startReadyVideo(role,source,video,signal,play,onVideo){
  if(signal.aborted)return;
  if(role!=='guest'||!source.shareKey||!Number.isFinite(video.duration))play();
  if(source.shareKey)onVideo?.(source.shareKey,video,signal);
}
