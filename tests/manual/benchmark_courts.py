"""Measure local basketball and football rendering using real Three.js scenes.

Start the arena with node server.mjs. Supply an optional second running build
for paired comparison. Use PLAYWRIGHT_CHANNEL=chrome for installed Chrome.

python tests/manual/benchmark_courts.py --output qa
python tests/manual/benchmark_courts.py --baseline http://127.0.0.1:4174 --passes 3 --output qa

The elapsed time covers simulation, rendering and one pixel readback per batch.
It excludes loading, network play, overlays and display refresh. This is a
batch benchmark, not a prediction of end-user FPS.
"""
from statistics import median
from playwright.sync_api import sync_playwright

from _court_browser import local_page, local_url, parser, report

SIZE = (1440, 900)
SPORTS = ("basketball", "football")
PLAN = {"opening_frames": 3, "warmup_batches": 2, "timed_batches": 6,
        "frames_per_batch": 8, "step_seconds": 1 / 40}
HTML = """<!doctype html><style>*{margin:0}canvas{width:100vw;height:100vh;display:block}</style>
<canvas></canvas>"""

MEASURE = """async ([sport, plan]) => {
  const [{createCourtView}, {createCourt, advanceCourt}, T] = await Promise.all([
    import('./court-view.js'), import('./court-world.mjs'), import('./vendor/three.js')
  ])
  // A disposed renderer can leave vertex-array bindings on its old
  // context. Start each sport with a clean WebGL drawing buffer.
  const canvas = document.createElement('canvas')
  document.querySelector('canvas').replaceWith(canvas)
  let renderer
  function Capture(options) {
    renderer = new T.WebGLRenderer({...options, preserveDrawingBuffer:true})
    return renderer
  }
  const g = createCourt(sport), player = g.players[0]
  player.id = 'local'
  player.name = '队长'
  const view = createCourtView(canvas,sport,Capture)
  const gl = renderer.getContext(), pixel = new Uint8Array(4)
  const counts = () => {
    const {calls,triangles} = renderer.info.render
    return {calls,triangles}
  }
  try {
    for(let i=0; i<plan.opening_frames; i++) view.render(g,player.id,1/60)
    const opening = counts()
    const startX=player.x, startZ=player.z
    function batch() {
      player.dz=-1
      player.sprint=true
      for(let i=0; i<plan.frames_per_batch; i++) {
        advanceCourt(g,plan.step_seconds)
        view.render(g,player.id,plan.step_seconds)
      }
      player.dz=0
      player.sprint=false
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    }
    for(let i=0; i<plan.warmup_batches; i++) batch()
    const ms=[]
    for(let i=0; i<plan.timed_batches; i++){
      const start=performance.now()
      batch()
      ms.push((performance.now()-start)/plan.frames_per_batch)
    }
    const distance=Math.hypot(player.x-startX,player.z-startZ)
    const error=gl.getError()
    if(gl.isContextLost() || error!==gl.NO_ERROR || !opening.calls ||
       !opening.triangles || !(distance>.3)) {
      throw Error(JSON.stringify({sport,opening,distance,error,lost:gl.isContextLost()}))
    }
    return {opening, moving_last_frame:counts(), distance_m:distance,
            batch_ms_per_frame:ms, drawing_buffer:[gl.drawingBufferWidth,gl.drawingBufferHeight]}
  } finally {
    view.dispose()
  }
}"""


def run(api, origin, version):
    with local_page(api, origin, SIZE) as page:
        target = origin + "/court-benchmark.html"
        page.route(target, lambda r: r.fulfill(body=HTML, content_type="text/html"))
        page.goto(target)
        result = {"version": version, "browser": page.context.browser.version}
        for sport in SPORTS:
            result[sport] = page.evaluate(MEASURE, [sport, PLAN])
            if result[sport]["drawing_buffer"] != list(SIZE):
                raise RuntimeError("Unexpected drawing buffer size")
        return result


def summarise(runs, sport):
    summary = {}
    for version in sorted({r["version"] for r in runs}):
        trials = [r[sport] for r in runs if r["version"] == version]
        samples = [ms for trial in trials for ms in trial["batch_ms_per_frame"]]
        if any(t["opening"] != trials[0]["opening"] for t in trials):
            raise RuntimeError(f"{version} {sport} opening counts varied across runs")
        summary[version] = {"opening": trials[0]["opening"], "batches": len(samples),
                            "median_ms_per_frame": median(samples)}
    if "baseline" in summary:
        old, new = summary["baseline"], summary["current"]
        def reduction(before, after):
            return round(100 * (1 - after / before), 2)
        cuts = {k: reduction(old["opening"][k], new["opening"][k]) for k in ("calls", "triangles")}
        cuts["median_ms_per_frame"] = reduction(old["median_ms_per_frame"], new["median_ms_per_frame"])
        summary["reduction_percent"] = cuts
    return summary


def main():
    cli = parser(__doc__)
    cli.add_argument("--baseline", type=local_url, help="Optional local reference build.")
    cli.add_argument("--passes", type=int, default=1, help="Repeat the complete test order with fresh browser sessions.")
    args = cli.parse_args()
    if args.passes < 1:
        cli.error("Specify at least one pass.")
    order = [("current", args.url)] * 2
    if args.baseline:
        if args.baseline == args.url:
            cli.error("Use different origins for the two builds.")
        reference = ("baseline", args.baseline)
        order = [reference, *order, reference]
    runs = []
    for _ in range(args.passes):
        with sync_playwright() as api:
            runs.extend(run(api, origin, label) for label, origin in order)
    result = {"passes": args.passes, "plan": PLAN, "viewport": list(SIZE), "pixel_ratio": 1,
              "summary": {s: summarise(runs, s) for s in SPORTS}, "runs": runs}
    report(result, args.output, "benchmark_courts.json")


if __name__ == "__main__":
    main()
