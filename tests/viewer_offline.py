"""Private fixtures for companion and promo UI checks, with no remote feeds."""
from urllib.parse import urlsplit


def local_reel(target):
    """Select the local lobby playlist before navigation in offline checks."""
    target.add_init_script("""
      if (window === window.top && (location.protocol === 'file:' ||
          location.hostname === '127.0.0.1' || location.hostname === 'localhost')) {
        const key='stand.reel.mode.v1';
        if(localStorage.getItem(key)===null)localStorage.setItem(key,'local')
      }
    """)


def isolate(page, url):
    """Install before navigation. More specific per-test routes take precedence."""
    origin = url.rstrip("/") + "/"

    def reply(route):
        request = route.request
        if not request.url.startswith(origin):
            return route.fulfill(status=204)
        path = urlsplit(request.url).path
        if path == "/arena-companion":
            if request.method == "GET":
                return route.fulfill(json={"cloud": False, "local": False, "saved": False})
            return route.fulfill(status=503, json={"available": False})
        if path in ("/arena-schedule", "/arena-live", "/arena-broadcasts", "/arena-esports"):
            return route.fulfill(json={"games": [], "events": [], "matches": [], "unavailable": []})
        return route.fallback()

    page.route("**/*", reply)


def install_test_clips(page):
    """Serve two distinct silent WebM clips in place of the remote promo URLs."""
    clips = page.evaluate("""async () => {
      const record = async color => {
        const canvas = document.createElement('canvas')
        canvas.width=96
        canvas.height=54
        const c=canvas.getContext('2d')
        const stream=canvas.captureStream(20)
        const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8'})
        const chunks=[]
        const done=new Promise((resolve,reject)=>{
          recorder.ondataavailable=e=>chunks.push(e.data)
          recorder.onerror=e=>reject(e.error)
          recorder.onstop=resolve
        })
        recorder.start()
        try {
          for(let i=0;i<14;i++){
            c.fillStyle=color
            c.fillRect(0,0,96,54)
            c.fillStyle='#fff'
            c.fillRect(4+i*6,20,12,12)
            await new Promise(resolve=>setTimeout(resolve,50))
          }
          recorder.stop()
          await done
          return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
        } finally {
          stream.getTracks().forEach(t=>t.stop())
        }
      }
      return [await record('#ab4c16'),await record('#006553')]
    }""")
    def serve(body):
        return lambda route: route.fulfill(content_type="video/webm", body=body)

    for clip_id, data in zip(("44454", "43499"), clips):
        assert data, "The browser failed to record the silent test video"
        # Keep the application's src attribute intact. The response MIME type
        # specifies the format of the locally generated test bytes.
        page.route(f"https://assets.mixkit.co/videos/{clip_id}/{clip_id}-720.mp4",
                   serve(bytes(data)))
