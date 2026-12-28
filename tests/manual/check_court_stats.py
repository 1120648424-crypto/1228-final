"""Check two local players' live scorecards and play basketball to 11 points.

With node server.mjs running on a loopback address, run e.g.
PLAYWRIGHT_CHANNEL=chrome python tests/manual/check_court_stats.py --url http://127.0.0.1:4195 --output qa

The two isolated clients first pass within the blue team using a keyboard
and compact on-screen controls. One then rejoins as orange. Every basket
and turnover comes from ordinary play; no score or simulation clock is set.
Only aggregate results and optional scorecard crops are written to disk.
"""
from contextlib import ExitStack
from time import monotonic
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

from _court_browser import enter_stand, local_page, open_break_menu, parser, report

SIZES = ((1100, 700), (390, 844))
SUMMARY = "#courtSummary"
SCORE = "#liveCourt .courtTop"

# Keep only game data. In particular, do not retain player identities,
# event URLs, session identifiers, names or credentials.
WATCH = """(() => {
  const events = window.courtRecords = []
  const Native = window.EventSource
  window.EventSource = class extends Native {
    constructor(...args) {
      super(...args)
      this.addEventListener('game', event => {
        const g=JSON.parse(event.data).court
        if(!g)return
        const fl=g.ball.flight
        events.push({
          t:Math.round(g.time*1000), start:Math.round(g.startedAt*1000),
          sport:g.sport, score:g.score, stats:g.stats, winner:g.winner??null,
          owner:g.ball.owner, clear:g.clearTeam??null, reset:g.reset>0,
          players:g.players.filter(p=>p.id).map(p=>p.slot),
          motion:g.players.map(p=>[p.x,p.z,p.pose]),
          flight:fl?[fl.loose?'loose':fl.kind,fl.from,fl.to]:null,
          release:fl?.start??null
        })
      })
    }
  }
})()"""

READ = """() => {
  const box=document.querySelector('#courtSummary')
  const text=node=>node.textContent.trim().replaceAll(' ','')
  return {scores:[...box.querySelectorAll('.summaryScore b')].map(text),
          rows:[...box.querySelectorAll('.courtRows>div')].map(r=>[...r.children].map(text))}
}"""


def latest(page):
    return page.evaluate("courtRecords.at(-1)")


def join(page, sport, team):
    open_break_menu(page)
    page.click(f'[data-quick-court="{sport}"]')
    page.wait_for_selector("#liveCourt[open] #courtLobby")
    page.click(f'#liveCourt [data-side="{team}"][data-role="field"]')
    page.wait_for_selector("#courtPlay")
    page.wait_for_selector(SCORE)


def toggle(page, keyboard, opened):
    if keyboard:
        page.keyboard.press("v")
    else:
        page.click(SCORE)
    expect(page.locator(SCORE)).to_have_attribute("aria-expanded", str(opened).lower(), timeout=1800)
    expect(page.locator(SUMMARY)).to_be_visible(visible=opened)


def check_card(page, frame):
    hoops = frame["sport"] == "basketball"
    a, b = frame["score"]
    lines = frame["stats"]
    expected = [
        ("命中/出手" if hoops else "进球/射门", lambda r: f"{r['made']}/{r['shots']}"),
        ("成功/传球", lambda r: f"{r['complete']}/{r['passes']}"),
        ("助攻", lambda r: str(r["assists"])),
        ("篮板" if hoops else "扑救", lambda r: str(r["boards" if hoops else "saves"])),
        ("抢断与封盖" if hoops else "抢断与封堵", lambda r: str(r["stops"])),
    ]
    card = {"scores": [f"蓝队{a}", f"{b}橙队"],
            "rows": [[fmt(lines[0]), label, fmt(lines[1])] for label, fmt in expected]}
    rendered = page.evaluate(READ)
    if card != rendered:
        raise AssertionError(f"Scorecard does not match server: {rendered} vs {card}")
    return rendered


