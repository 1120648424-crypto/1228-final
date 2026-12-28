"""Extract the live local scene layouts and canvas textures for studio.py.

python blender/capture.py /tmp/arena-frames [esports16 football16 ...]
Needs Playwright with Chrome, or --channel chromium with Playwright Chromium.
No backend, network provider, running game, or account is required.
"""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import urlparse
import argparse
import json
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
DEFAULTS = ['esports16', 'basketball16', 'football16', 'esports6', 'basketball6', 'football6',
            'courtBasketball', 'courtFootball', 'cage', 'shoot', 'kick', 'plaza',
            *[f'room{i}' for i in range(9)]]


class LocalFiles(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

    def guess_type(self, path):
        if path.endswith(('.js', '.mjs')): return 'text/javascript'
        return super().guess_type(path)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('out', type=Path)
    cli.add_argument('scenes', nargs='*', default=DEFAULTS)
    cli.add_argument('--channel', default='chrome')
    args = cli.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    handler = partial(LocalFiles, directory=ROOT.parent/'dist')
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}'
        browser = pw.chromium.launch(channel=args.channel, headless=True, args=['--mute-audio'])
        try:
            page = browser.new_page(viewport={'width': 1440, 'height': 900}, service_workers='block')
            page.route('**/*', lambda route: route.continue_()
                       if urlparse(route.request.url).netloc == urlparse(origin).netloc else route.abort())
            page.route(origin+'/studio.html', lambda route: route.fulfill(content_type='text/html',
                       body='<!doctype html><meta charset="utf-8"><title>Grandstand</title><body>'))
            capture = (ROOT/'capture.js').read_text(encoding='utf-8')
            for key in args.scenes:
                if key not in DEFAULTS: raise ValueError('Unknown scene '+key)
                page.goto(origin+'/studio.html', wait_until='domcontentloaded')
                meta = page.evaluate(capture, key)
                # Chunk the protocol traffic to handle high resolution canvas atlases.
                target = args.out/(key+'.json')
                with target.with_suffix('.part').open('w', encoding='utf-8') as f:
                    for offset in range(0,meta['length'],1024*1024):
                        f.write(page.evaluate('i=>window.snapshot.slice(i,i+1048576)', offset))
                target.with_suffix('.part').replace(target)
                print(key, json.dumps(meta), flush=True)
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__': main()
