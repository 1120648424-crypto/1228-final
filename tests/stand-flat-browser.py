#!/usr/bin/env python3
"""Check the flat player and storage-denied 3D rooms with isolated Chrome.

python3 -B tools/build-offline.py --output /tmp/stand-solo.html
python3 -B tests/stand-flat-browser.py --offline /tmp/stand-solo.html --output /tmp/stand-flat

Requires Python Playwright, Chrome and Node. Only the project's sample film
is selected. The web check starts a private, short-lived 127.0.0.1 server.
"""
import argparse
from contextlib import ExitStack
import json
from pathlib import Path
import re
import runpy
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


shared = runpy.run_path(str(Path(__file__).with_name('stand-intermission.py')))
ROOT, PLAY = shared['ROOT'], shared['PLAY']
SAMPLE = ROOT / 'dist' / 'assets' / 'arena.mp4'
GUARDS = """() => {
    window._attempts = []
    for (const key of ['getDisplayMedia','getUserMedia','enumerateDevices']) {
        if(navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices,key,{
          value:()=>{window._attempts.push(key);return Promise.reject(new DOMException('Blocked','NotAllowedError'))}
        })
    }
    Object.defineProperty(navigator,'clipboard',{value:undefined})
    document.execCommand=()=>false
}"""
DENY = """() => {
    for (const key of ['localStorage','sessionStorage']) {
        Object.defineProperty(window,key,{
          configurable:false, get(){throw new DOMException('Storage disabled for this test','SecurityError')}
        })
    }
}"""
DENIED = """() => ['localStorage','sessionStorage'].every(key=>{
    try { void window[key];return false } catch(e){return e.name==='SecurityError'}
})"""
PLAIN = ('#pickStart', '#homeRoleBtn', '#homeRestBtn', '#teamToggle', '#viewToggle',
         '#centerView', '#walkToggle', '#autoSeat', '#openSeatMap', '#standPickView',
         '#breakRoom', '#viewPerson', '#quickView', '#modeMenu', '#dimStand',
         '#controlHelp', '#mouseLookToggle', '[data-fans]')


