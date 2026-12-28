#!/usr/bin/env python3
"""Exercise the break menu on a fresh loopback site and a single local HTML file.

python3 -B tools/build-offline.py --output /tmp/stand.html
python3 -B tests/stand-intermission.py --offline /tmp/stand.html --output /tmp/stand-break

Requires Python Playwright, Chrome with WebGL 2 and H.264, and Node for the
web edition. No remote URL, microphone, clipboard or persistent profile is used.
"""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import runpy
import select
import shutil
import subprocess
from urllib.parse import urldefrag

from playwright.sync_api import sync_playwright


ROOT = Path(os.environ.get('STAND_ROOT',Path(__file__).resolve().parents[1])).resolve()
local_reel = runpy.run_path(str(Path(__file__).with_name('viewer_offline.py')))['local_reel']
enter_stand = runpy.run_path(str(Path(__file__).with_name('stand_entry.py')))['enter_stand']
SIZES = {'desktop': (1280, 800), 'touch': (390, 844), 'landscape': (844, 390)}
SPORTS = ('basketball', 'football', 'cage')
MEDIA = """() => {
    const v = document.querySelector('#screen video');
    return {paused:v.paused, muted:v.muted, volume:v.volume, time:v.currentTime,
            lobby:v.dataset.lobby==='true', film:v.dataset.film};
}"""
PLAY = '#standTransport [data-transport=play]'


@contextmanager
def loopback():
    # The local flag switches off schedule and model services. Pass no secrets.
    env = {'HOST': '127.0.0.1', 'STAND_LOCAL': '1', 'PORT': '0'}
    proc = subprocess.Popen([shutil.which('node') or 'node', 'server.mjs'], cwd=ROOT,
                            env=env, stdout=subprocess.PIPE, text=True)
    try:
        assert select.select([proc.stdout], [], [], 12)[0], '站点启动超时'
        match = re.fullmatch(r'(?:看台已启动 · 端口 |Arena running on port )(\d+)', proc.stdout.readline().strip())
        assert match and 1024 <= int(match[1]) <= 65535, '站点未成功启动'
        yield 'http://127.0.0.1:' + match[1] + '/'
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
        proc.stdout.close()


