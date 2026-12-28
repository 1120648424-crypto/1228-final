"""Alternate between the plaza and both courts on a local arena server.

python tests/manual/check_court_lifecycle.py --output qa

Uses real UI entry, movement and exit. Headless Chromium is required for JS
heap collection. The test counts live WebGL handles, not GPU memory in bytes.
"""
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

from _court_browser import local_page, parser, report

# Capture handles by weak reference. Keeping the renderer, context or resource
# itself in a test log would defeat the collection check.
MONITOR = """(() => {
  const state = window.courtLife = {
    contexts:[], seen:new WeakSet(), lost:0, draws:0, frames:0,
    renderers:[], scenes:[], kits:[], released:[], objects:{}
  }
  function watch(gl) {
    state.gl = new WeakRef(gl)
    for(const call of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']){
      if(!gl[call]) continue
      const draw=gl[call]
      gl[call]=function(...args){
        state.draws++
        return draw.apply(this,args)
      }
    }
    for(const kind of ['Buffer','Program','Shader','VertexArray','Texture','Framebuffer','Renderbuffer']){
      const create='create'+kind, remove='delete'+kind
      if(!gl[create])continue
      const make=gl[create], dispose=gl[remove]
      const stats=state.objects[kind] ??= {created:0,deleted:0,handles:[]}
      gl[create]=function(...args){
        const handle=make.apply(this,args)
        if(handle){stats.created++;stats.handles.push(new WeakRef(handle))}
        return handle
      }
      gl[remove]=function(handle){
        if(handle)stats.deleted++
        return dispose.call(this,handle)
      }
    }
  }
  const get=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(...args){
    const gl=get.apply(this,args)
    if(gl && args[0]?.includes('webgl') && !state.seen.has(gl)){
      state.seen.add(gl)
      state.contexts.push(new WeakRef(gl))
      this.addEventListener('webglcontextlost',()=>state.lost++)
      if(this.id==='courtCanvas')watch(gl)
    }
    return gl
  }
})()"""

OBSERVE = """async () => {
  const T=await import('/vendor/three.js')
  const state=courtLife, after=T.Scene.prototype.onAfterRender
  T.Scene.prototype.onAfterRender=function(renderer,...args){
    after?.call(this,renderer,...args)
    if(renderer.domElement?.id!=='courtCanvas')return
    state.frames++
    if(state.seen.has(renderer))return
    state.seen.add(renderer)
    state.renderers.push(new WeakRef(renderer))
    state.scenes.push(new WeakRef(this))
    this.traverseVisible(o=>{if(o.isSkinnedMesh)state.kits.push(new WeakRef(o))})
    const release=renderer.dispose
    renderer.dispose=function(...args){
      const result=release.apply(this,args)
      state.released.push({...this.info.memory,programs:this.info.programs.length})
      return result
    }
  }
}"""

SAMPLE = """() => {
  const s=courtLife, gl=s.gl.deref()
  const count=refs=>refs.filter(w=>w.deref()).length
  const gpu={}
  for(const [kind,stats] of Object.entries(s.objects)){
    // The driver may retain a deleted wrapper. Use isBuffer / isProgram etc.
    // to distinguish an actual WebGL resource from a stale JS handle.
    stats.handles=stats.handles.filter(ref=>{
      const handle=ref.deref()
      return handle && gl['is'+kind](handle)
    })
    gpu[kind]={created:stats.created,deleted:stats.deleted,live:stats.handles.length}
  }
  return {
    contexts:s.contexts.length,live_contexts:count(s.contexts),lost:s.lost,
    gl_error:gl.getError(),draws:s.draws,frames:s.frames,
    entered:s.renderers.length,disposed:s.released.length,after_dispose:s.released.at(-1),
    retained:{renderers:count(s.renderers),scenes:count(s.scenes),bodies:count(s.kits)},gpu
  }
}"""


