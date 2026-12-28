"""Shared local-only Playwright harness for the optional court checks."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import runpy
from urllib.parse import parse_qsl, urlencode, urlsplit


TESTS = Path(__file__).resolve().parents[1]
enter_stand = runpy.run_path(str(TESTS / "stand_entry.py"))["enter_stand"]
local_reel = runpy.run_path(str(TESTS / "viewer_offline.py"))["local_reel"]


def open_break_menu(page):
    """Quick games are reached from the lobby's More menu, including on re-entry."""
    activate = page.tap if page.evaluate('navigator.maxTouchPoints > 0') else page.click
    activate('#homeMore')
    activate('#homeRestBtn')
    page.wait_for_selector('#standPause[open]')


def local_url(value):
    """Accept the HTTP origin of a local arena server, without credentials."""
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError:
        raise argparse.ArgumentTypeError("Invalid local server address") from None
    if (parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost", "::1")
            or parsed.username is not None or parsed.password is not None
            or parsed.path not in ("", "/") or parsed.query or parsed.fragment or port == 0):
        raise argparse.ArgumentTypeError("Use a loopback URL such as http://127.0.0.1:4173")
    host = "[::1]" if parsed.hostname == "::1" else parsed.hostname
    return f"http://{host}" + (f":{port}" if port and port != 80 else "")


def parser(description):
    cli = argparse.ArgumentParser(description=description,
                                  formatter_class=argparse.RawDescriptionHelpFormatter)
    cli.add_argument("--url", type=local_url,
                     default=os.getenv("VENUE_TEST_URL", "http://127.0.0.1:4173"),
                     help="Local arena origin, defaults to VENUE_TEST_URL or port 4173.")
    cli.add_argument("--output", type=Path, help="Also save JSON to this directory.")
    return cli


@contextmanager
def local_page(api, origin, size, room_suffix=None):
    """Use a fresh browser for each client, without a persistent profile."""
    def local_only(route):
        req = route.request
        if not req.url.startswith(origin + "/"):
            return route.abort("blockedbyclient")
        u = urlsplit(req.url)
        # Do not trigger any feeds, model providers or platform lookups via
        # the local Node server. Only the game and its static assets are live.
        if u.path == "/arena-companion":
            return route.fulfill(json={"available": False, "cloud": False, "local": False})
        if u.path in ("/arena-live", "/arena-schedule", "/arena-esports", "/arena-broadcasts"):
            return route.fulfill(json={"games": [], "events": [], "matches": [], "live": []})
        if u.path in ("/arena-room/events", "/arena-room/action") and room_suffix:
            # Share an isolated scope between the two local clients. Preserve
            # the server's real event stream, action payloads and responses.
            args = dict(parse_qsl(u.query, keep_blank_values=True))
            if args.get("scope") in ("quick:basketball", "quick:football"):
                args["scope"] += ":" + room_suffix
                return route.continue_(url=u._replace(query=urlencode(args)).geturl())
        return route.continue_()

    browser = api.chromium.launch(
        channel=os.getenv("PLAYWRIGHT_CHANNEL") or None, headless=True,
        args=["--enable-webgl", "--mute-audio", "--disable-background-networking",
              "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE [::1]"])
    try:
        context = browser.new_context(viewport=dict(zip(("width", "height"), size)),
                                      device_scale_factor=1, service_workers="block")
        local_reel(context)
        context.route("**/*", local_only)
        if hasattr(context, "route_web_socket"):
            context.route_web_socket("**/*", lambda ws: ws.close())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(12000)
        yield page
        if errors:
            raise RuntimeError(f"Browser raised {len(errors)} errors. First error: {errors[0]}")
    finally:
        browser.close()


def report(result, directory, filename):
    text = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False)
    if directory:
        directory.mkdir(parents=True, exist_ok=True)
        (directory / filename).write_text(text + "\n", encoding="utf-8")
    print(text)
