"""Exercise live, focus, tab casting and local video on an isolated local service.

    PLAYWRIGHT_CHANNEL=chrome python -B tests/stand-broadcast-browser.py --output <folder> [--offline <stand.html>]

Needs Node 24+, Playwright and a WebGL browser with H.264 support. Official
players are intercepted fixture documents. The test neither contacts a
streaming service nor opens a physical screen, microphone or camera.
"""
import argparse
import contextlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import traceback
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(os.environ.get('STAND_ROOT',Path(__file__).resolve().parents[1])).resolve()
local_server_args = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'tools/node-flags.py'))['local_server_args']
local_reel = runpy.run_path(str(Path(__file__).with_name('viewer_offline.py')))['local_reel']
enter_stand = runpy.run_path(str(Path(__file__).with_name('stand_entry.py')))['enter_stand']
REEL = ROOT / 'dist/assets/arena.mp4'
BAD = {'name': '无效文件.mp4', 'mimeType': 'video/mp4', 'buffer': b'Stand invalid file fixture'}
EMPTY = {'name': '空文件.mp4', 'mimeType': 'video/mp4', 'buffer': b''}
H = 'https://liveshare.huya.com/iframe/70123'
B = 'https://www.bilibili.com/blackboard/live/live-activity-player.html?cid=70234'
OFFICIAL = 'https://live.bilibili.com/70234'
FAILED_MP4 = 'https://broadcast.invalid/unavailable.mp4'
PLAYER = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<style>body{margin:0;display:grid;place-content:center;height:100vh;
font:600 3.6vw system-ui;color:#f4f9ff;background:#162642}
small{color:#90ebd2;font-size:2vw}button{border-radius:1vw;
padding:1vw;border:0;background:#314969;color:white;font:inherit;font-size:1.6vw}
</style><small>GRANDSTAND / TEST</small><p>本机模拟信号</p>
<button id="signal">切换播放状态</button>
<script>
let on=true;
function signal(){parent.postMessage('playerOperation-'+JSON.stringify({type:on?'playing':'paused'}),'*')}
document.querySelector('#signal').onclick=()=>{on=!on;signal()};
addEventListener('load',signal);
</script></html>"""

# Mock only browser-device APIs, never application state, signals or selectors.
DEVICES = """(()=>{
const state=window.broadcastTest={requests:[],tracks:[],mode:'deny',forbidden:[]};
const forbidden=name=>{state.forbidden.push(name);throw Error('Forbidden API: '+name)};
const devices={getUserMedia:()=>forbidden('physical media')};
if(SUPPORTED)devices.getDisplayMedia=async options=>{
  state.requests.push(options);
  const mode=state.mode;
  if(mode==='deny')throw new DOMException('Cancelled by fixture','NotAllowedError');
  if(mode==='wait')await new Promise(resolve=>state.allow=resolve);
  const c=document.createElement('canvas');c.width=640;c.height=360;
  const g=c.getContext('2d'),stream=c.captureStream(12),track=stream.getVideoTracks()[0];
  const settings=track.getSettings.bind(track);
  track.getSettings=()=>({...settings(),displaySurface:mode==='monitor'?'monitor':'browser'});
  let pos=0;
  const id=setInterval(()=>{
    if(track.readyState==='ended'){clearInterval(id);return;}
    g.fillStyle='#152c46';g.fillRect(0,0,640,360);
    g.fillStyle='#f5fbff';g.font='bold 27px system-ui';g.fillText('看台  /  本机模拟投屏',165,176);
    g.fillStyle='#61ebd3';g.fillRect(pos++%160*4,215,16,3);
  },80);
  state.tracks.push(track);
  return stream;
};
Object.defineProperty(navigator,'mediaDevices',{value:devices});
Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{
  if(state.denyCopy)throw new DOMException('Denied by fixture','NotAllowedError');
  state.copy=t;
}}});
window.RTCPeerConnection=class{constructor(){forbidden('WebRTC')}};
})()"""


@contextlib.contextmanager
def server():
    # The OS selects a free ephemeral port. Do not inherit provider/API settings.
    env = {'HOST': '127.0.0.1', 'PORT': '0', 'STAND_LOCAL': '1', 'PATH': os.environ['PATH']}
    with subprocess.Popen(local_server_args(env),
                          cwd=ROOT, env=env, stdout=subprocess.PIPE, text=True) as child:
        try:
            line = child.stdout.readline()
            port = int(line.split()[-1])
            assert 0 < port <= 65535
            yield f'http://127.0.0.1:{port}/'
        finally:
            child.terminate()
            try:
                child.wait(4)
            except subprocess.TimeoutExpired:
                child.kill()


def hit(p, selector):
    target = p.locator(selector)
    if p.evaluate('navigator.maxTouchPoints>0'):
        target.tap()
    else:
        target.click()


class Audit:
    def __init__(self, browser, base, folder, offline=None):
        self.browser, self.base, self.folder, self.offline = browser, base, folder, offline
        self.report = {'fixtures': [], 'errors': [], 'blocked': [], 'steps': {}, 'devices': {}}

    def route(self, req, site):
        raw = req.request.url
        url = urlsplit(raw)
        if (url.scheme in ('blob', 'data', 'about') or
            (raw.split('#',1)[0]==site if site.startswith('file:') else raw.startswith(site))):
            return req.continue_()
        if raw in (B, H, OFFICIAL):
            self.report['fixtures'].append(raw)
            return req.fulfill(status=200, content_type='text/html; charset=utf-8', body=PLAYER)
        if raw == FAILED_MP4:
            self.report['fixtures'].append(raw)
            return req.fulfill(status=404, content_type='video/mp4', body=b'')
        self.report['blocked'].append(url.hostname or url.scheme)
        return req.abort()

    @contextlib.contextmanager
    def client(self, label, mobile=False, supported=True, site=None):
        site=site or self.base
        ctx = self.browser.new_context(
            viewport={'width': 390, 'height': 844} if mobile else {'width': 1366, 'height': 850},
            is_mobile=mobile, has_touch=mobile, device_scale_factor=1, service_workers='block',
            reduced_motion='reduce', locale='zh-CN', permissions=[],
        )
        ctx.route_web_socket('**/*', lambda ws: ws.close())
        ctx.route('**/*', lambda req:self.route(req,site))
        local_reel(ctx)
        ctx.add_init_script(DEVICES.replace('SUPPORTED', json.dumps(supported)))
        page = ctx.new_page()
        page.set_default_timeout(6800)
        page.on('pageerror', lambda error: self.report['errors'].append(str(error)))
        try:
            page.goto(site, wait_until='domcontentloaded')
            enter_stand(page)
            expect(page.locator('#liveStart')).to_be_visible()
            yield page
            data = page.evaluate("""()=>({
                requests:broadcastTest.requests,forbidden:broadcastTest.forbidden,
                tracks:broadcastTest.tracks.map(t=>t.readyState)
            })""")
            self.report['devices'][label] = data
            assert not data['forbidden'] and all(s=='ended' for s in data['tracks']), data
            assert not self.report['errors'], self.report['errors']
        except Exception:
            with contextlib.suppress(Exception):
                self.shot(page, label+'-failure')
                print(page.evaluate('document.body.innerText.slice(-640)'))
            raise
        finally:
            ctx.close()

    def shot(self, page, name):
        page.wait_for_timeout(100)
        page.screenshot(path=self.folder / (name+'.png'))
        info = page.evaluate("""()=>{
          const el=id=>document.getElementById(id);
          const focused=document.body.classList.contains('watch-focus');
          const v=document.querySelector('#screen video');
          return {w:innerWidth,h:innerHeight,focused,
              title:el('watchName').textContent,status:el('watchStatus').textContent,
              seat:el('seatStatus').textContent,source:window.ARENA_ENTRY?.platform,
              barOverflow:focused?el('watchBar').scrollWidth-el('watchBar').clientWidth:0,
              video:v&&[v.dataset.film||'stream',v.videoWidth,v.videoHeight,v.paused],
              popups:[...document.querySelectorAll('dialog[open],aside:not([hidden]),[role=status]:not([hidden])')]
                .filter(e=>e.offsetWidth>0).map(e=>e.id)}
        }""")
        print(name, info['title'], info['status'], flush=True)
        self.report['steps'][name] = info
        return info

    def inputs(self, p):
        hit(p,'#liveStart')
        expect(p.locator('#startLive')).to_be_visible()
        for text in ('', 'https://www.huya.com.invalid/123', 'http://live.douyin.com/123',
                     'https://www.huya.com/123/extra', 'https://tv.cctv.com/live/invalid/'):
            p.fill('#publicRoomId',text)
            hit(p,'#publicEnter')
            expect(p.locator('#publicRoomId')).to_have_attribute('aria-invalid','true')
            expect(p.locator('#publicRoomIdError')).to_be_visible()
            expect(p.locator('#home')).to_be_visible()
        self.shot(p,'invalid-room')
        for service,url in [
            ('douyin','https://live.douyin.com/70345?x=1'),
            ('douyu','https://www.douyu.com/70456'),
            ('cctv','https://tv.cctv.com/live/cctv5plus/'),
            ('huya','https://www.huya.com/70123'),
            ('bili',OFFICIAL+'?from=stand'),
        ]:
            p.fill('#publicRoomId',url)
            expect(p.locator('#publicPlatform')).to_have_value(service)
            expect(p.locator('#publicRoomIdError')).to_be_hidden()
        hit(p,'#startLive [data-tab=guest]')
        p.fill('#inviteCode','我')
        hit(p,'#guestJoin')
        expect(p.locator('#inviteCodeError')).to_be_visible()
        hit(p,'#startLive [data-tab=public]')
        self.shot(p,'recognized')
        p.locator('#publicRoomId').press('Enter')
        expect(p.locator('#startLive')).to_be_hidden()
        expect(p.locator('#screen iframe')).to_have_attribute('src',B)
        expect(p.locator('#watchStatus')).to_have_text('正在播放')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        assert p.evaluate("ARENA_ENTRY.platform==='bili' && ARENA_ENTRY.roomId==='70234'")
        self.shot(p,'live-seated')

    def focus(self,p):
        p.evaluate("window.previousPlayer=document.querySelector('#screen iframe')")
        hit(p,'#watchNow')
        expect(p.locator('#watchBack')).to_be_visible()
        expect(p.locator('#watchOfficial')).to_have_attribute('href',OFFICIAL)
        frame = p.frame_locator('#screen iframe')
        frame.locator('#signal').click()
        expect(p.locator('#watchStatus')).to_have_text('已暂停')
        frame.locator('#signal').click()
        expect(p.locator('#watchStatus')).to_have_text('正在播放')
        for w,h in ((1366,850),(320,568),(568,320),(390,844)):
            p.set_viewport_size({'width':w,'height':h})
            p.mouse.move(15,2)
            self.wake(p)
            info=self.shot(p,'focus-'+str(w))
            assert info['barOverflow']<=1, info
            rect=p.locator('#screen iframe').bounding_box()
            assert abs(rect['width']-w)<2 and abs(rect['height']-h)<2,rect
        p.set_viewport_size({'width':1366,'height':850})
        p.keyboard.press('Escape')
        if p.evaluate("document.body.classList.contains('watch-focus')"):
            # The focused cross-origin player can consume the first Esc key.
            self.wake(p)
            hit(p,'#watchBack')
        expect(p.locator('#watchBar')).to_be_hidden()
        assert p.evaluate("previousPlayer===document.querySelector('#screen iframe')")
        expect(p.locator('#seatStatus')).to_contain_text('已入座')
        p.keyboard.press('v')
        expect(p.locator('#watchBar')).to_be_visible()
        hit(p,'#watchSource')
        expect(p.locator('#official')).to_have_attribute('href',OFFICIAL)
        with p.expect_popup() as new:
            hit(p,'#official')
        new.value.wait_for_load_state('domcontentloaded')
        assert new.value.url==OFFICIAL
        new.value.close()
        p.fill('#streamId',FAILED_MP4)
        expect(p.locator('#streamPlatform')).to_have_value('video')
        hit(p,'#connectSource')
        expect(p.locator('#sourceNotice')).to_contain_text('保留原画面')
        assert p.evaluate("previousPlayer===document.querySelector('#screen iframe')")
        self.shot(p,'switch-failed')
        p.fill('#streamId','https://www.huya.com/70123')
        expect(p.locator('#streamPlatform')).to_have_value('huya')
        hit(p,'#connectSource')
        expect(p.locator('#screen iframe')).to_have_attribute('src',H)
        expect(p.locator('#watchStatus')).to_have_text('官方播放器')
        self.wake(p)
        hit(p,'#watchSource')
        hit(p,'#restoreRoom')
        expect(p.locator('#screen iframe')).to_have_attribute('src',B)
        self.wake(p)
        hit(p,'#watchBack')

    @staticmethod
    def wake(p):
        if p.locator('#watchReveal').is_visible():
            hit(p,'#watchReveal')
        expect(p.locator('#watchBar')).to_be_visible()

    def casting(self,p):
        p.evaluate("window.previousPlayer=document.querySelector('#screen iframe')")
        hit(p,'#castNow')
        expect(p.locator('#castFeedback')).to_contain_text('未共享画面')
        assert p.evaluate("previousPlayer===document.querySelector('#screen iframe')")
        self.shot(p,'denied-cast')
        hit(p,'#castFeedback button')
        p.evaluate("broadcastTest.mode='monitor'")
        hit(p,'#castNow')
        expect(p.locator('#castFeedback')).to_contain_text('单独的直播窗口')
        assert p.evaluate("broadcastTest.tracks[0].readyState==='ended'")
        p.evaluate("broadcastTest.mode='browser'")
        hit(p,'#castNow')
        expect(p.locator('#watchStatus')).to_have_text('正在投屏')
        expect(p.locator('#castNow')).to_have_attribute('aria-pressed','true')
        expect(p.locator('#castFeedback')).to_contain_text('未共享音频')
        self.shot(p,'canvas-cast')
        request=p.evaluate('broadcastTest.requests[0]')
        assert request['audio'] and request['monitorTypeSurfaces']=='exclude'
        assert request['selfBrowserSurface']=='exclude' and request['video']['displaySurface']=='browser'
        p.evaluate("broadcastTest.mode='deny';window.previousPlayer=document.querySelector('#screen video')")
        hit(p,'#sourceSwitch')
        hit(p,'#reloadSource')
        expect(p.locator('#castFeedback')).to_contain_text('原投屏仍在继续')
        assert p.evaluate("previousPlayer===document.querySelector('#screen video') && !previousPlayer.paused")
        hit(p,'#endMirror')
        expect(p.locator('#screen iframe')).to_have_attribute('src',B)
        assert p.evaluate("broadcastTest.tracks.at(-1).readyState==='ended'")
        if p.locator('#panel').is_visible():
            hit(p,'#close')
        hit(p,'#sourceSwitch')
        hit(p,'#roomReplay')
        self.playing(p,'stand')
        self.shot(p,'live-to-reel')

    @staticmethod
    def playing(p,kind):
        expect(p.locator('#screen video')).to_have_attribute('data-film',kind,timeout=9000)
        p.wait_for_function("""()=>{
          const v=document.querySelector('#screen video');
          return v?.videoWidth>0 && v.dataset.lobby!=='true' && v.currentTime>.05 && !v.paused && !v.error
        }""",timeout=11000)
        if p.evaluate("document.body.classList.contains('watch-focus')"):
            expect(p.locator('#screen video')).to_have_js_property('controls', True)
        else:
            expect(p.locator('#standTransport')).to_be_visible()

    @staticmethod
    def choose(p,button,file):
        with p.expect_file_chooser() as picker:
            hit(p,button)
        picker.value.set_files(file)

    def first_file(self,p,label):
        # Both the lobby and the reel use data-film=stand. A recovered film
        # must have working controls and must not replace the next lobby.
        video=p.locator('#screen video')
        expect(video).to_have_attribute('data-lobby','true')
        expect(p.locator('#standTransport')).to_be_hidden()
        self.choose(p,'#localStart',BAD)
        expect(p.locator('#home')).to_be_hidden()
        expect(p.locator('#standMessage')).to_contain_text('无法解码')
        self.playing(p,'stand')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        play='#standTransport [data-transport=play]'
        hit(p,play)
        expect(video).to_have_js_property('paused',True)
        expect(p.locator('#seekFilm')).to_be_enabled()
        stamp=video.evaluate('v=>v.currentTime')
        hit(p,play)
        p.wait_for_function("""t=>{
          const v=document.querySelector('#screen video');
          return !v.paused && !v.error && v.currentTime>t+.1
        }""",arg=stamp)
        self.shot(p,label+'-first-invalid')
        hit(p,'#exitArena')
        expect(p.locator('#home')).to_be_visible()
        expect(video).to_have_attribute('data-lobby','true')
        expect(p.locator('#standTransport')).to_be_hidden()

    def channel_file(self,p):
        hit(p,'#sourceSwitch')
        self.choose(p,'#roomFile',BAD)
        expect(p.locator('#standMessage')).to_contain_text('无法解码')
        expect(p.locator('#screen iframe')).to_have_attribute('src',B)
        expect(p.locator('#watchStatus')).to_have_text('正在播放')
        expect(p.locator('#standTransport')).to_be_hidden()
        self.shot(p,'channel-invalid')

    def file_inputs(self,p):
        p.evaluate("window.previousPlayer=document.querySelector('#screen video')")
        hit(p,'#sourceSwitch')
        self.choose(p,'#roomFile',EMPTY)
        expect(p.locator('#standMessage')).to_contain_text('文件为空')
        assert p.evaluate("previousPlayer===document.querySelector('#screen video')")
        self.shot(p,'room-empty')
        self.choose(p,'#roomFile',REEL)
        self.playing(p,'file')
        expect(p.locator('#standMessage')).to_be_hidden(timeout=1200)
        expect(p.locator('#playingFilm')).to_contain_text(REEL.name)
        assert p.evaluate("document.querySelector('#screen video').src.startsWith('blob:')")
        assert REEL.name not in p.url
        hit(p,'#watchNow')
        expect(p.locator('#watchBar')).to_be_visible()
        self.shot(p,'local-focus')
        p.keyboard.press('Escape')
        expect(p.locator('#watchBar')).to_be_hidden()
        hit(p,'#sourceSwitch')
        self.choose(p,'#roomFile',BAD)
        expect(p.locator('#standMessage')).to_contain_text('无法解码')
        self.playing(p,'stand')
        self.shot(p,'room-invalid')
        hit(p,'#exitArena')
        expect(p.locator('#home')).to_be_visible()
        self.choose(p,'#localStart',EMPTY)
        expect(p.locator('#standMessage')).to_contain_text('文件为空')
        expect(p.locator('#home')).to_be_visible()
        self.choose(p,'#localStart',BAD)
        expect(p.locator('#home')).to_be_hidden()
        expect(p.locator('#standMessage')).to_contain_text('无法解码')
        self.playing(p,'stand')
        self.shot(p,'lobby-invalid')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        hit(p,'#exitArena')
        self.choose(p,'#localStart',REEL)
        self.playing(p,'file')
        expect(p.locator('#playingFilm')).to_contain_text(REEL.name)
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        self.shot(p,'lobby-local')
        hit(p,'#sourceSwitch')
        hit(p,'#roomReplay')
        self.playing(p,'stand')
        # A picker granted after exit cannot take over the lobby or leak a track.
        p.evaluate("broadcastTest.mode='wait'")
        hit(p,'#castNow')
        p.wait_for_function("typeof broadcastTest.allow==='function'")
        hit(p,'#exitArena')
        p.evaluate('broadcastTest.allow()')
        p.wait_for_function("broadcastTest.tracks.length===3 && broadcastTest.tracks.at(-1).readyState==='ended'")
        expect(p.locator('#home')).to_be_visible()
        expect(p.locator('#screen video')).to_have_attribute('data-film','stand')

    def mobile(self,p,supported):
        hit(p,'#liveStart')
        if supported:
            p.select_option('#publicPlatform','douyu')
            p.fill('#publicRoomId','70456')
        else:
            p.fill('#publicRoomId','https://www.douyu.com/70456')
        hit(p,'#directWatch')
        self.wake(p)
        expect(p.locator('#screen .media-slate a')).to_have_attribute('href','https://www.douyu.com/70456')
        expect(p.locator('#watchStatus')).to_have_text('等待投屏')
        if supported:
            hit(p,'#screen .media-slate button')
            expect(p.locator('#castFeedback')).to_contain_text('未共享画面')
            self.shot(p,'touch-denied')
            hit(p,'#castFeedback button')
        else:
            expect(p.locator('#screen .media-slate p')).to_contain_text('不支持投屏')
            expect(p.locator('#screen .media-slate button')).to_have_count(0)
            self.shot(p,'touch-unsupported')
        self.wake(p)
        hit(p,'#watchSource')
        if not supported:
            expect(p.locator('#mirror')).to_be_hidden()
            expect(p.locator('#copyArena')).to_have_text('复制看台地址')
            link=self.copy_address(p,'touch-copy')
            args=parse_qs(urlsplit(link).fragment)
            assert args['mode']==['public'] and args['platform']==['douyu']
            assert args['roomId']==['70456'] and args['sit']==['1']
            assert set(args)=={'mode','platform','theme','capacity','roomId','sit'}
        hit(p,'#roomReplay')
        self.playing(p,'stand')
        self.wake(p)
        hit(p,'#watchBack')
        expect(p.locator('#watchBar')).to_be_hidden()
        expect(p.locator('#standTransport')).to_be_visible()
        self.shot(p,'touch-return' if supported else 'unsupported-return')
        hit(p,'#exitArena')

    def copy_address(self,p,label):
        field=p.locator('#copyAddress')
        expect(field).to_be_hidden()
        expect(field).to_have_value('')
        hit(p,'#copyArena')
        expect(p.locator('#sourceNotice')).to_contain_text('本机')
        link=p.evaluate('broadcastTest.copy')
        assert link.startswith(self.base+'#')
        p.evaluate('broadcastTest.denyCopy=true')
        hit(p,'#copyArena')
        expect(field).to_be_visible()
        expect(field).to_have_value(link)
        assert field.evaluate('(el)=>el.readOnly && el.selectionStart===0 && el.selectionEnd===el.value.length')
        assert p.locator('#panel').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1')
        self.shot(p,label)
        p.evaluate('broadcastTest.denyCopy=false')
        return link

    def invite_fallback(self,host,desktop):
        # A copied URL must open as a guest in a different browser profile.
        # Restoring the owner's mode on another device causes a room conflict.
        hit(host,'#friendsStart')
        hit(host,'#createLive')
        host.fill('#hostRoomId','https://www.douyu.com/70456')
        host.locator('#hostRoomId').press('Enter')
        expect(host.locator('#standCode')).to_be_visible()
        code=host.locator('#standCode').inner_text()
        hit(host,'#readyWatch')
        expect(host.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        hit(host,'#sourceSwitch')
        expect(host.locator('#copyArena')).to_have_text('复制访客链接')
        link=self.copy_address(host,'host-copy')
        assert link==self.base+'#join='+code
        desktop.goto(link,wait_until='domcontentloaded')
        expect(desktop.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        expect(desktop.locator('#standProblem')).to_be_hidden()
        expect(desktop.locator('#screen .media-slate')).to_contain_text('等待房主投屏')
        expect(desktop.locator('#castNow')).to_be_hidden()
        assert desktop.evaluate("ARENA_ENTRY.mode==='guest'")
        self.shot(desktop,'invitation-opened')
        hit(desktop,'#exitArena')
        hit(host,'#close')
        hit(host,'#exitArena')
        expect(host.locator('#copyAddress')).to_have_value('')

    def private(self,host,guest):
        hit(host,'#friendsStart')
        hit(host,'#createLive')
        host.fill('#hostRoomId','https://www.huya.com/70123')
        expect(host.locator('#hostPlatform')).to_have_value('huya')
        hit(host,'#hostCreate')
        expect(host.locator('#standCode')).to_be_visible()
        code=host.locator('#standCode').inner_text()
        hit(host,'#readyWatch')
        hit(guest,'#friendsStart')
        guest.fill('#codeValue',code)
        hit(guest,'#codeEntry button')
        for p in (host,guest):
            expect(p.locator('#screen iframe')).to_have_attribute('src',H)
            expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=13000)
        expect(guest.locator('#screen')).to_have_attribute('inert','')
        expect(guest.locator('#castNow')).to_be_hidden()
        expect(guest.locator('#watchSource')).to_be_disabled()
        expect(host.locator('#castNow')).to_have_attribute('aria-label','投屏给好友')
        hit(host,'#castNow')
        expect(host.locator('#castFeedback')).to_contain_text('未共享画面')
        expect(guest.locator('#screen iframe')).to_have_attribute('src',H)
        self.shot(guest,'guest-view')
        hit(host,'#sourceSwitch')
        hit(host,'#roomReplay')
        for p in (host,guest):
            self.playing(p,'stand')
        expect(guest.locator('#seekFilm')).to_be_disabled()
        self.shot(guest,'guest-reel')
        hit(guest,'#exitArena')
        hit(host,'#exitArena')

    def run(self):
        try:
            with self.client('fresh-web') as p:
                self.first_file(p,'web')
            if self.offline:
                with self.client('fresh-single', site=self.offline.resolve().as_uri()) as p:
                    self.first_file(p,'single')
            with self.client('desktop') as p:
                self.inputs(p)
                self.focus(p)
                self.channel_file(p)
                self.casting(p)
                self.file_inputs(p)
            for supported in (True,False):
                with self.client('touch' if supported else 'unsupported',True,supported) as p:
                    self.mobile(p,supported)
                    if not supported:
                        with self.client('invitation') as q:
                            self.invite_fallback(p,q)
            with self.client('host') as a, self.client('guest',True) as b:
                self.private(a,b)
            assert not self.report['blocked'],self.report['blocked']
            self.report['ok']=True
        except Exception:
            self.report['ok']=False
            self.report['failure']=traceback.format_exc()
            raise
        finally:
            (self.folder/'stand-broadcast.json').write_text(
                json.dumps(self.report,ensure_ascii=False,indent=2),encoding='utf-8')


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output',required=True,type=Path)
    cli.add_argument('--offline',type=Path,default=os.environ.get('STAND_SINGLE') or None)
    options=cli.parse_args()
    if options.offline and (not options.offline.is_file() or options.offline.suffix.lower()!='.html'):
        cli.error('Supply a local standalone HTML file')
    options.output.mkdir(exist_ok=True,parents=True)
    with server() as base, sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,channel=os.environ.get('PLAYWRIGHT_CHANNEL'),args=[
            '--mute-audio','--disable-background-networking','--disable-sync','--disable-component-update',
            '--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            Audit(browser,base,options.output,options.offline).run()
        finally:
            browser.close()


if __name__=='__main__':
    main()