class Probe(shared['Check']):
    def __init__(self, browser, root, path, layout, blocked):
        super().__init__(browser, root, path, layout, storage=not blocked)
        self.blocked = blocked
        self.ctx.add_init_script('(' + GUARDS + ')()')
        if blocked:
            self.ctx.add_init_script('(' + DENY + ')()')
        self.notes.update(checks=[], invalid=[], console=[], devices=[])
        self.notes.pop('trips')
        self.notes.pop('park')

    def route(self, route):
        u = urlsplit(route.request.url)
        if u.path in ('/arena-companion', '/arena-esports', '/arena-live',
                      '/arena-broadcasts', '/arena-schedule'):
            if route.request.url.startswith(self.root) and route.request.method == 'GET':
                return route.fulfill(json={'enabled':False,'status':'disabled','games':[], 'fixtures':[]})
            self.notes['blocked'] += 1
            return route.abort()
        return super().route(route)

    def ok(self, test, note):
        self.notes['checks' if test else 'invalid'].append(note)

    def start(self, flat=True, fragment=''):
        self.page = p = self.ctx.new_page()
        p.set_default_timeout(7200)
        p.on('pageerror',lambda e:self.notes['errors'].append(str(e).splitlines()[0][:140]))
        p.on('crash',lambda _:self.notes['errors'].append('crash'))
        p.on('console',lambda m:self.notes['console'].append(m.text.splitlines()[0][:125])
             if m.type=='error' else None)
        p.goto(self.root+fragment,wait_until='domcontentloaded',timeout=30000)
        p.wait_for_function("()=> document.querySelector('#screen video')?.videoWidth > 0",timeout=20000)
        assert bool(p.locator('body.stand-flat').count()) == flat, 'Unexpected rendering mode'
        if self.blocked:
            assert p.evaluate(DENIED)
        if flat:
            assert p.evaluate("() => !document.createElement('canvas').getContext('webgl2')")
        if not fragment:
            shared['enter_stand'](p)
            self.welcome()
        self.notes['checks'].append('opened')

    def check_devices(self):
        self.notes['devices'].extend(self.page.evaluate('window._attempts || []'))

    def no_3d(self, section):
        found = self.page.evaluate("""selectors => selectors.filter(sel=>
          [...document.querySelectorAll(sel)].some(el=>!el.disabled&&el.checkVisibility()
          &&el.getBoundingClientRect().width>0))""", list(PLAIN))
        # Header elements underneath the landing page are covered by the lobby.
        if section.startswith('lobby'):
            found = [k for k in found if self.page.locator('#home '+k).count()]
        self.ok(not found,section+' restricted controls '+','.join(found))

    def focus_back(self):
        p = self.page
        if p.locator('body.watch-focus').count():
            if p.locator('#watchBar[data-away]').count():
                self.click('#watchReveal')
            self.click('#watchBack')
            p.wait_for_selector('body.watch-focus',state='detached')
        assert p.locator('#home').is_hidden(), 'Unexpected room exit'
        p.wait_for_selector('#standTransport:visible')
        self.active_video()

    def exit_to_foyer(self):
        p = self.page
        self.click('#exitArena')
        p.wait_for_selector('#home:visible')
        self.welcome()
        self.ok(p.evaluate("""() => !window.ARENA_ENTRY && !location.hash &&
            !document.querySelector('body.watch-focus,dialog[open],aside:not([hidden]),:popover-open')
            && document.querySelectorAll('#screen video').length===1"""),'returned to lobby')

    def transport(self):
        p = self.page
        self.active_video()
        self.click(PLAY)
        p.wait_for_function("()=> document.querySelector('#screen video').paused")
        self.click(PLAY)
        self.active_video()
        self.notes['checks'].append('pause and resume')

    def source(self, action):
        p = self.page
        if p.locator('body.watch-focus').count():
            self.click('#watchSource')
        elif p.is_visible('#sourceSwitch'):
            self.click('#sourceSwitch')
        else:
            self.click('#roomMenu')
            self.click('#settings')
        p.wait_for_selector('#panel:visible')
        if action == 'file':
            self.choose('#roomFile')
        else:
            self.click('#roomReplay' if action=='stand' else '#startCopy')
        if action!='copy':
            self.file_active(action)
            self.notes['checks'].append('switched to '+action)

    def choose(self, selector):
        with self.page.expect_file_chooser() as choice:
            self.click(selector)
        choice.value.set_files(SAMPLE)

    def file_active(self, kind):
        p = self.page
        p.wait_for_function("""kind=>{
          const v=document.querySelector('#screen video')
          return v?.dataset.film===kind && v.dataset.lobby!=='true' && v.videoWidth>0 && v.readyState>=2
        }""",arg=kind)
        self.active_video()

    def plain(self):
        self.start()
        p = self.page
        self.photo('home')
        self.no_3d('lobby')
        self.ok(p.is_visible('#friendsStart')!=self.file,'together visibility')
        self.ok('自动选座' not in (p.get_attribute('#sitStart','title') or ''),'start help')
        self.ok('三维' not in (p.get_attribute('#stage','aria-label') or ''),'stage description')
        self.click('#homeMore')
        self.no_3d('lobby-more')
        p.keyboard.press('Escape')
        if p.is_visible('#quickGuide'):
            self.click('#quickGuide')
            text = p.inner_text('#standGuide')
            self.ok(not re.search('点一下场内的座椅|保留三维座位|屏幕摇杆移动',text),'flat player guide')
            self.photo('guide')
            self.click('#standGuide [data-close].stand-primary')
        self.click('#heroToggle')
        assert self.video()['paused']
        self.click('#heroToggle')
        self.active_video()
        self.click('#sitStart')
        p.wait_for_selector('#home',state='hidden')
        self.file_active('stand')
        self.photo('enter')
        if not p.locator('body.watch-focus').count() and p.is_visible('#watchNow'):
            self.click('#watchNow')
        self.focus_back()
        self.no_3d('public')
        self.click('#roomMenu')
        self.no_3d('room-menu')
        self.photo('room-menu')
        p.keyboard.press('Escape')
        for key in ('k','j','l','Home'):
            p.keyboard.press(key)
            ok = not p.locator('body.dim-hall,dialog[open],body.playing').count()
            self.ok(ok,'key '+key)
            if not ok:
                self.photo('key-'+key)
                p.keyboard.press('Escape')
        self.transport()
        self.source('file')
        self.photo('file')
        self.source('stand')
        self.exit_to_foyer()
        self.choose('#localStart')
        p.wait_for_selector('#home',state='hidden')
        self.file_active('file')
        self.focus_back()
        self.exit_to_foyer()
        self.check_devices()
        if not self.mobile:
            for sport in ('basketball','football','cage'):
                p.close()
                self.start(fragment='#play='+sport)
                p = self.page
                p.wait_for_timeout(260)
                self.ok(p.is_visible('#sitStart') and not p.locator(
                    'body.playing,dialog[open],#liveCourt[open],#gamesPanel:visible').count(),
                    'legacy '+sport)
                if not p.locator('dialog[open],body.playing').count():
                    self.welcome()
                self.check_devices()

    def no_storage(self):
        self.start(flat=False)
        p = self.page
        self.click('#sitStart')
        seat = self.seat()[0]
        self.notes['seats']['auto'] = seat
        self.transport()
        self.click('#saveMoment')
        self.click('#openMoments')
        p.wait_for_selector('#momentPanel[open] #momentList > *')
        self.photo('moment')
        self.ok(bool(p.locator('#momentList button').count()),'in-memory moment')
        self.click('#momentPanel [data-close]')
        self.photo('seated')
        self.exit_to_foyer()
        self.click('[data-capacity="6"]')
        self.click('#pickStart')
        self.click('#seatMap[open] button[data-seat=D05]')
        seat = self.seat()[0]
        self.ok(seat=='D05','manual seat')
        self.notes['seats']['manual'] = seat
        self.choose_replay()
        self.transport()
        self.photo('manual')
        self.exit_to_foyer()
        self.check_devices()

    def party(self, guest):
        self.start()
        guest.start()
        self.click('#friendsStart')
        self.click('#createFriends')
        p, g = self.page, guest.page
        p.wait_for_selector('#standCode:visible')
        code = p.inner_text('#standCode')
        assert re.fullmatch('[0-9A-Z]{4,16}',code)
        self.ok('座位' not in p.inner_text('#readyWatch'),'invite close copy')
        self.click('#readyWatch')
        self.focus_back()
        guest.click('#friendsStart')
        g.fill('#codeValue',code)
        guest.click('#codeEntry button')
        g.wait_for_selector('#home',state='hidden')
        g.wait_for_function("()=>document.querySelector('#seekFilm').disabled")
        guest.focus_back()
        guest.photo('guest')
        self.photo('host')
        self.ok(p.is_enabled(PLAY) and not g.is_enabled(PLAY),'host-only playback')
        for kind in ('stand','file'):
            if kind=='file':
                self.source('copy')
                p.set_input_files('#copyInput',SAMPLE)
                p.wait_for_selector('#copyPanel',state='hidden')
                guest.click('#chooseCopy')
                g.set_input_files('#copyInput',SAMPLE)
                for client in (self,guest):
                    client.page.wait_for_function("""()=>{
                      const v=document.querySelector('#screen video[data-film=file]')
                      return v?.videoWidth>0 && v.paused
                    }""")
                self.click(PLAY)
                guest.active_video()
            self.click(PLAY)
            g.wait_for_function("()=>document.querySelector('#screen video').paused")
            offset = round(abs(self.video()['time'] - guest.video()['time']),3)
            self.notes[kind+'PauseDifference'] = offset
            self.ok(offset<.16,'pause sync '+kind)
            self.click(PLAY)
            guest.active_video()
        self.source('stand')
        guest.file_active('stand')
        self.exit_to_foyer()
        g.wait_for_selector('#standProblem[open]')
        guest.click('#chooseRoom')
        g.wait_for_selector('#home:visible')
        guest.welcome()
        self.notes['checks'].append('host left and guest returned')
        self.check_devices()
        guest.check_devices()


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--offline',type=Path,required=True)
    cli.add_argument('--output',type=Path,required=True)
    cli.add_argument('--channel',default='chrome')
    cli.add_argument('--layouts',nargs='+',choices=shared['SIZES'],default=['desktop','touch'])
    args = cli.parse_args()
    if not args.offline.is_file() or args.offline.suffix.lower()!='.html':
        cli.error('Use an existing local HTML file built with tools/build-offline.py')
    args.output.mkdir(parents=True,exist_ok=True)
    report = {}
    failed = []
    with sync_playwright() as pw,shared['loopback']() as web:
        for flat in (True,False):
            flags=['--mute-audio','--disable-background-networking','--disable-sync']
            flags+=['--disable-webgl'] if flat else ['--enable-unsafe-swiftshader','--use-angle=swiftshader']
            browser = pw.chromium.launch(channel=args.channel,headless=True,args=flags)
            try:
                for edition,url in [('web',web),('single',args.offline.resolve().as_uri())]:
                    for size in args.layouts:
                        cases = ['plain'] if flat else ['no_storage']
                        if flat and edition=='web' and size!='landscape':
                            cases.append('party')
                        for case in cases:
                            key = '-'.join((edition,size,case))
                            with ExitStack() as stack:
                                probe = Probe(browser,url,args.output/key,size,case!='plain')
                                stack.callback(probe.ctx.close)
                                report[key] = probe.notes
                                try:
                                    if case=='party':
                                        other = Probe(browser,url,args.output/key/'peer',
                                            'desktop' if probe.mobile else 'touch',True)
                                        stack.callback(other.ctx.close)
                                        report[key]['guest'] = other.notes
                                        probe.party(other)
                                    else:
                                        getattr(probe,case)()
                                except Exception as error:
                                    probe.notes['errors'].append(str(error)[:280])
                                    if getattr(probe,'page',None) and not probe.page.is_closed():
                                        probe.photo('failure')
                            metrics = [probe.notes] + ([report[key]['guest']] if case=='party' else [])
                            if any(result[k] for result in metrics for k in
                                   ('invalid','blocked','errors','devices','console')):
                                failed.append(key)
                            print(key,'FAIL' if key in failed else 'OK',flush=True)
                            (args.output/'result.json').write_text(json.dumps(dict(cases=report,
                                failed=failed),indent=2,ensure_ascii=False),encoding='utf-8')
            finally:
                browser.close()
    if failed:
        raise SystemExit('Review result.json for: '+', '.join(failed))


if __name__=='__main__':
    main()