class Check:
    def __init__(self, browser, root, output, layout, *, storage=True):
        self.file = root.startswith('file:')
        self.root, self.output = root, output
        self.mobile = layout != 'desktop'
        self.landscape = layout == 'landscape'
        self.notes = {'screens': [], 'trips': [], 'blocked': 0, 'errors': [], 'seats': {}, 'park': {}}
        width, height = SIZES[layout]
        self.ctx = browser.new_context(viewport={'width': width, 'height': height},
            has_touch=self.mobile, is_mobile=self.mobile, service_workers='block',
            accept_downloads=False, locale='zh-CN')
        self.ctx.route('**/*', self.route)
        if storage:
            local_reel(self.ctx)
        self.ctx.route_web_socket('**/*', lambda ws: ws.close())
        self.output.mkdir(exist_ok=True, parents=True)

    def route(self, route):
        target = urldefrag(route.request.url).url
        if (target.startswith(('blob:', 'data:', 'about:')) or target == self.root or
                not self.file and target.startswith(self.root)):
            return route.continue_()
        self.notes['blocked'] += 1
        return route.abort()

    def start(self, fragment=''):
        self.page = p = self.ctx.new_page()
        p.set_default_timeout(9000)
        p.on('pageerror', lambda e: self.notes['errors'].append(str(e).splitlines()[0][:120]))
        p.on('crash', lambda _: self.notes['errors'].append('crash'))
        p.goto(self.root + fragment, wait_until='domcontentloaded', timeout=30000)
        p.wait_for_function('() => document.querySelector("#screen video")?.videoWidth > 0', timeout=20000)
        assert p.locator('body.stand-flat').count() == 0, '3D 初始化失败'
        if not fragment:
            enter_stand(p)
            self.welcome()

    def click(self, selector):
        button = self.page.locator(selector)
        button.tap() if self.mobile else button.click()

    def photo(self, name):
        path = self.output / (name + '.jpg')
        self.page.screenshot(path=str(path), type='jpeg', quality=90, timeout=15000)
        self.notes['screens'].append(path.name)

    def video(self):
        return self.page.evaluate(MEDIA)

    def active_video(self):
        self.page.wait_for_function("""t => {
          const v = document.querySelector('#screen video');
          return !v.paused && v.readyState >= 2 && Math.abs(v.currentTime - t) > .1;
        }""", arg=self.video()['time'])

    def welcome(self):
        """A silent, live-first lobby has one pause button and no timeline."""
        p = self.page
        p.wait_for_function("""()=>{
          const v=document.querySelector('#screen video[data-lobby=true][data-film=stand]')
          return v?.videoWidth>0 && v.readyState>=2 && !v.paused && !v.error
        }""")
        self.active_video()
        assert p.locator('#standTransport').is_hidden() and p.locator('#heroAudio').is_hidden()
        if p.is_visible('#home'):
            assert p.is_visible('#landingOptions #heroToggle') and p.is_visible('#tuneWatch')
            assert not p.input_value('#tuneId').strip()
        return self.video()

    def choose_replay(self):
        """A manual seat alone must not opt the viewer into the replay."""
        p = self.page
        before = self.seat()
        self.welcome()
        if p.is_visible('#sourceSwitch'):
            self.click('#sourceSwitch')
        else:
            self.click('#roomMenu')
            self.click('#settings')
        self.click('#roomReplay')
        p.wait_for_selector('#standTransport:visible')
        p.wait_for_function("""()=>{
            const v=document.querySelector('#screen video[data-film=stand]:not([data-lobby=true])')
            return v?.videoWidth>0 && v.readyState>=2 && !v.paused
        }""")
        self.active_video()
        assert self.seat()==before, '切换到回放时原座位或视角变化'
        return before

    def audible(self):
        assert not self.video()['lobby'] and self.page.is_visible(PLAY)
        if self.video()['muted']:
            self.click('#standTransport [data-transport=mute]')
        v = self.video()
        assert not v['muted'] and v['volume'] > 0 and not v['paused'], v
        return v

    def check_park(self, shared):
        # Check the media element itself, independently of Chrome's output mute.
        v = self.video()
        if shared:
            assert not v['paused'] and (v['muted'] or not v['volume']), ('好友房应在本机静音并保持同步', v)
        else:
            assert v['paused'], ('进入活动未暂停视频', v)
        return v

    def returned(self, before, shared=False):
        p = self.page
        p.wait_for_function("""() => !document.querySelector(
            'dialog[open],body.playing,body.quick-fight,aside:not([hidden]),:popover-open')""")
        v = self.video()
        if before['paused']:
            assert v['paused'] and abs(before['time'] - v['time']) < .15, (before, v)
        else:
            self.active_video()
        v = self.video()
        assert before['muted'] == v['muted'] and abs(before['volume'] - v['volume']) < .01, (before, v)
        assert (before['film'],before['lobby']) == (v['film'],v['lobby']), (before,v)
        if not shared:
            btn = '#heroToggle' if p.is_visible('#home') else PLAY
            self.click(btn)
            assert self.video()['paused'] != before['paused']
            if not before['paused']:
                self.click(btn)
            self.active_video()
        if p.is_visible('#home'):
            self.welcome()
        assert not p.is_visible('#gameHud') and not p.is_visible('#matchOverlay')

    def court(self, sport, label):
        p = self.page
        p.wait_for_selector('#liveCourt[open][data-sport=' + sport + '] #courtLobby')
        p.wait_for_function('() => document.querySelector("#courtPoster").naturalWidth > 0')
        if label.startswith('lobby-'):
            self.photo(label + '-choice')
        self.click('#courtLobby [data-role=field][data-side="0"]')
        p.wait_for_selector('#courtPlay .courtTop')
        assert '蓝队' in p.inner_text('#courtState')
        if self.mobile:
            self.click('#courtStick')
            self.click('.courtTop')
        else:
            p.keyboard.down('ArrowRight')
            try:
                p.wait_for_function('() => !!document.querySelector("#courtKeys kbd.pressed")')
            finally:
                p.keyboard.up('ArrowRight')
            p.keyboard.press('v')
        p.wait_for_selector('section#courtSummary')
        self.click('.courtTop')
        p.wait_for_selector('#courtSummary', state='hidden')
        assert p.locator('#courtCanvas').evaluate('c => c.width > 0 && c.height > 0')

    def fight(self):
        p = self.page
        p.wait_for_selector('body.playing #fightBoard')
        p.wait_for_function("() => document.querySelector('#gameHud').dataset.combat === 'live'")
        if self.mobile:
            self.click('#hudFight [data-game-command=punch]')
        else:
            p.keyboard.press('j')
        p.wait_for_function("""() => {
          const hp = document.querySelector('#fightBoard .awaySide b').textContent;
          return parseInt(hp, 10) < 100 || document.querySelector('#hudFight .swinging');
        }""")

    def drill(self, sport, command):
        p = self.page
        p.wait_for_selector('body.playing #matchOverlay[data-theme=' + sport + ']')
        # A quick tap latches a charge. A longer press may have already
        # launched the ball. Never issue a second shot before a server reply.
        button = '#hudSports [data-game-command=' + command + ']'
        if p.text_content(button) == '点按出手':
            self.click(button)
        p.wait_for_function("() => document.querySelector('#practiceRecord').textContent.includes(' / 1')")

    def play(self, sport, label, shared=False, command=None):
        p = self.page
        team = sport != 'cage' and not command
        if team:
            self.court(sport, label)
        elif sport == 'cage':
            self.fight()
        else:
            self.drill(sport, command)
        first = self.check_park(shared)
        self.photo(label)
        if self.file and label.startswith('lobby-'):
            if self.mobile:
                self.click('#soloCourtPause' if team else '#soloMatchPause')
            else:
                p.keyboard.press('p')
            p.wait_for_selector('#soloBreak[open]')
            self.check_park(False)
            self.click('#soloResume')
            p.wait_for_selector('#soloBreak', state='hidden')
        p.wait_for_timeout(180)
        then = self.check_park(shared)
        delta = round(abs(then['time'] - first['time']), 3)
        self.notes['park'][label] = dict(paused=then['paused'], muted=then['muted'], delta=delta)
        if shared:
            assert delta > .05, '好友房进度意外停滞'
        else:
            assert delta < .04, '视频仍在后台推进'
        if label.startswith('legacy-') and not self.mobile:
            p.keyboard.press('Escape')
        else:
            self.click('#courtExit' if team else '#gameReturn')

    def quick_menu(self, sport):
        self.click('#homeMore')
        self.click('#homeRestBtn')
        self.page.wait_for_selector('#standPause[open]')
        if sport == SPORTS[0]:
            self.photo('break-menu')
        self.click('#quickFight' if sport == 'cage' else '[data-quick-court=' + sport + ']')

    def lobby(self, legacy=False):
        if not legacy:
            self.start()
            self.photo('hall')
        for sport in SPORTS:
            label = ('legacy-' if legacy else 'lobby-') + sport
            if legacy:
                self.start('#play=' + sport)
                before = dict(self.video(), paused=False)
                assert before['lobby']
            else:
                before = self.welcome()
                self.quick_menu(sport)
            self.play(sport, label)
            self.returned(before)
            p = self.page
            assert p.is_visible('#sitStart') and p.evaluate('!location.hash')
            assert p.locator('#standPause button:disabled').count() == 0
            self.notes['trips'].append(label)
            if legacy:
                p.close()
        if not legacy:
            # Reopening after all three activities must preserve a manual pause.
            self.click('#heroToggle')
            before = self.video()
            assert before['paused']
            self.quick_menu('football')
            self.page.wait_for_selector('#courtLobby')
            self.click('#courtExit')
            self.returned(before)
            self.photo('hall-return')
            self.notes['trips'].append('paused-reopen')

    def seat(self):
        p = self.page
        p.wait_for_function("""() => document.querySelector('#seatStatus').textContent.endsWith('已入座') &&
          !!document.querySelector('#seatMap button[data-state=mine]')""", timeout=24000)
        button = p.locator('#seatMap button[data-state=mine]')
        assert button.count() == 1
        mine = button.get_attribute('data-seat')
        assert p.text_content('#seatStatus').startswith(mine)
        return (mine, p.get_attribute('#seatStatus', 'data-player-position'),
                p.get_attribute('#viewToggle', 'aria-pressed'), p.input_value('#venueTheme'))

    def room_menu(self):
        self.click('#roomMenu')
        self.click('#breakRoom')
        self.page.wait_for_selector('#gamesPanel:visible')

    def seated(self, sport):
        p = self.page
        theme = 'esports' if sport == 'cage' else sport
        self.click('button[data-hall=' + theme + ']')
        if self.landscape:
            self.click('button[data-capacity="6"]')
            self.click('#pickStart')
            self.click('#seatMap[open] button[data-seat=D05]')
        else:
            self.click('#sitStart')
        start = self.seat()
        assert start[-1] == theme
        if self.landscape:
            self.choose_replay()
            if start[2] == 'true':
                self.click('#viewToggle')
                start = self.seat()
            assert start[0] == 'D05' and start[2] == 'false', start
        self.notes['seats'][sport] = start
        self.photo('seat-' + sport)
        for entry in ('team', 'practice'):
            before = self.audible()
            label = 'seat-' + sport + '-' + entry
            self.room_menu()
            if entry == 'team':
                self.photo('room-menu-' + sport)
            command = None
            if entry == 'team' and sport != 'cage':
                self.click('#gameFocus')
            elif entry == 'team':
                self.click('#gameFight [data-game-command=join]')
            elif sport == 'cage':
                self.click('#gameFocus')
                if p.is_visible('#hudFight [data-game-command=join]'):
                    self.click('#hudFight [data-game-command=join]')
            else:
                command = 'shoot' if sport == 'basketball' else 'kick'
                self.click('#gameSports [data-game-command=' + command + ']')
            self.play(sport, label, command=command)
            self.returned(before)
            assert self.seat() == start, (start, self.seat())
            self.notes['trips'].append(label)
        if not self.mobile:
            p.keyboard.press('k')
            p.wait_for_selector('#seatMap[open]')
            self.click('#closeSeatMap')
            if sport == 'basketball':
                p.keyboard.press('g')
                p.wait_for_selector('#phrasePicker:popover-open')
                p.keyboard.press('Escape')
        assert self.seat() == start
        self.photo('returned-' + sport)
        self.click('#exitArena')
        p.wait_for_selector('#home:visible')

    def party(self):
        self.start()
        self.click('button[data-hall=basketball]')
        self.click('#friendsStart')
        self.click('#createFriends')
        self.page.wait_for_selector('#standCode:visible')
        code = self.page.inner_text('#standCode')
        assert re.fullmatch(r'[0-9A-Z]{4,16}', code)
        self.click('#readyWatch')
        start = self.seat()
        # A fresh context follows the host, never sharing their session key.
        other = Check(self.ctx.browser, self.root, self.output, 'desktop' if self.mobile else 'touch')
        try:
            other.start('#join=' + code)
            guest = other.seat()
            assert start[0] != guest[0] and start[-1] == guest[-1]
            self.notes['seats'].update(host=start, guest=guest)
            self.shared_game('shared-host', start)
            other.shared_game('shared-guest', guest)
            # Reuse only the bundled sample, this time as matching local copies.
            self.click('#roomMenu')
            self.click('#settings')
            self.click('#startCopy')
            sample = ROOT / 'dist' / 'assets' / 'arena.mp4'
            self.page.set_input_files('#copyInput', sample)
            self.page.wait_for_selector('#copyPanel', state='hidden')
            other.click('#chooseCopy')
            other.page.set_input_files('#copyInput', sample)
            for client in (self, other):
                client.page.wait_for_function("""() => {
                  const v = document.querySelector('#screen video[data-film=file]')
                  return v?.videoWidth > 0 && v.paused
                }""")
            self.click(PLAY)
            other.active_video()
            other.shared_game('local-guest', guest)
            self.shared_game('local-host', start)
            self.click(PLAY)
            other.page.wait_for_function('() => document.querySelector("#screen video").paused')
            offset = abs(self.video()['time'] - other.video()['time'])
            self.notes['pauseOffset'] = round(offset, 3)
            assert offset < .15, offset
            assert self.seat() == start and other.seat() == guest
            self.click('#exitArena')
            other.page.wait_for_selector('#standProblem[open]')
        finally:
            other.ctx.close()
            for key in ('screens', 'trips', 'errors'):
                self.notes[key].extend(other.notes[key])
            self.notes['blocked'] += other.notes['blocked']
            self.notes['park'].update(other.notes['park'])

    def shared_game(self, name, seat):
        before = self.audible()
        self.room_menu()
        self.click('#gamesPanel [data-team-court=football]')
        self.play('football', name, shared=True)
        self.returned(before, shared=True)
        assert self.seat() == seat
        self.notes['trips'].append(name)

    def run(self, case):
        if case in ('lobby', 'legacy'):
            self.lobby(legacy=case == 'legacy')
        elif case == 'party':
            self.party()
        else:
            self.start()
            for sport in SPORTS:
                self.seated(sport)
        assert not self.notes['errors'], self.notes['errors']
        assert not self.notes['blocked'], '检测到非预期页面请求，已拦截'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--offline', type=Path, help='本地单 HTML，提供时同时测试网页版')
    parser.add_argument('--file-only', action='store_true', help='仅单 HTML')
    parser.add_argument('--layout', choices=SIZES)
    parser.add_argument('--case', choices=('lobby', 'legacy', 'room', 'party'))
    options = parser.parse_args()
    if options.file_only and not options.offline:
        parser.error('--file-only 需要 --offline')
    if options.case == 'party' and options.file_only:
        parser.error('好友房仅网页版支持')
    if options.offline and (not options.offline.is_file() or options.offline.suffix.lower() != '.html'):
        parser.error('--offline 需要本地 HTML 文件')
    dest = options.output.resolve()
    dest.mkdir(parents=True, exist_ok=True)
    report = {}

    def run(edition, url):
        for layout in ([options.layout] if options.layout else SIZES):
            for case in ([options.case] if options.case else ('lobby', 'legacy', 'room', 'party')):
                if case == 'party' and edition != 'web':
                    continue
                key = '-'.join((edition, layout, case))
                check = Check(browser, url, dest / key, layout)
                report[key] = check.notes
                try:
                    check.run(case)
                    print(key, len(check.notes['trips']), 'OK', flush=True)
                except Exception as exc:
                    msg = str(exc).splitlines()
                    step = next((s.strip() for s in msg if 'waiting for locator' in s), '')
                    check.notes['failure'] = (msg[0] + ' ' + step)[:220] if msg else type(exc).__name__
                    print(key, check.notes['failure'], flush=True)
                    if hasattr(check, 'page') and not check.page.is_closed():
                        check.photo('failure')
                finally:
                    check.ctx.close()
                    (dest / 'intermission.json').write_text(
                        json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')

    with sync_playwright() as api:
        browser = api.chromium.launch(channel=os.getenv('PLAYWRIGHT_CHANNEL', 'chrome'),
            headless=True, args=['--mute-audio', '--no-proxy-server', '--disable-background-networking',
                '--disable-component-update', '--disable-sync',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            if not options.file_only:
                with loopback() as site:
                    run('web', site)
            if options.offline:
                run('file', options.offline.resolve().as_uri())
        finally:
            browser.close()
    failed = [k for k, v in report.items() if v.get('failure')]
    if failed:
        raise SystemExit('Failed ' + ', '.join(failed))


if __name__ == '__main__':
    main()
