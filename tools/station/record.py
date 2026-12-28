"""Recreate the in-house replay with local WebGL, inputs and court effects.

Adapted from 看台竞技场 tools/movie/capture.py and tests/manual/local_browser.py.
A single headless browser renders six successive isolated takes. No HTTP server,
network media, microphones, system audio capture or game installation required.
"""
from argparse import ArgumentParser
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from studio import build

# The original 30 fps takes. The simulator runs at its own tick rate between
# every pair of frames. Inputs are timed in milliseconds, including releases.
TRIALS = {
    'dunk': ('basketball', [(180,'+Shift'),(181,'+ArrowUp'),(290,'+ArrowRight'),
        (750,'-ArrowRight'),(1770,'d'),(1850,'-ArrowUp'),(1880,'-Shift')], 3500, 719),
    'fb': ('football', [(310,'e'),(341,'+Shift'),(342,'+w'),(343,'+a'),(1520,'-a'),
        (1620,'-w'),(1621,'-Shift'),(1630,'+Space'),(1850,'+d'),(2485,'-Space'),(2495,'-d')], 5400, 719),
    'bb': ('basketball', [(400,'e'),(900,'+ArrowRight'),(1030,'e'),(1230,'-ArrowRight'),
        (1650,'q'),(2190,'+d'),(3220,'-d')], 5400, 11),
}
TITLES = {'dunk':'切入 · 单手劈扣','fb':'撞墙配合 · 远角破门','bb':'后撤步 · 弧顶三分'}
SCORES = {'dunk':[2,0], 'fb':[1,0], 'bb':[3,0]}


def capture(page, target, folder, key, alt, every):
    sport, events, length, seed = TRIALS[key]
    origin = target.as_uri()
    issues = []

    def route(request):
        url = request.request.url
        if url == origin or url.startswith(('data:', 'blob:')):
            request.continue_()
        else:
            issues.append('Blocked request ' + url[:100])
            request.abort()

    page.set_default_timeout(20000)
    page.route('**/*', route)
    page.on('pageerror', lambda error: issues.append(str(error)))
    page.on('console', lambda message: issues.append(message.text[:225]) if message.type == 'error' else None)
    page.clock.install(time='2026-12-26T18:00:00Z')
    page.clock.pause_at('2026-12-26T18:00:09Z')
    page.goto(origin, wait_until='domcontentloaded')
    page.evaluate('window.studioReady')
    page.clock.run_for(32)
    page.evaluate('options=>studio.start(options)', dict(sport=sport, seed=seed))
    page.clock.run_for(80)
    page.wait_for_timeout(135)
    page.evaluate('options=>studio.slate(options)', dict(key=key, alt=alt, duration=length, title=TITLES[key]))
    count = round(length * .03)
    progress = []
    cursor = t = 0
    for frame in range(count):
        end = round((frame + 1) * 1000 / 30)
        while cursor < len(events) and events[cursor][0] <= end:
            stamp, cmd = events[cursor]
            cursor += 1
            page.clock.run_for(stamp - t)
            t = stamp
            if cmd[0] == '+':
                page.keyboard.down(cmd[1:])
            elif cmd[0] == '-':
                page.keyboard.up(cmd[1:])
            else:
                page.keyboard.press(cmd)
        page.clock.run_for(end - t)
        t = end
        if issues:
            raise RuntimeError(issues[:4])
        state = page.evaluate('studio.state()')
        if not progress or progress[-1]['state'] != state:
            progress.append(dict(frame=frame, ms=t, state=state))
            print(folder.name, frame, state['call'], state['score'], flush=True)
        if not every or frame % every == 0:
            page.screenshot(path=folder/f'{frame:04d}.jpg', type='jpeg', quality=96)
    audio = page.evaluate('({events:take.events, library:take.library})')
    page.evaluate('window.finish()')
    if issues:
        raise RuntimeError(issues[:4])
    (folder/'sounds.json').write_text(json.dumps(audio), encoding='utf-8')
    log = dict(frames=count, kind=sport, steps=progress)
    (folder/'log.json').write_text(json.dumps(log, ensure_ascii=False, indent=2), encoding='utf-8')
    if not any(step['state']['score'] == SCORES[key] for step in progress):
        raise RuntimeError(f'Missing finish in {folder.name}, expected {SCORES[key]}')
    if not audio['events'] or not audio['library']:
        raise RuntimeError(f'No gameplay effects recorded for {folder.name}')
    print('done', folder.name, count, 'frames', len(audio['events']), 'events', flush=True)


def main():
    cli = ArgumentParser(description=__doc__)
    cli.add_argument('--sports', type=Path, help='Optional original sports project root containing dist/')
    cli.add_argument('--output', type=Path, required=True, help='New directory for the capture')
    cli.add_argument('--sample', type=int, default=0, help='Write every Nth frame for preview. Default records all.')
    cli.add_argument('--shots', default=','.join(TRIALS), help='Comma-separated plays from dunk,fb,bb')
    args = cli.parse_args()
    shots = args.shots.split(',')
    if args.sample < 0 or not all(key in TRIALS for key in shots) or len(set(shots)) != len(shots):
        cli.error('Use a non-negative sample interval and distinct shot keys from dunk,fb,bb')
    sports = args.sports.resolve(strict=True) if args.sports else None
    out = args.output.resolve()
    if out.exists():
        cli.error('Select a new output directory')
    out.mkdir(parents=True)
    target = out/'studio.html'
    build(target, sports)
    with sync_playwright() as api:
        browser = api.chromium.launch(
            channel=os.getenv('PLAYWRIGHT_CHANNEL', 'chrome') or None, headless=True,
            args=['--mute-audio', '--disable-background-networking', '--disable-component-update',
                  '--disable-default-apps', '--disable-sync', '--disable-extensions',
                  '--no-first-run', '--no-default-browser-check', '--enable-webgl',
                  '--disable-features=Translate,MediaRouter,OptimizationGuideModelDownloading'])
        try:
            for key in shots:
                for alt in (False, True):
                    folder = out / (key + ('-alt' if alt else ''))
                    folder.mkdir()
                    page = browser.new_page(viewport={'width':1280, 'height':720}, locale='zh-CN',
                                            device_scale_factor=1, service_workers='block', offline=True)
                    try:
                        capture(page, target, folder, key, alt, args.sample)
                    finally:
                        page.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()
