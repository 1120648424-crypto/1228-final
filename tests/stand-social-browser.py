"""Offline Playwright smoke test with two independent fan profiles.

PLAYWRIGHT_CHANNEL=chrome python tests/stand-social-browser.py --output <folder>
Requires Node 24+ and a WebGL-capable Playwright browser. No public server,
browser profile, account, microphone, camera or external schedule is used.
"""
import argparse
import contextlib
import json
import os
from pathlib import Path
import runpy
import socket
import subprocess
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright, expect
from stand_entry import enter_stand
from viewer_offline import local_reel

ROOT = Path(os.environ.get('STAND_ROOT',Path(__file__).resolve().parents[1])).resolve()
local_server_args = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools/node-flags.py'))['local_server_args']


@contextlib.contextmanager
def service():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = {'HOST': '127.0.0.1', 'PORT': str(port), 'STAND_LOCAL': '1', 'PATH': os.environ['PATH']}
    child = subprocess.Popen(
        local_server_args(env),
        cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True,
    )
    try:
        line = child.stdout.readline()
        assert str(port) in line, line
        yield f'http://127.0.0.1:{port}/'
    finally:
        child.terminate()
        try:
            child.wait(5)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def room_tab(browser, base, w, h):
    ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1,
                              is_mobile=w < 600, has_touch=w < 600, service_workers='block',
                              accept_downloads=True, locale='zh-CN', reduced_motion='reduce')
    ctx.route_web_socket('**/*', lambda ws: ws.close())
    ctx.add_init_script("""(()=>{
      Object.defineProperty(navigator,'clipboard',{
        value:{writeText:async text=>{window.testInvitation=text}}
      })
      if(navigator.mediaDevices)Object.defineProperty(navigator.mediaDevices,'getUserMedia',{
        value:()=>Promise.reject(new DOMException('Disabled in tests','NotAllowedError'))
      })
    })()""")

    def route(req):
        url = urlsplit(req.request.url)
        if url.scheme in ('blob', 'data', 'about'):
            return req.continue_()
        if url.scheme=='file' and req.request.url==base:
            return req.continue_()
        if url.netloc != urlsplit(base).netloc:
            report['blocked'].append(url.hostname)
            return req.abort()
        if url.path in ('/arena-live', '/arena-broadcasts', '/arena-schedule', '/arena-esports', '/arena-companion'):
            return req.fulfill(json={'games': [], 'fixtures': [], 'unavailable': [], 'status': 'disabled'})
        return req.continue_()

    ctx.route('**/*', route)
    local_reel(ctx)
    page = ctx.new_page()
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    page.on('crash', lambda _: report['errors'].append('crash'))
    page.set_default_timeout(6500)
    page.goto(base, wait_until='domcontentloaded')
    enter_stand(page)
    return page


def shot(p, name):
    p.wait_for_timeout(160)
    p.screenshot(path=str(folder / (name+'.png')))
    info = p.evaluate("""()=>{
        const panel=document.getElementById('fanPanel'),host=document.getElementById('fanScroll')
        const visible=!panel.hidden
        return {
          width:innerWidth,height:innerHeight,seat:document.getElementById('seatStatus').textContent,
          overflow:visible?host.scrollWidth-host.clientWidth:0,
          name:document.getElementById('fName').value,
          club:visible&&panel.innerText.slice(0,240)
        }
    }""")
    report['steps'][name] = info
    print(name, info['seat'], info['overflow'], flush=True)


def tap(p, selector):
    elem = p.locator(selector) if isinstance(selector, str) else selector
    if p.evaluate('navigator.maxTouchPoints > 0'):
        elem.tap()
    else:
        elem.click()


def copied_invitation(p):
    # The local host checks its current LAN sharing status before copying.
    # Require a new clipboard write for this specific tap, never a stale value.
    p.evaluate('()=>{delete window.testInvitation}')
    tap(p, '#fLink')
    p.wait_for_function("()=>typeof window.testInvitation==='string' && window.testInvitation.length>0",
                        timeout=8000)
    return p.evaluate("window.testInvitation")


def menu(p, selector):
    tap(p, '#roomMenu')
    tap(p, selector)


def hub(p, section):
    if p.locator('#fanPanel').is_hidden():
        if p.locator('#fanToggle').is_visible():
            tap(p,'#fanToggle')
        else:
            menu(p, '#clubMenu')
    tap(p, f'[data-tab-f={section}]')
    expect(p.locator(f'#f-{section}')).to_be_visible()


def close(p):
    if p.locator('#fanPanel').is_visible():
        tap(p, '#fanPanel .dismiss')


def seated(p):
    expect(p.locator('#seatStatus')).to_contain_text('已入座', timeout=12000)
    return p.locator('#seatStatus').text_content().split(' ')[0]


def member(p, text, group='#fPeople'):
    tap(p, p.locator(group).get_by_role('button', name=text, exact=True).first)


