"""Exercise repeated hall changes and plaza visits on a local arena server.

Start node server.mjs. Use PLAYWRIGHT_CHANNEL=chrome for installed Chrome.
python tests/manual/check_plaza_lifecycle.py --rounds 18 --output qa

Each round opens the plaza, walks in every room and returns to the hall.
Six rounds cover the three themes at both capacities. Run at least twelve
to compare two full passes. Counts are WebGL objects, not GPU memory bytes.
The shared harness blocks external traffic and stubs live feeds and AI.
"""
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

from _court_browser import local_page, parser, report

SIZE = (1280, 800)
THEMES = ("esports", "basketball", "football")
PASS = 2 * len(THEMES)
IDLE_MS = 2100

# Do not keep strong references to canvases or WebGL objects. Remove deleted
# handles immediately, and prune collected wrappers at each measurement.
PROBE = """(() => {
  const contexts = [], records = new WeakMap(), handles = new WeakMap()
  const kinds = ['Buffer','Texture','Program','VertexArray','Framebuffer','Renderbuffer']
  const record = gl => {
    if (!records.has(gl)) {
      const r = {gl:new WeakRef(gl), frames:0, calls:0, objects:{}, lost:false}
      for (const kind of kinds) r.objects[kind] = new Set()
      contexts.push(r)
      records.set(gl,r)
      gl.canvas.addEventListener('webglcontextlost',()=>{ r.lost=true })
    }
    return records.get(gl)
  }
  const wrap = (proto, method, observe) => {
    const native = proto[method]
    if (!native) return
    proto[method] = function(...args) {
      const result = native.apply(this,args)
      observe(record(this),args,result)
      return result
    }
  }
  for (const proto of [WebGLRenderingContext.prototype,WebGL2RenderingContext.prototype]) {
    for (const kind of kinds) {
      wrap(proto,'create'+kind,(r,_,obj)=>{
        if (!obj) return
        const handle = new WeakRef(obj)
        handles.set(obj,handle)
        r.objects[kind].add(handle)
      })
      wrap(proto,'delete'+kind,(r,[obj])=>r.objects[kind].delete(handles.get(obj)))
    }
    wrap(proto,'clear',r=>{r.frames++;r.calls=0})
    for (const method of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced'])
      wrap(proto,method,r=>r.calls++)
  }
  const surface = id => records.get(document.querySelector('#'+id+' canvas')?.getContext('webgl2'))
  window.plazaCheck = {
    surface,
    frames:()=>[surface('stage').frames,surface('fMap').frames],
    snapshot() {
      const out = {webglCanvases:0, contextLosses:0}
      for (const kind of kinds) out[kind]=0
      for (const r of contexts) {
        const gl=r.gl.deref()
        if (r.lost || gl?.isContextLost()) out.contextLosses++
        if (!gl) continue
        out.webglCanvases++
        for (const kind of kinds) {
          const set=r.objects[kind]
          for (const h of set) if (!h.deref()) set.delete(h)
          out[kind]+=set.size
        }
      }
      return out
    }
  }
})()"""

# Use the original DOM controls, movement keys and frame callbacks. Never
# touch the court, practice or other activity buttons in these rooms.
WALK = """async reverse => {
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
  const map=document.getElementById('fMap'), canvas=map.querySelector('canvas')
  const destinations=[...document.querySelectorAll('#fDestinations button')]
  const surface=window.plazaCheck.surface
  await frame(); await frame()
  const hall=surface('stage'), plaza=surface('fMap')
  if (!hall?.calls || !plaza?.calls || destinations.length!==9) throw Error('Missing hall or plaza')
  const draws={hall:hall.calls,map:plaza.calls,rooms:[]}
  const order=[...destinations.keys()]
  if (reverse) order.reverse()
  for (const i of order) {
    const before=plaza.frames, button=destinations[i]
    button.click()
    await frame(); await frame()
    if (map.dataset.place!==button.textContent || plaza.frames===before || !plaza.calls)
      throw Error('Room did not draw: '+i)
    draws.rooms[i]=plaza.calls
    const origin=map.dataset.position, key=i%2?'a':'d'
    for (const phase of ['keydown','keyup']) {
      canvas.dispatchEvent(new KeyboardEvent(phase,{key,bubbles:true,cancelable:true}))
      await frame(); await frame()
    }
    if (map.dataset.position===origin) throw Error('No movement in room '+i)
    document.getElementById('fBack').click()
    await frame()
    if (map.dataset.place!=='球迷广场') throw Error('Could not leave room '+i)
  }
  return draws
}"""