def pass_pair(pages, sport):
    for sender in (0, 1):
        if sender:
            pages[1].click('#courtPlay [data-move="pass"]')
        else:
            pages[0].keyboard.press("s" if sport == "basketball" else "e")
        for page in pages:
            page.wait_for_function("""n=>courtRecords.some(f=>f.owner===2-n &&
                f.stats[0].complete===n && f.stats[0].passes===n)""", arg=sender + 1, timeout=3000)
    for index, page in enumerate(pages):
        toggle(page, index == 0, True)
    frame = latest(pages[0])
    for page in pages:
        check_card(page, frame)
    for index, page in enumerate(pages):
        toggle(page, index == 0, False)
    return frame["stats"][0]


def play_to_end(pages, timeout):
    blue, orange = pages
    # Exit and rejoin through the UI. The first blue client keeps the
    # court alive while the other player takes the opposing lead slot.
    orange.click("#courtExit")
    blue.wait_for_function("courtRecords.at(-1).players.length===1")
    join(orange, "basketball", 1)
    for page in pages:
        page.wait_for_function("courtRecords.at(-1).players.join(',')==='0,2'")
        row = latest(page)["stats"][0]
        if row["complete"] < 2 or row["passes"] < 2:
            raise AssertionError("Changing players lost the opening passes")

    deadline = monotonic() + timeout
    while monotonic() < deadline:
        blue.wait_for_function("""() => {
          const f=courtRecords.at(-1)
          return f.winner!==null || !f.reset && [0,2].includes(f.owner)
        }""", timeout=30000)
        frame = latest(blue)
        if frame["winner"] is not None:
            return frame
        slot = frame["owner"]
        if slot not in (0, 2):
            continue
        page = pages[slot // 2]
        if frame["clear"] is not None:
            # Recover the ball behind the arc before taking the next shot.
            page.keyboard.down("Shift")
            page.keyboard.down("ArrowDown")
            try:
                page.wait_for_function("""([slot,t])=>{
                  const f=courtRecords.at(-1)
                  return f.t>=t && (f.owner!==slot||f.clear===null||f.t-t>2300)
                }""", arg=[slot, frame["t"]], timeout=5000)
            finally:
                page.keyboard.up("ArrowDown")
                page.keyboard.up("Shift")
            continue
        page.keyboard.down("d")
        try:
            page.wait_for_function("""([slot,t])=>{
              const f=courtRecords.at(-1)
              return f.t>=t && (f.owner!==slot||f.t-t>1550)
            }""", arg=[slot, frame["t"]], timeout=4500)
        finally:
            page.keyboard.up("d")
    raise AssertionError(f"No winner after {timeout}s, last score {latest(blue)['score']}")


def new_game(pages, final, output):
    winner = final["winner"]
    if final["score"][winner] < 11:
        raise AssertionError("End card appeared before the winning basket")
    for i, page in enumerate(pages):
        expect(page.locator("#courtSummary .summaryScore span")).to_have_text("终场")
        expect(page.locator("#courtSummary header strong")).to_have_text(
            "你赢了！" if i == winner else ("蓝队" if winner == 0 else "橙队") + "获胜")
        check_card(page, final)
        if output:
            page.locator(SUMMARY).screenshot(path=str(output / f"basketball-result-{i}.png"),
                                              animations="disabled")

    for page in pages:
        page.wait_for_function("t=>courtRecords.at(-1).start>t", arg=final["start"], timeout=8500)
        expect(page.locator(SUMMARY)).to_be_hidden()
        expect(page.locator(SCORE)).to_have_attribute("aria-expanded", "false")
    start = pages[0].evaluate("t=>courtRecords.find(f=>f.start>t)", final["start"])
    elapsed = start["t"] - final["t"]
    if not 4900 <= elapsed <= 5100:
        raise AssertionError(f"Unexpected end-card duration {elapsed}ms in game time")
    if start["score"] != [0, 0] or any(any(r.values()) for r in start["stats"]):
        raise AssertionError(f"New round inherited statistics: {start}")
    for i, page in enumerate(pages):
        toggle(page, i == 0, True)
        check_card(page, start)
    return {"score": final["score"], "winner": winner, "stats": final["stats"],
            "restart_ms": elapsed, "new_round_zero": True}


def audit(pages, sport):
    samples = [{f["t"]: f for f in page.evaluate("courtRecords") if len(f["players"]) == 2}
               for page in pages]
    common = sorted(samples[0].keys() & samples[1].keys())
    if len(common) < 12:
        raise AssertionError("Not enough common two-player snapshots")
    flights = set()
    seen_end = seen_restart = False
    last = None
    for t in common:
        f = samples[0][t]
        if f != samples[1][t] or f["sport"] != sport:
            raise AssertionError(f"Clients diverged at {t}ms")
        if f["flight"] and f["flight"][0] == "pass":
            flights.add(tuple(f["flight"][1:]))
        seen_end |= f["winner"] is not None
        seen_restart |= seen_end and f["winner"] is None
        for team, row in enumerate(f["stats"]):
            if row["assists"] > row["made"] or row["made"] > row["shots"] or row["complete"] > row["passes"]:
                raise AssertionError(f"Inconsistent counts at {t}ms: {row}")
            if last and last["start"] == f["start"]:
                previous = last["stats"][team]
                if any(v < previous[k] for k, v in row.items()):
                    raise AssertionError(f"Counts went backwards at {t}ms")
                # Only compare consecutive broadcasts. The departing client
                # misses part of the possession while selecting a new slot.
                if t - last["t"] <= 75:
                    made = int(f["score"][team] > last["score"][team])
                    if row["made"] - previous["made"] != made:
                        raise AssertionError(f"Make counted incorrectly at {t}ms")
                    if f["flight"] and f["release"] != last["release"]:
                        kind, sender, _ = f["flight"]
                        side = sender // (3 if sport == "football" else 2)
                        field = "passes" if kind == "pass" else "shots"
                        if side == team and kind not in ("rebound", "loose") and row[field] - previous[field] != 1:
                            raise AssertionError(f"Release did not count exactly once at {t}ms")
            if sport == "football" and f["score"][team] != row["made"]:
                raise AssertionError("Goals and score disagree")
            if sport == "basketball" and not 2*row["made"] <= f["score"][team] <= 3*row["made"]:
                raise AssertionError("Basket count and score disagree")
        last = f
    if not {(0, 1), (1, 0)}.issubset(flights):
        raise AssertionError("Missing opening passes")
    if sport == "basketball" and not (seen_end and seen_restart):
        raise AssertionError("Clients did not share both the final and the restart")
    return len(common)


def play(pages, origin, sport, timeout, output):
    for page in pages:
        page.goto(origin + "/", wait_until="domcontentloaded")
        enter_stand(page)
    for page in pages:
        join(page, sport, 0)
    for page in pages:
        page.wait_for_function("courtRecords.at(-1)?.players.join(',')==='0,1'")
    result = {"opening": pass_pair(pages, sport)}
    if sport == "basketball":
        final = play_to_end(pages, timeout)
        result["final"] = new_game(pages, final, output)
    result["equal_snapshots"] = audit(pages, sport)
    for page in pages:
        page.click("#courtExit")
    return result


def main():
    cli = parser(__doc__)
    cli.add_argument("--timeout", type=int, default=135, help="Basketball time limit in seconds.")
    args = cli.parse_args()
    if args.timeout < 1:
        cli.error("--timeout must be positive")
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as api, ExitStack() as stack:
        suffix = "stats-" + uuid4().hex
        pages = [stack.enter_context(local_page(api, args.url, size, suffix)) for size in SIZES]
        for page in pages:
            page.add_init_script(WATCH)
        results = {sport: play(pages, args.url, sport, args.timeout, args.output)
                   for sport in ("football", "basketball")}
    report(results, args.output, "court-stats.json")


if __name__ == "__main__":
    main()