def png(p, elem, name):
    with p.expect_download(timeout=10000) as event:
        tap(p, elem)
    file = folder / (name+'.png')
    event.value.save_as(file)
    raw = file.read_bytes()
    assert raw.startswith(b'\x89PNG\r\n\x1a\n') and len(raw)>10000
    report['exports'][name] = [int.from_bytes(raw[16:20],'big'),int.from_bytes(raw[20:24],'big')]


def run(browser, base):
    a = room_tab(browser, base, 1366, 850)
    b = room_tab(browser, base, 390, 844)
    try:
        for p in [a,b]:
            tap(p,'[data-hall=football]')
            tap(p,'[data-capacity="16"]')
        tap(a, '#sitStart')
        seated(a)
        shot(a,'public')
        hub(a, 'social')
        public = copied_invitation(a)
        assert public.startswith(base+'#')
        route = parse_qs(urlsplit(public).fragment)
        assert route['mode'] == ['public'] and route['capacity'] == ['16']
        assert route['theme'] == ['football'] and route['sit'] == ['1']
        shot(a,'public-friends')
        a.evaluate("""()=>{window.testWrite=navigator.clipboard.writeText;
                       navigator.clipboard.writeText=async()=>{throw Error('Clipboard disabled')}}""")
        tap(a,'#fLink')
        expect(a.locator('#fShareFallback')).to_have_value(a.evaluate("window.testInvitation"))
        a.evaluate('()=>{navigator.clipboard.writeText=window.testWrite}')
        close(a)
        tap(a,'#exitArena')
        tap(a,'#friendsStart')
        tap(a,'#createFriends')
        expect(a.locator('#standCode')).to_be_visible()
        code = a.locator('#standCode').inner_text()
        tap(a,'#readyWatch')
        tap(b,'#friendsStart')
        b.fill('#codeValue',code)
        tap(b,'#codeEntry button')
        assert seated(a)!=seated(b)
        shot(b,'friends-start')
        for p,name in [(a,'南岸'),(b,'北看台')]:
            hub(p,'social')
            p.fill('#fName',name)
            tap(p,'#fRename')
        expect(a.locator('#fPeople')).to_contain_text('北看台')
        expect(b.locator('#fPeople')).to_contain_text('南岸')
        for p in [a,b]:
            expect(p.locator('#fShareFallback')).to_have_count(0)
            assert copied_invitation(p)==base+'#join='+code
        shot(a,'social-host')
        shot(b,'social-guest')
        member(a,'加好友')
        member(b,'接受','#fRequests')
        for p in (a,b):
            expect(p.locator('#fFriends')).to_contain_text('在线')
        member(b,'查看名片','#fFriends')
        expect(b.locator('#fPeople .fan-peer')).to_be_focused()
        shot(b,'friend-added')
        close(b)
        # E04 is visible at the right edge from E03 in the portrait camera.
        b.touchscreen.tap(350,620)
        expect(b.locator('#spectatorPanel')).to_be_visible()
        expect(b.locator('#spectatorName')).to_have_text('南岸')
        shot(b,'avatar-hit')
        tap(b,'#spectatorClose')
        hub(b,'social')
        close(a)
        menu(a,'#roomSocial')
        tap(a,a.locator('#spectatorList button').filter(has_text='北看台').first)
        shot(a,'choose-member')
        member(a,'查看球迷名片','#spectatorList')
        expect(a.locator('#fPeople .fan-peer')).to_be_focused()
        close(a)
        menu(a,'#roomSocial')
        tap(a,a.locator('#spectatorList button').filter(has_text='北看台').first)
        member(a,'击掌','#spectatorList')
        expect(b.locator('#fanToast')).to_contain_text('击掌')
        expect(b.locator('#fanPanel #gestureReply')).to_be_visible()
        shot(b,'high-five')
        tap(b,'#gestureReply')
        expect(b.locator('#gestureReply')).to_be_hidden()
        expect(a.locator('#fanToast')).to_contain_text('和 北看台 击掌')
        hub(a,'social')
        report['beforeInvite']=[seated(a),seated(b)]
        member(a,'邀坐身旁')
        member(b,'接受','#fRequests')
        b.wait_for_timeout(850)
        report['afterInvite']=[seated(a),seated(b)]
        assert report['afterInvite']==report['beforeInvite']
        shot(b,'neighbour')
        b.keyboard.press('k')
        tap(b,'#seatMap [data-seat="B06"]')
        expect(b.locator('#seatStatus')).to_contain_text('B06 · 已入座',timeout=10000)
        hub(b,'social')
        member(a,'邀坐身旁')
        member(b,'接受','#fRequests')
        expect(b.locator('#seatStatus')).to_contain_text(report['beforeInvite'][1]+' · 已入座',timeout=10000)
        shot(b,'move-near')
        for p,s in [(a,'#fRed'),(b,'#fBlue')]:
            hub(p,'team')
            tap(p,s)
            expect(p.locator(s)).to_have_attribute('aria-pressed','true')
        tap(a,'#fWave')
        expect(b.locator('#fanToast')).to_contain_text('人浪')
        tap(a,'#fBattle')
        expect(b.locator('#fBattle')).to_have_text('点击应援 +1')
        tap(b,'#fBattle')
        expect(a.locator('#fCounter')).to_contain_text('蓝方 1')
        shot(b,'cheer')
        for p in (a,b):
            hub(p,'match')
        tap(a,'#fDemo')
        expect(b.locator('#fScore')).to_contain_text('赤焰队')
        tap(a,'#fWinner [data-choice=red]')
        tap(b,'#fNext [data-choice=red]')
        b.fill('#fPredName','小林')
        tap(b,'#fPredMvp')
        expect(b.locator('#fMyPicks')).to_contain_text('小林')
        a.fill('#fA','1')
        a.fill('#fMinute','89')
        tap(a,'#fUpdate')
        expect(b.locator('#fScore')).to_contain_text('1 : 0')
        shot(b,'match-live')
        a.fill('#fMvp','小林')
        tap(a,'#fEnd')
        expect(b.locator('#fRanking')).to_contain_text('20 分')
        expect(b.locator('#fFinal canvas')).to_be_visible()
        png(b,'#fFinal button','guest-ticket')
        hub(b,'me')
        expect(b.locator('#fPoints')).to_contain_text('45 积分')
        expect(b.locator('#fProfileName')).to_have_text('北看台')
        shot(b,'my-profile')
        tap(b,'#fTicketJump')
        member(b,'查看纪念票','#fTickets')
        expect(b.locator('#fTickets canvas')).to_be_visible()
        hub(b,'explore')
        shot(b,'plaza')
        member(b,'合影打卡区','#fDestinations')
        b.wait_for_timeout(450)
        shot(b,'photo-booth')
        png(b,'#fStation button','guest-photo')
        for w,h in [(320,568),(568,320)]:
            b.set_viewport_size({'width':w,'height':h})
            for s in ('social','team','me','explore'):
                hub(b,s)
                shot(b,f'{w}-{s}')
        # Accept an invitation from another room without awarding the same
        # match twice, losing the nickname or displacing the host.
        close(b)
        b.set_viewport_size({'width':390,'height':844})
        hub(a,'social')
        member(a,'邀坐身旁')
        expect(b.locator('#fRequests')).to_contain_text('南岸')
        tap(b,'#exitArena')
        tap(b,'#sitStart')
        seated(b)
        hub(b,'social')
        expect(b.locator('#fRequests')).to_be_empty()
        expect(a.locator('#fPeople')).not_to_contain_text('北看台')
        member(a,'邀请同看','#fFriends')
        expect(b.locator('#fRequests')).to_contain_text('南岸')
        shot(b,'cross-room')
        member(b,'接受','#fRequests')
        expect(a.locator('#fPeople')).to_contain_text('北看台')
        assert [seated(a),seated(b)]==report['beforeInvite']
        hub(b,'me')
        expect(b.locator('#fProfileName')).to_have_text('北看台')
        expect(b.locator('#fPoints')).to_contain_text('45 积分')
        expect(b.locator('#fTickets .fan-card')).to_have_count(1)
        shot(b,'rejoined')
        assert all(x['overflow']<=1 for x in report['steps'].values())
        assert not report['blocked'] and not report['errors'],report
    except Exception:
        for p,t in [(a,'host-fail'),(b,'guest-fail')]:
            with contextlib.suppress(Exception):
                shot(p,t)
                print(t,p.evaluate('document.body.innerText.slice(-420)'),flush=True)
        raise
    finally:
        for p in (a,b):
            p.context.close()


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output',required=True,type=Path)
    cli.add_argument('--offline',type=Path)
    options=cli.parse_args()
    folder = options.output
    folder.mkdir(exist_ok=True,parents=True)
    report = {'steps':{},'exports':{},'errors':[],'blocked':[]}
    try:
        with service() as base, sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True,channel=os.environ.get('PLAYWRIGHT_CHANNEL'),
                args=['--mute-audio','--disable-background-networking','--disable-sync','--disable-component-update',
                      '--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
            try:
                run(browser,base)
                if options.offline:
                    page=room_tab(browser,options.offline.resolve().as_uri(),390,844)
                    tap(page,'#sitStart')
                    seated(page)
                    hub(page,'me')
                    tap(page,'#fIdentity button')
                    page.fill('#fName','本机球迷')
                    page.locator('#fName').press('Enter')
                    expect(page.locator('#fLocalCard')).to_be_visible()
                    for item in ('fLink','fMic','fPeople','fFriends'):
                        expect(page.locator('#'+item)).to_be_hidden()
                    shot(page,'offline-name')
                    tap(page,'#fLocalCard button')
                    expect(page.locator('#fProfileName')).to_have_text('本机球迷')
                    shot(page,'offline-profile')
                    hub(page,'explore')
                    member(page,'合影打卡区','#fDestinations')
                    shot(page,'offline-photo')
                    page.context.close()
                    assert not report['blocked'] and not report['errors'],report
            finally:
                browser.close()
    finally:
        (folder/'stand-social.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')