def run(page, origin, rounds):
    scope = "PLZ" + uuid4().hex[:10].upper()
    blocked = []

    def guard(route):
        # Defer to the shared external-request and provider filters. Additionally
        # restrict room events and actions to this test's private guest scope.
        url = urlsplit(route.request.url)
        if url.path in ("/arena-room/events", "/arena-room/action"):
            args = parse_qs(url.query)
            if args.get("scope") != ["private:" + scope] or args.get("action") in (["game"], ["court"]):
                blocked.append("unexpected room or game action")
                return route.abort()
        return route.fallback()

    page.route("**/*", guard)
    page.add_init_script(PROBE)
    page.emulate_media(reduced_motion="reduce")
    session = page.context.new_cdp_session(page)
    page.goto(f"{origin}/#mode=guest&room={scope}", wait_until="domcontentloaded")
    presence = page.locator("#presence")
    expect(presence).to_have_text("1 / 6 人")
    draws, samples = {}, []
    for n in range(1, rounds + 1):
        theme = THEMES[(n - 1) % len(THEMES)]
        capacity = 6 if n % 2 else 16
        for control, value in [("#venueTheme", theme), ("#roomCapacity", str(capacity))]:
            if page.input_value(control) != value:
                page.select_option(control, value)
                expect(presence).to_have_text(f"1 / {page.input_value('#roomCapacity')} 人")
        expect(page.locator("#stage")).to_have_attribute("data-venue-theme", theme)
        page.click("#plazaShortcut")
        expect(page.locator("#fDestinations button")).to_have_count(9)
        sample = page.evaluate(WALK, n % 2 == 0)
        key = f"{theme}-{capacity}"
        if draws.setdefault(key, sample) != sample:
            raise AssertionError(f"Draw count changed for {key}: {draws[key]} -> {sample}")
        page.click("#fanPanel .dismiss")
        expect(page.locator("#fanPanel")).to_be_hidden()
        if blocked:
            raise AssertionError(blocked[0])
        if n % PASS == 0 or n == rounds:
            # Clear transient nameplate canvases before comparing resident objects.
            session.send("HeapProfiler.collectGarbage")
            stats = page.evaluate("plazaCheck.snapshot()")
            if stats["contextLosses"] or stats["webglCanvases"] < 2:
                raise AssertionError(f"Lost WebGL surface in round {n}: {stats}")
            if samples and any(stats[k] > samples[0][k] for k in stats):
                raise AssertionError(f"Resource growth in round {n}: {samples[0]} -> {stats}")
            samples.append({"round": n, **stats})

    page.wait_for_timeout(500)
    before = page.evaluate("plazaCheck.frames()")
    page.wait_for_timeout(IDLE_MS)
    after = page.evaluate("plazaCheck.frames()")
    if after != before:
        raise AssertionError(f"Idle frames changed: {before} -> {after}")
    first = next(iter(draws.values()))
    if any(s["map"] != first["map"] or s["rooms"] != first["rooms"] for s in draws.values()):
        raise AssertionError(f"Plaza draw counts depend on hall selection: {draws}")
    return {"browser": page.context.browser.version, "viewport": list(SIZE), "rounds": rounds,
            "roomWalks": rounds * 9, "fullPasses": rounds // PASS,
            "resources": samples, "idleMs": IDLE_MS, "idleRedraws": {"stage": 0, "fMap": 0},
            "drawCalls": {"halls": {k: v["hall"] for k, v in draws.items()},
                          "map": first["map"], "rooms": first["rooms"]}}


def main():
    cli = parser(__doc__)
    cli.add_argument("--rounds", type=int, default=18, help="Number of complete plaza visits (default 18).")
    args = cli.parse_args()
    if args.rounds < 1:
        cli.error("--rounds must be positive")
    with sync_playwright() as api, local_page(api, args.url, SIZE) as page:
        result = run(page, args.url, args.rounds)
    report(result, args.output, "plaza-lifecycle.json")


if __name__ == "__main__":
    main()
