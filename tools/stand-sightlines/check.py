"""Check every auditorium camera using an isolated local browser."""
import argparse
import base64
import json
import mimetypes
import os
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
DIST = Path(os.environ.get("STAND_ROOT", HERE.parents[1])).resolve() / "dist"
ORIGIN = "http://127.0.0.1:41951"
STAGE = """<!doctype html><meta charset="utf-8">
<style>
body{margin:0;background:#0b1422;overflow:hidden}
#stage{position:fixed;inset:0}#stage>canvas{z-index:1}
#screen{background:#141929 center/cover no-repeat}
</style>
<div id="walkTools" hidden></div>
<main id="stage"><div id="screen"></div><button id="playBall" hidden></button></main>"""


def local(route):
    """Fulfil the page and all modules in memory. No HTTP server is started."""
    url = urlsplit(route.request.url)
    if route.request.method != "GET" or f"{url.scheme}://{url.netloc}" != ORIGIN:
        return route.abort()
    if url.path == "/visual":
        return route.fulfill(content_type="text/html", body=STAGE)
    path = (DIST / unquote(url.path.lstrip("/"))).resolve()
    if not path.is_relative_to(DIST) or not path.is_file():
        return route.fulfill(status=404, body="")
    mime = "text/javascript" if path.suffix in (".js", ".mjs") else mimetypes.guess_type(str(path))[0]
    return route.fulfill(path=path, content_type=mime or "application/octet-stream")


def resolution(value):
    try:
        width, height = map(int, value.lower().split("x"))
        if not (240 <= width <= 3840 and 240 <= height <= 3840):
            raise ValueError
        return width, height
    except ValueError as error:
        raise argparse.ArgumentTypeError("Use WIDTHxHEIGHT, e.g. 390x844") from error


def poses(sizes, themes):
    for width, height in sizes:
        for cap in (6, 16):
            for theme in themes:
                for key in ["lobby", "entrance", *(f"seat{i}" for i in range(cap))]:
                    for mode in (("first", "third") if key.startswith("seat") else ("first",)):
                        yield width, height, {"cap": cap, "theme": theme, "key": key, "mode": mode}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--channel", choices=("chrome", "chromium"), default="chrome")
    parser.add_argument("--shots", choices=("sample", "all", "none"), default="sample")
    parser.add_argument("--viewport", action="append", type=resolution, help="Repeat to override both default viewports")
    parser.add_argument("--theme", choices=("esports", "football", "basketball"))
    args = parser.parse_args()
    sizes = list(dict.fromkeys(args.viewport or [(1440, 900), (390, 844)]))
    themes = [args.theme] if args.theme else ["esports", "football", "basketball"]
    output = args.output.resolve()
    if output.is_relative_to(DIST):
        parser.error("--output must be outside dist")
    output.mkdir(parents=True, exist_ok=True)
    rows, errors = [], []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, headless=True, args=[
            "--disable-background-networking", "--disable-component-update", "--mute-audio",
            "--no-first-run", "--enable-webgl", "--enable-unsafe-swiftshader",
            "--host-resolver-rules=MAP * ~NOTFOUND",
        ])
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 900},
                                    service_workers="block", reduced_motion="reduce", device_scale_factor=1)
            page.route("**/*", local)
            page.on("pageerror", lambda e: errors.append(str(e)[:500]))
            page.on("console", lambda m: errors.append(m.text[:500]) if m.type == "error" else None)
            page.goto(ORIGIN + "/visual", wait_until="domcontentloaded")
            page.evaluate((HERE / "measure.js").read_text(encoding="utf-8"))
            for width, height, pose in poses(sizes, themes):
                viewport = {"width": width, "height": height}
                if page.viewport_size != viewport:
                    page.set_viewport_size(viewport)
                row = page.evaluate("x => measure(x)", pose)
                frame = page.screenshot(type="jpeg", quality=76)
                row["composite"] = page.evaluate("s => checkComposite(s)", base64.b64encode(frame).decode("ascii"))
                rows.append(row)
                prefix = f"{width}x{height}" if args.viewport else str(width)
                suffix = "-third" if pose["mode"] == "third" else ""
                tag = f"{prefix}-{pose['theme']}{pose['cap']}-{pose['key']}{suffix}"
                if (row["covered"] or row["offscreen"] or row["idle"] or not row["aligned"]
                        or row["margin"] < 0 or row["composite"]["black"]
                        or row["points"] != 65 * 37 or (pose["key"] == "lobby" and not row["fans"])):
                    errors.append(tag)
                    print(tag, row["seat"], row["margin"], row["composite"], file=sys.stderr, flush=True)
                sample = pose["key"] in ("lobby", "entrance", "seat0", f"seat{pose['cap'] - 1}")
                if args.shots == "all" or (args.shots == "sample" and (sample or tag in errors)):
                    page.screenshot(path=output / f"{tag}.png")
            page.evaluate("closeScene()")
        finally:
            browser.close()
    summary = {
        "poses": len(rows),
        **{k: sum(r[k] for r in rows) for k in ("points", "covered", "offscreen", "idle")},
        **{k: [min(r[k] for r in rows), max(r[k] for r in rows)] for k in ("calls", "triangles")},
        "misaligned": sum(not r["aligned"] for r in rows),
        "clipped": sum(r["margin"] < 0 for r in rows),
        "blackFrames": sum(r["composite"]["black"] for r in rows),
        "seatViews": {m: sum(bool(r["seat"]) and r["mode"] == m for r in rows) for m in ("first", "third")},
        "minimumMargin": min(r["margin"] for r in rows),
        "errors": errors,
    }
    report = json.dumps({"summary": summary, "measurements": rows}, ensure_ascii=False, indent=2)
    (output / "report.json").write_text(report + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False))
    return int(bool(errors) or len(rows) != 48 * len(sizes) * len(themes))


if __name__ == "__main__":
    sys.exit(main())
