"""Check two local Chrome/Chromium clients on the running Blender arena build.

Start node server.mjs. Use PLAYWRIGHT_CHANNEL=chrome for installed Chrome.

python tests/manual/check_court_sync.py
python tests/manual/check_court_sync.py --url http://127.0.0.1:4173 --output qa

Each client joins the same isolated quick match through the UI. The check
compares simultaneous server snapshots, both views' rendered positions,
two-way passes and departure. Only aggregate measurements are saved.
"""
from contextlib import ExitStack
from uuid import uuid4

from playwright.sync_api import sync_playwright

from _court_browser import enter_stand, local_page, open_break_menu, parser, report

SIZE = (1280, 800)

# Observe events delivered to the real application. Keep the local slot number
# but never return any player's identity, nickname or room/session identifier.
EVENTS = """(() => {
  const results = window.courtCheck = {frames:[], poses:[]}
  const Native = window.EventSource
  window.EventSource = class extends Native {
    constructor(...args) {
      super(...args)
      let me
      this.addEventListener('room',event=>{me=JSON.parse(event.data).selfId})
      this.addEventListener('game', event=>{
        const g=JSON.parse(event.data).court
        if(!g)return
        const flight=g.ball.flight
        const t=Math.round(g.time*1000)
        results.slot=g.players.findIndex(p=>p.id===me)
        results.frames.push({
          t, sport:g.sport, score:g.score, owner:g.ball.owner,
          pass:flight?.kind==='pass'?[flight.from,flight.to]:null,
          humans:g.players.filter(p=>p.id).map(p=>p.slot),
          players:g.players.map(p=>[p.x,p.z,p.pose])
        })
      })
    }
  }
})()"""

# Observe the completed Three.js scene without replacing the game's renderer,
# setting player coordinates or changing physics.
RENDER = """async () => {
  const T=await import('/vendor/three.js')
  const after=T.Scene.prototype.onAfterRender
  T.Scene.prototype.onAfterRender=function(...args) {
    after?.apply(this,args)
    const frame=courtCheck.frames.at(-1)
    if(!frame)return
    const ball=this.children.find(o=>o.name===frame.sport)
    if(!ball)return
    const actors=this.children.filter(o=>o.userData.sportRig)
    if(actors.length===frame.players.length){
      courtCheck.poses.push({t:frame.t, players:actors.map(o=>o.position.x), ball:ball.position.x})
    }
  }
}"""


def pass_ball(pages, key, sender):
    receiver = 1 - sender
    pages[sender].keyboard.press(key)
    for page in pages:
        page.wait_for_function("""([a,b]) => {
            const flight=courtCheck.frames.find(f=>f.pass?.[0]===a && f.pass[1]===b)
            return flight && courtCheck.frames.some(f=>f.t>flight.t && f.owner===b)
        }""", arg=[sender, receiver], timeout=4500)


def verify(data, sport):
    first, second = data
    if (first["slot"], second["slot"]) != (0, 1):
        raise AssertionError("Expected the two blue field slots")
    by_time = [{f["t"]: f for f in client["frames"] if f["humans"] == [0, 1]} for client in data]
    a, b = by_time
    common = sorted(a.keys() & b.keys())
    if len(common) < 15:
        raise AssertionError("Too few simultaneous server snapshots")
    for t in common:
        if a[t] != b[t] or a[t]["sport"] != sport:
            raise AssertionError(f"{sport} clients disagreed at game time {t} ms")
    passes = []
    received = -1
    for origin in (0, 1):
        path = [origin, 1 - origin]
        start = next((t for t in common if t > received and a[t]["pass"] == path), None)
        if start is None:
            raise AssertionError(f"Missing common pass from slot {origin}")
        received = next((t for t in common if t > start and a[t]["owner"] == path[1]), None)
        if received is None:
            raise AssertionError(f"Missing reception by slot {path[1]}")
        passes.append({"route": path, "start_ms": start, "received_ms": received})
    views = []
    for client in data:
        poses = [p for p in client["poses"] if p["t"] >= passes[0]["start_ms"]]
        if len(poses) < 6:
            raise AssertionError("Too few rendered positions")
        # Left and Right are deliberately pressed by different clients. Check
        # both directions independently on both rendered courts.
        xs = [[p["players"][i] for p in poses] for i in (0, 1)]
        dx = [min(xs[0]) - xs[0][0], max(xs[1]) - xs[1][0]]
        balls = [p["ball"] for p in poses]
        span = max(balls) - min(balls)
        if not (dx[0] < -.15 and dx[1] > .15 and span > 1.2):
            raise AssertionError(f"Motion missing on client {client['slot']}")
        views.append({"slot": client["slot"], "rendered_samples": len(poses),
                      "movement_x_m": [round(v, 3) for v in dx], "ball_span_x_m": round(span, 3)})
    return {"equal_snapshots": len(common), "passes": passes, "views": views}


def play(pages, url, sport):
    a, b = pages
    for page in pages:
        page.goto(url + "/", wait_until="domcontentloaded")
        enter_stand(page)
        page.evaluate(RENDER)
        open_break_menu(page)
        page.click(f'[data-quick-court="{sport}"]')
        page.wait_for_selector("#liveCourt[open] #courtLobby")
    for page in pages:
        page.click('#liveCourt [data-side="0"][data-role="field"]')
        page.wait_for_selector("#courtPlay")
    for page in pages:
        page.wait_for_function("""() => courtCheck.frames.at(-1)?.humans.length===2 &&
                                   courtCheck.poses.length>0""")

    key = "s" if sport == "basketball" else "e"
    pass_ball(pages, key, 0)
    a.keyboard.down("ArrowLeft")
    b.keyboard.down("ArrowRight")
    try:
        a.wait_for_timeout(405)
    finally:
        a.keyboard.up("ArrowLeft")
        b.keyboard.up("ArrowRight")
    a.wait_for_timeout(190)
    pass_ball(pages, key, 1)
    a.wait_for_timeout(250)

    result = verify([page.evaluate("() => courtCheck") for page in pages], sport)
    b.click("#courtExit")
    a.wait_for_function("""() => {
        const active=courtCheck.frames.at(-1).humans
        return active.length===1 && active[0]===0
    }""")
    a.click("#courtExit")
    result["remote_exit"] = True
    return result


def main():
    args = parser(__doc__).parse_args()
    with sync_playwright() as api, ExitStack() as stack:
        suffix = "check-" + uuid4().hex
        pages = [stack.enter_context(local_page(api, args.url, SIZE, suffix)) for _ in range(2)]
        for page in pages:
            page.add_init_script(EVENTS)
        result = {sport: play(pages, args.url, sport) for sport in ("basketball", "football")}
    report(result, args.output, "check_court_sync.json")


if __name__ == "__main__":
    main()