def sample(page, cdp, label):
    # Two collections also clear short-lived references from the last frame.
    for _ in range(2):
        cdp.send("HeapProfiler.collectGarbage")
    data = page.evaluate(SAMPLE)
    heap = cdp.send("Runtime.getHeapUsage")
    data.update(label=label, heap_bytes=heap["usedSize"],
                backing_bytes=heap.get("backingStorageSize"),
                dom=cdp.send("Memory.getDOMCounters"))
    return data


def visit(page, index):
    football = index % 2 == 1
    sport = "football" if football else "basketball"
    page.locator("#fDestinations button").nth(6 if football else 5).click()
    page.click("#fStation button:not([data-practice])")
    expect(page.locator("#liveCourt")).to_have_attribute("data-sport", sport)
    page.click('#liveCourt [data-side="0"][data-role="field"]')
    page.wait_for_selector("#courtPlay")
    page.wait_for_function("n => courtLife.renderers.length===n", arg=index + 1)
    page.keyboard.down("ArrowRight")
    try:
        page.wait_for_timeout(175)
    finally:
        page.keyboard.up("ArrowRight")
    page.wait_for_timeout(80)
    page.click("#courtExit")
    page.wait_for_selector("#fMap canvas")
    page.click("#fBack")
    page.locator("#fDestinations button").first.wait_for()
    page.wait_for_timeout(130)
    return sport


def failures(rounds, idle):
    errors = []
    for i, row in enumerate(rounds, 1):
        if row["entered"] != i or row["disposed"] != i:
            errors.append(f"Visit {i} did not close exactly one renderer")
        if row["lost"] or row["gl_error"]:
            errors.append(f"WebGL failure during visit {i}")
        if any(row["after_dispose"].values()) or any(row["retained"].values()):
            errors.append(f"Scene or renderer resources survived visit {i}")
        for kind, count in row["gpu"].items():
            # Three.js keeps a small set of placeholder textures bound on
            # the reusable canvas. These must stay at the warm-up level.
            if kind != "Texture" and count["live"]:
                errors.append(f"{count['live']} live {kind} handles after visit {i}")
    warm = rounds[:2]
    if idle["contexts"] != warm[-1]["contexts"] or idle["lost"] or idle["gl_error"]:
        errors.append("WebGL context count or status changed after warm-up")
    if idle["gpu"]["Texture"]["live"] > max(r["gpu"]["Texture"]["live"] for r in warm):
        errors.append("Bound texture count increased after warm-up")
    if idle["draws"] != rounds[-1]["draws"] or idle["frames"] != rounds[-1]["frames"]:
        errors.append("Court drew more frames after returning to the plaza")
    return errors


def main():
    cli = parser(__doc__)
    cli.add_argument("--cycles", type=int, default=16, help="Number of individual court visits.")
    args = cli.parse_args()
    if args.cycles < 2:
        cli.error("Choose at least two visits to exercise both sports.")
    with sync_playwright() as api, local_page(api, args.url, (1280, 800)) as page:
        page.add_init_script(MONITOR)
        cdp = page.context.new_cdp_session(page)
        cdp.send("HeapProfiler.enable")
        code = "CL" + uuid4().hex[:7].upper()
        page.goto(args.url + "/?reenter=1#mode=guest&room=" + code, wait_until="domcontentloaded")
        expect(page.locator("#presence")).to_contain_text(" / 6 人")
        page.evaluate(OBSERVE)
        page.click("#plazaShortcut")
        rounds = []
        for i in range(args.cycles):
            sport = visit(page, i)
            rounds.append(sample(page, cdp, sport))
        page.wait_for_timeout(3500)
        expect(page.locator("#fMap canvas")).to_be_visible()
        idle = sample(page, cdp, "idle")
    errors = failures(rounds, idle)
    result = {"visits": args.cycles, "idle_ms": 3500, "errors": errors,
              "after_idle": idle, "rounds": rounds}
    report(result, args.output, "check_court_lifecycle.json")
    if errors:
        raise AssertionError(errors[0])


if __name__ == "__main__":
    main()
