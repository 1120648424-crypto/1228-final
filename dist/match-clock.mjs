// Only the single-file edition can hold this clock. It advances with the
// browser's monotonic clock, independently of wall-clock changes and media.
export function createMatchClock(read=()=>performance.now(),origin=Date.now()-read()){
  let heldAt=null,skipped=0
  const listeners=new Set()
  const now=(raw=read())=>(heldAt??raw)-skipped
  return {
    now,
    timestamp:()=>Math.floor(origin+now()),
    get paused(){return heldAt!==null},
    setPaused(value){
      if(Boolean(value)===(heldAt!==null))return
      if(value)heldAt=read()
      else{skipped+=read()-heldAt;heldAt=null}
      for(const listener of listeners)listener(!!value)
    },
    listen(fn){
      listeners.add(fn)
      return ()=>listeners.delete(fn)
    }
  }
}
export const matchClock=createMatchClock()
