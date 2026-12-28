"""Live desk, official embeds, direct players and shared rooms, without internet.

  python3 -B tests/watch-browser/live-desk.py --output build/live-desk
  python3 -B tests/watch-browser/live-desk.py --case seats --variant both
  python3 -B tests/watch-browser/live-desk.py --case pins --variant both

Uses preview.py's isolated desktop Chrome and ephemeral STAND_LOCAL=1 service.
STAND_ROOT and STAND_SINGLE may point at an unpacked distribution. All remote
players, manifests and media requests terminate *inside Playwright*. No stream,
physical capture, server API key, persistent profile or real sign-in is used.
"""

from argparse import ArgumentParser
from contextlib import contextmanager, nullcontext, suppress
import json
import os
from pathlib import Path
import re
import runpy
import traceback
from urllib.parse import unquote_plus, urlsplit

from playwright.sync_api import expect

from desk_hls import fixtures

# Use the same digital display, simulated signalled player and native pointer
# interactions as the focused watch/cast suite. Do not alter the application.
legacy = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'stand-broadcast-browser.py'))
Audit, hit = legacy['Audit'], legacy['hit']
CDN = 'https://broadcast.invalid'
MP4 = CDN + '/sample.mp4?case=local-reel'
HLS = CDN + '/stream.m3u8'
BAD = legacy['FAILED_MP4']
WEBSITE = 'https://stream.example.org/show?id=123&auth=test'
CHANNELS = {'youtube':'Demo_Test01','bvideo':'BV1G23456XYZ','twitch':'stand_test'}
ROOMS = {
    'huya': 'https://www.huya.com/70123',
    'bili': legacy['OFFICIAL'],
    'douyu': 'https://www.douyu.com/70456',
    'douyin': 'https://live.douyin.com/70345',
    'cctv': 'https://tv.cctv.com/live/cctv5plus/',
    'youtube': 'https://youtu.be/Demo_Test01?from=desk',
    'bvideo': 'https://www.bilibili.com/video/BV1G23456XYZ/?from=desk',
    'twitch': 'https://www.twitch.tv/Stand_Test?from=desk',
    'video': MP4,
    'website': WEBSITE,
}
EMBEDS = {
    'huya': legacy['H'],
    'bili': legacy['B'],
    'youtube': 'https://www.youtube.com/embed/Demo_Test01?autoplay=1',
    'bvideo': 'https://player.bilibili.com/player.html?bvid=BV1G23456XYZ&autoplay=1',
    'twitch': 'https://player.twitch.tv/?channel=stand_test&parent=127.0.0.1&muted=true',
}
OFFICIAL_LINKS = {**ROOMS, 'youtube':'https://www.youtube.com/watch?v=Demo_Test01',
    'twitch':'https://www.twitch.tv/stand_test'}


def has_website(value):
    """Check only test markers, including nested percent-encoded URLs."""
    for _ in range(4):
        if 'stream.example.org' in value.lower() or 'auth=test' in value.lower():
            return True
        decoded=unquote_plus(value)
        if decoded==value:
            break
        value=decoded
    return False

# Blob media in the standalone edition does not always emit a Playwright
# network request. Observe real DOM sources and loadstart as well. Capturing
# oldValue catches a player mounted and cleared in the same event loop turn.
MEDIA_TRACE = """(()=>{
    const sources=new Set()
    const record=url=>{
        if(!url)return
        const href=new URL(url,document.baseURI).href
        for(const [key,name] of [['welcome','welcome'],['reel','arena']]){
            if(href===window.STAND_ASSETS?.[key] || href===new URL('./assets/'+name+'.mp4',document.baseURI).href)
                sources.add(name)
        }
    }
    const inspect=video=>{record(video.currentSrc);record(video.getAttribute('src'))}
    document.addEventListener('loadstart',e=>{if(e.target instanceof HTMLVideoElement)inspect(e.target)},true)
    new MutationObserver(rows=>{
        for(const row of rows){
            if(row.type==='attributes'&&row.target instanceof HTMLVideoElement){
                inspect(row.target)
                record(row.oldValue)
            }
            for(const added of row.addedNodes)if(added instanceof HTMLVideoElement)inspect(added)
        }
    }).observe(document,{subtree:true,childList:true,attributes:true,attributeOldValue:true,attributeFilter:['src']})
    window.deskMovieTrace=()=>[...sources]
})()"""


def respond(route, mime, raw):
    """Respect byte-range probes from Chrome. All response data lives in RAM."""
    headers = {'access-control-allow-origin':'*', 'access-control-allow-headers':'Range',
               'access-control-allow-methods':'GET, HEAD, OPTIONS', 'accept-ranges':'bytes',
               'access-control-expose-headers':'Content-Length, Content-Range', 'cache-control':'no-store'}
    if route.request.method == 'OPTIONS':
        return route.fulfill(status=204, headers=headers)
    code = 200
    requested = route.request.headers.get('range')
    if requested:
        match = re.fullmatch(r'bytes=(\d+)-(\d*)', requested)
        if not match or int(match[1]) >= len(raw):
            return route.fulfill(status=416, headers={**headers,'content-range':f'bytes */{len(raw)}'})
        start = int(match[1])
        stop = min(len(raw), int(match[2])+1) if match[2] else len(raw)
        headers['content-range'] = f'bytes {start}-{stop-1}/{len(raw)}'
        raw = raw[start:stop]
        code = 206
    headers['content-length'] = str(len(raw))
    return route.fulfill(status=code, content_type=mime, headers=headers,
                         body=b'' if route.request.method=='HEAD' else raw)


class Desk(Audit):
    def __init__(self, browser, base, directory, media):
        super().__init__(browser, base, directory)
        self.solo = base.startswith('file:')
        self.media = media
        self.folder.mkdir(exist_ok=True, parents=True)
        self.report.update(initial={}, recognised={}, decoded={}, localRequests=0, variant=self.folder.name)
        self.embeds = set(EMBEDS.values())
        self.allowed_links = set(OFFICIAL_LINKS.values()) - {MP4,WEBSITE}
        self.open_website = False

    def route(self, route):
        raw = route.request.url
        u = urlsplit(raw)
        if u.scheme in ('https','http'):
            req=route.request
            body=(req.post_data_buffer or b'').decode('utf-8',errors='ignore')
            explicit=self.open_website and raw==WEBSITE and req.method=='GET' and req.is_navigation_request()
            if not explicit and has_website(raw+' '+body+' '+json.dumps(req.headers)):
                self.report['blocked'].append('Page link sent before user action')
                return route.abort()
        if (not self.solo and raw.startswith(self.base)) or (self.solo and raw.split('#')[0]==self.base):
            self.report['localRequests'] += 1
            return route.continue_()
        if u.scheme in ('data','blob','about'):
            return route.continue_()
        event = {'url':raw[:280], 'type':route.request.resource_type}
        self.report['fixtures'].append(event)
        if raw in self.embeds or raw in self.allowed_links or (self.open_website and raw==WEBSITE):
            return route.fulfill(content_type='text/html; charset=utf-8', body=legacy['PLAYER'])
        if raw == BAD:
            return route.fulfill(status=404, headers={'access-control-allow-origin':'*'},
                                 content_type='video/mp4', body=b'')
        if raw.startswith(CDN+'/') and u.path in self.media:
            event['range'] = route.request.headers.get('range')
            return respond(route, *self.media[u.path])
        self.report['blocked'].append(raw[:240])
        return route.abort()

    @staticmethod
    def ready(p):
        # Only fresh navigations and reloads use this path. Returning from a
        # room must restore the desk without another admission step.
        from preview import enter_stand
        enter_stand(p)
        expect(p.locator('#tuneWatch')).to_be_visible(timeout=14000)
        if p.evaluate("()=>matchMedia('(prefers-reduced-motion: reduce)').matches"):
            lobby=p.locator('#screen video[data-lobby=true]')
            expect(lobby).to_have_attribute('data-reel-state','paused',timeout=14000)
            expect(lobby).to_have_js_property('paused',True)
            expect(p.locator('#heroToggle')).to_have_attribute('aria-label','播放')
            p.locator('#heroToggle').click()
            expect(lobby).to_have_attribute('data-reel-state','playing')
        p.wait_for_function("""()=>{
            const v=document.querySelector('#screen video[data-lobby=true]')
            return v?.videoWidth>0&&v.currentTime>.05&&!v.paused&&!v.error
        }""",timeout=14000)

    @contextmanager
    def session(self, label, supported=True, touch=False):
        viewport={'width':390,'height':844} if touch else {'width':1366,'height':850}
        context = self.browser.new_context(viewport=viewport, locale='zh-CN', is_mobile=touch, has_touch=touch,
            device_scale_factor=1, service_workers='block', permissions=[], reduced_motion='reduce')
        def reject_socket(ws):
            self.report['blocked'].append('WebSocket: '+ws.url[:200])
            ws.close()
        context.route_web_socket('**/*', reject_socket)
        context.route('**/*', self.route)
        legacy['local_reel'](context)
        context.add_init_script(legacy['DEVICES'].replace('SUPPORTED',json.dumps(supported)))
        if label not in ('host','guest','unsupported'):
            context.add_init_script(MEDIA_TRACE)
            movies=self.report.setdefault('movies',{}).setdefault(label,{'requests':[]})
            if label=='seats':
                self.report['seats']={'requests':movies['requests'], 'checks':{}}
            def movie_request(req):
                path=urlsplit(req.url).path
                if path in ('/assets/arena.mp4','/assets/welcome.mp4'):
                    movies['requests'].append(path)
            context.on('request',movie_request)
        p = context.new_page()
        p.set_default_timeout(9000)
        p.on('pageerror', lambda e:self.report['errors'].append(str(e)))
        p.on('crash', lambda _:self.report['errors'].append('page crash'))
        start = len(self.report['fixtures'])
        try:
            p.goto(self.base, wait_until='domcontentloaded')
            self.ready(p)
            p.wait_for_timeout(480)
            initial = self.report['fixtures'][start:]
            self.report['initial'][label] = {'externalRequests':len(initial),'url':urlsplit(p.url).scheme}
            assert not initial, ('A player loaded before the user selected a source',initial)
            assert p.evaluate("!window.broadcastTest.requests.length")
            assert not p.locator('#screen iframe').count()
            yield p
            if label in ('main','website','website-copy') or label.startswith('pins'):
                movies['loaded']=p.evaluate('deskMovieTrace()')
                assert movies['loaded']==['welcome'] and '/assets/arena.mp4' not in movies['requests'],movies
            devices = p.evaluate("""()=>({
              requests:broadcastTest.requests, forbidden:broadcastTest.forbidden,
              tracks:broadcastTest.tracks.map(t=>t.readyState)
            })""")
            self.report['devices'][label] = devices
            assert not devices['forbidden'] and all(t=='ended' for t in devices['tracks']),devices
            assert not self.report['errors'], self.report['errors']
            assert not self.report['blocked'],self.report['blocked']
        except Exception:
            with suppress(Exception):
                self.shot(p,label+'-failure')
                self.report['failureText'] = p.locator('body').inner_text(timeout=1500)[-850:]
            raise
        finally:
            context.close()

    def enter(self,p,platform,url=None,keyboard=False):
        value = url or ROOMS[platform]
        p.fill('#tuneId',value)
        expect(p.locator('#tunePlatform')).to_have_value(platform)
        if keyboard:
            p.locator('#tuneId').press('Enter')
        else:
            hit(p,'#tuneWatch')
        expect(p.locator('#home')).to_be_hidden()
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        expect(p.locator('#standProblem')).to_be_hidden()
        if platform in ('website','video'):
            assert p.evaluate("ARENA_ENTRY.platform==='stand'&&ARENA_ENTRY.roomId==='lobby'")

    def leave(self,p):
        p.mouse.move(94,110)
        if p.locator('body.watch-focus').count():
            self.wake(p)
            hit(p,'#watchBack')
        if p.locator('#panel').is_visible():
            hit(p,'#close')
        hit(p,'#exitArena')
        expect(p.locator('#home')).to_be_visible()
        expect(p.locator('#tuneWatch')).to_be_visible()
        expect(p.locator('#screen iframe')).to_have_count(0)
        expect(p.locator('#screen .media-slate')).to_have_count(0)
        assert p.evaluate("!window.ARENA_ENTRY")

    def home(self,p):
        for key in ('tuneId','tuneWatch','tunePlatform','tuneCast','liveStart'):
            control=p.locator('#'+key)
            expect(control).to_be_visible()
            expect(control).to_be_in_viewport(ratio=.98)
        if self.solo:
            expect(p.locator('#friendsStart')).to_be_hidden()
        else:
            expect(p.locator('#friendsStart')).to_be_visible()
        values=p.locator('#tunePlatform option').evaluate_all('options=>options.map(o=>o.value)')
        assert set(ROOMS)<=set(values), values
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        self.shot(p,'01-lobby')
        for kind in ('bili','douyu','douyin','cctv','huya'):
            selector=f'#tuneShortcuts [data-tune={kind}]'
            hit(p,selector)
            expect(p.locator(selector)).to_have_attribute('aria-pressed','true')
            expect(p.locator('#tunePlatform')).to_have_value(kind)
            expect(p.locator('#tuneId')).to_have_value('cctv5' if kind=='cctv' else '')
            expect(p.locator('#tuneId')).to_be_focused()
        # Begin on a different platform each time: no false positive from the
        # previous selection, even for the second direct-video link.
        for kind,link in [*ROOMS.items(),('video',HLS)]:
            p.select_option('#tunePlatform','huya' if kind!='huya' else 'bili')
            p.fill('#tuneId',link)
            expect(p.locator('#tunePlatform')).to_have_value(kind)
            self.report['recognised'][link]=kind
        self.shot(p,'02-recognised')
        assert not self.report['fixtures'],self.report['fixtures']
        for invalid in ('','https://www.huya.com.invalid/123','http://live.douyin.com/123',
                        'https://www.huya.com/123/extra','https://tv.cctv.com/live/invalid/'):
            p.select_option('#tunePlatform','huya')
            p.fill('#tuneId',invalid)
            hit(p,'#tuneWatch')
            expect(p.locator('#home')).to_be_visible()
            expect(p.locator('#tuneId')).to_have_attribute('aria-invalid','true')
            expect(p.locator('#tuneIdError')).to_be_visible()
        assert not self.report['fixtures']
        self.shot(p,'03-invalid')
        p.fill('#tuneId',ROOMS['huya'])
        expect(p.locator('#tuneIdError')).to_be_hidden()
        hit(p,'#liveStart')
        expect(p.locator('#startLive')).to_be_visible()
        expect(p.locator('#publicRoomId')).to_have_value(ROOMS['huya'])
        links=p.locator('#liveDirectory a').evaluate_all("""links=>links.map(a=>
            [a.protocol,a.hostname,a.target,a.relList.contains('noopener')])""")
        assert {row[1] for row in links}>={'www.huya.com','live.bilibili.com','live.douyin.com',
                'www.douyu.com','tv.cctv.com','www.twitch.tv','www.youtube.com'},links
        assert all(protocol=='https:' and target=='_blank' and safe
                   for protocol,_,target,safe in links),links
        for key in ('publicPlatform','publicRoomId','publicEnter'):
            expect(p.locator('#'+key)).to_be_visible()
        if self.solo:
            expect(p.locator('#startLive [data-tab=host]')).to_be_hidden()
            expect(p.locator('#startLive [data-tab=guest]')).to_be_hidden()
        else:
            hit(p,'#startLive [data-tab=guest]')
            expect(p.locator('#liveChannels')).to_be_hidden()
            p.fill('#inviteCode','?')
            hit(p,'#guestJoin')
            expect(p.locator('#inviteCodeError')).to_be_visible()
            hit(p,'#startLive [data-tab=public]')
        p.fill('#publicRoomId','https://www.huya.com.invalid/70123')
        hit(p,'#publicEnter')
        expect(p.locator('#publicRoomIdError')).to_be_visible()
        p.fill('#publicRoomId',ROOMS['bili']+'?from=stand')
        expect(p.locator('#publicPlatform')).to_have_value('bili')
        expect(p.locator('#publicRoomIdError')).to_be_hidden()
        self.shot(p,'04-chooser')
        hit(p,'#publicEnter')
        expect(p.locator('#startLive')).to_be_hidden()
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['bili'])
        expect(p.locator('#watchStatus')).to_have_text('正在播放')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        seat=p.locator('#seatStatus').text_content()
        hit(p,'#sourceSwitch')
        hit(p,'#roomLive')
        expect(p.locator('#startLive')).to_be_visible()
        expect(p.locator('#directWatch')).to_be_hidden()
        hit(p,'#liveChannels [data-station=cctv][data-id=cctv5plus]')
        expect(p.locator('#startLive')).to_be_hidden()
        expect(p.locator('#screen .media-slate a')).to_have_attribute('href',ROOMS['cctv'])
        expect(p.locator('#seatStatus')).to_have_text(seat)
        self.shot(p,'04-quick-station')
        self.leave(p)

        # The numeric shortcut and the full-screen route must still work
        # without pasting a URL or preparing an account.
        hit(p,'#liveStart')
        p.select_option('#publicPlatform','huya')
        p.fill('#publicRoomId','70123')
        hit(p,'#directWatch')
        self.wake(p)
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
        self.shot(p,'04-direct-watch')
        self.leave(p)

    def official(self,p):
        # Embedded player identity must survive focus changes and a denied
        # capture. Only a deliberate source switch may replace it.
        for kind in ('huya','bili','bvideo','youtube','twitch'):
            before = len(self.report['fixtures'])
            self.enter(p,kind,keyboard=kind=='bili')
            if kind in CHANNELS:
                entry=p.evaluate("""()=>{const {mode,platform,roomId}=ARENA_ENTRY
                     return {mode,platform,roomId}}""")
                assert entry=={'mode':'public','platform':kind,'roomId':CHANNELS[kind]},entry
                self.report.setdefault('channelIds',{})[kind]=entry['roomId']
            if kind in ('youtube','twitch') and self.solo:
                self.card(p,kind)
                assert len(self.report['fixtures'])==before
                self.leave(p)
                continue
            frame=p.locator('#screen iframe')
            expect(frame).to_have_attribute('src',EMBEDS[kind])
            if kind=='youtube':
                expect(frame).to_have_attribute('referrerpolicy','strict-origin')
            expect(p.frame_locator('#screen iframe').locator('#signal')).to_be_attached()
            expect(p.locator('#watchStatus')).to_have_text('正在播放' if kind=='bili' else '官方播放器')
            if kind=='bili':
                p.evaluate("window.previousPlayer=document.querySelector('#screen iframe')")
                hit(p,'#watchNow')
                self.wake(p)
                expect(p.locator('#watchOfficial')).to_have_attribute('href',ROOMS['bili'])
                remote=p.frame_locator('#screen iframe').locator('#signal')
                remote.click()
                expect(p.locator('#watchStatus')).to_have_text('已暂停')
                remote.click()
                expect(p.locator('#watchStatus')).to_have_text('正在播放')
                self.wake(p)
                self.shot(p,'05-bili-focus')
                hit(p,'#watchBack')
                assert p.evaluate("previousPlayer===document.querySelector('#screen iframe')")
                hit(p,'#castNow')
                expect(p.locator('#castFeedback')).to_contain_text('未共享画面')
                assert p.evaluate("previousPlayer===document.querySelector('#screen iframe')")
                hit(p,'#castFeedback button')
            self.shot(p,'06-'+kind)
            assert [event['url'] for event in self.report['fixtures'][before:]]==[EMBEDS[kind]]
            self.leave(p)

    def card(self,p,kind):
        expect(p.locator('#screen iframe')).to_have_count(0)
        expect(p.locator('#screen .media-slate a')).to_have_attribute('href',OFFICIAL_LINKS[kind])
        expect(p.locator('#watchStatus')).to_have_text('等待投屏')
        expect(p.locator('#screen .media-slate button')).to_be_visible()
        self.shot(p,'07-'+kind)

    def cards(self,p):
        for kind in ('douyin','douyu','cctv'):
            before = len(self.report['fixtures'])
            self.enter(p,kind)
            self.card(p,kind)
            assert len(self.report['fixtures'])==before
            if kind=='douyu':
                hit(p,'#watchNow')
                self.wake(p)
                with p.expect_popup() as opened:
                    hit(p,'#screen .media-slate a')
                opened.value.wait_for_load_state('domcontentloaded')
                assert opened.value.url==ROOMS[kind]
                opened.value.close()
                hit(p,'#screen .media-slate button')
                expect(p.locator('#castFeedback')).to_contain_text('未共享画面')
                self.shot(p,'08-card-denied')
            self.leave(p)

    def decoded(self,p,name):
        # Warm-up, then confirm that the real decoder delivers several more
        # frames. A poster, a stale reel, or an assigned URL cannot pass.
        p.wait_for_function("""()=>{
          const v=document.querySelector('#screen video')
          return v&&!v.dataset.film&&!v.srcObject&&v.videoWidth>0&&v.currentTime>.04&&!v.paused&&!v.error
        }""",timeout=14500)
        video=p.locator('#screen video')
        at=video.evaluate('v=>v.currentTime')
        p.wait_for_function("""t=>{
          const v=document.querySelector('#screen video')
          return v?.currentTime>t+.25&&v.getVideoPlaybackQuality().totalVideoFrames>=3
        }""",arg=at,timeout=9000)
        data=video.evaluate("""v=>({width:v.videoWidth,height:v.videoHeight,time:v.currentTime,
          frames:v.getVideoPlaybackQuality().totalVideoFrames,source:v.currentSrc.split(':')[0]})""")
        assert [data['width'],data['height']]==[1280,720],data
        data['from']=at
        self.report['decoded'][name]=data
        self.shot(p,'09-'+name)

    def direct(self,p):
        self.enter(p,'video',MP4)
        self.decoded(p,'mp4')
        assert p.locator('#screen video').evaluate('v=>v.currentSrc')==MP4
        p.evaluate("window.previousPlayer=document.querySelector('#screen video')")
        hit(p,'#sourceSwitch')
        p.fill('#streamId',BAD)
        expect(p.locator('#streamPlatform')).to_have_value('video')
        hit(p,'#connectSource')
        expect(p.locator('#sourceNotice')).to_contain_text('保留原画面')
        assert p.evaluate("previousPlayer===document.querySelector('#screen video')&&!previousPlayer.paused")
        self.shot(p,'10-unavailable')
        self.leave(p)
        before=len(self.report['fixtures'])
        self.enter(p,'video',HLS)
        self.decoded(p,'hls')
        manifest={urlsplit(item['url']).path for item in self.report['fixtures'][before:]}
        assert {'/stream.m3u8','/init.mp4'}<=manifest and any(path.endswith('.m4s') for path in manifest),manifest
        assert p.evaluate("window.Hls?.isSupported()===true")
        hit(p,'#watchNow')
        self.wake(p)
        menu=p.locator('#watchQuality')
        expect(menu).to_be_visible()
        expect(menu.locator('option')).to_have_count(3)
        menu.select_option('0')
        expect(p.locator('#sourceQuality')).to_have_value('0')
        self.shot(p,'11-hls-quality')
        menu.select_option('-1')
        expect(p.locator('#sourceQuality')).to_have_value('-1')
        hit(p,'#watchBack')
        p.evaluate("window.previousPlayer=document.querySelector('#screen video')")
        self.leave(p)
        p.wait_for_function('!previousPlayer.isConnected&&!previousPlayer.getAttribute("src")&&!previousPlayer.srcObject')
        expect(p.locator('#watchQuality')).to_be_hidden()

    def casting_home(self,p):
        p.fill('#tuneId','')
        hits=p.evaluate('broadcastTest.requests.length')
        hit(p,'#tuneCast')
        p.wait_for_function('n=>broadcastTest.requests.length===n+1', arg=hits)
        expect(p.locator('#castFeedback')).to_contain_text('未共享画面')
        self.shot(p,'12-home-denied')
        options=p.evaluate('broadcastTest.requests.at(-1)')
        assert options['audio'] and options['video']['displaySurface']=='browser'
        assert options['monitorTypeSurfaces']=='exclude' and options['selfBrowserSurface']=='exclude'
        if not p.locator('#home').is_visible():
            self.leave(p)
        p.evaluate("broadcastTest.mode='browser'")
        hit(p,'#tuneCast')
        expect(p.locator('#watchStatus')).to_have_text('正在投屏',timeout=10000)
        expect(p.locator('#castNow')).to_have_attribute('aria-pressed','true')
        p.wait_for_function("document.querySelector('#screen video')?.srcObject?.active")
        self.shot(p,'13-home-cast')
        hit(p,'#castNow')
        expect(p.locator('#castNow')).to_have_attribute('aria-pressed','false')
        p.wait_for_function("broadcastTest.tracks.at(-1).readyState==='ended'")
        self.leave(p)

    def unsupported(self,p):
        hit(p,'#tuneCast')
        expect(p.locator('#castFeedback')).to_contain_text('不支持投屏')
        expect(p.locator('#home')).to_be_visible()
        hit(p,'#castFeedback button')
        self.enter(p,'douyin')
        expect(p.locator('#screen .media-slate p')).to_contain_text('不支持投屏')
        expect(p.locator('#screen .media-slate a')).to_have_attribute('href',ROOMS['douyin'])
        expect(p.locator('#screen .media-slate button')).to_be_hidden()
        self.shot(p,'13-unsupported')
        self.leave(p)
        assert p.evaluate('broadcastTest.requests.length===0')

    def together(self,host,guest):
        hit(host,'#friendsStart')
        hit(host,'#createLive')
        host.fill('#hostRoomId',ROOMS['huya'])
        expect(host.locator('#hostPlatform')).to_have_value('huya')
        hit(host,'#hostCreate')
        expect(host.locator('#standCode')).to_be_visible()
        code=host.locator('#standCode').inner_text()
        assert re.fullmatch(r'[A-Z0-9]{4,16}',code)
        assert host.input_value('#inviteLink')==self.base+'#join='+code
        hit(host,'#readyWatch')
        hit(guest,'#friendsStart')
        guest.fill('#codeValue',code.lower())
        hit(guest,'#codeEntry button')
        for p in (host,guest):
            expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
            expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        seats=[p.locator('#seatStatus').text_content() for p in (host,guest)]
        assert seats[0]!=seats[1],seats
        expect(guest.locator('#screen')).to_have_attribute('inert','')
        expect(guest.locator('#castNow')).to_be_hidden()
        expect(guest.locator('#watchSource')).to_be_disabled()
        expect(host.locator('#castNow')).to_have_attribute('aria-label','投屏给好友')
        self.shot(guest,'14-guest-huya')
        hit(host,'#sourceSwitch')
        hit(host,'#roomLive')
        expect(host.locator('#hostCreate')).to_be_visible()
        hit(host,'#liveChannels [data-station=cctv][data-id=cctv5plus]')
        expect(host.locator('#hostPlatform')).to_have_value('cctv')
        expect(host.locator('#hostRoomId')).to_have_value('cctv5plus')
        expect(guest.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
        host.fill('#hostRoomId',ROOMS['bili'])
        expect(host.locator('#hostPlatform')).to_have_value('bili')
        self.shot(host,'15-host-retune')
        hit(host,'#hostCreate')
        for p,seat in zip((host,guest),seats):
            expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['bili'])
            expect(p.locator('#seatStatus')).to_have_text(seat)
            assert p.evaluate('ARENA_ENTRY.room')==code
            p.evaluate("window.previousPlayer=document.querySelector('#screen iframe')")
        hit(host,'#castNow')
        expect(host.locator('#castFeedback')).to_contain_text('未共享画面')
        for p in (host,guest):
            assert p.evaluate("previousPlayer===document.querySelector('#screen iframe')")
        self.shot(guest,'15-guest-bili')
        hit(host,'#sourceSwitch')
        hit(host,'#roomReplay')
        for p in (host,guest):
            self.playing(p,'stand')
        expect(guest.locator('#seekFilm')).to_be_disabled()
        self.shot(guest,'16-guest-reel')
        hit(host,'#exitArena')
        expect(guest.locator('#failureTitle')).to_have_text('这场同看已结束')
        hit(guest,'#chooseRoom')
        expect(guest.locator('#home')).to_be_visible()
        self.report['together']={'seats':seats,'sequence':['huya','bili','stand','ended']}

    def together_stream(self,host,guest):
        # Use a new room, the chooser tab and a late join by invitation URL.
        # Direct links are shared within the private room, never embedded in
        # the invitation or the visible page address.
        hit(host,'#liveStart')
        hit(host,'#startLive [data-tab=host]')
        host.fill('#hostRoomId',HLS)
        expect(host.locator('#hostPlatform')).to_have_value('video')
        hit(host,'#hostCreate')
        expect(host.locator('#standCode')).to_be_visible()
        link=host.input_value('#inviteLink')
        assert link==self.base+'#join='+host.locator('#standCode').inner_text()
        hit(host,'#readyWatch')
        self.decoded(host,'host-hls')
        guest.goto(link,wait_until='commit')
        expect(guest.locator('#home')).to_be_hidden()
        self.decoded(guest,'guest-hls')
        expect(guest.locator('#screen')).to_have_attribute('inert','')
        expect(guest.locator('#watchQuality')).to_be_disabled()
        for p in (host,guest):
            expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
            assert 'broadcast.invalid' not in p.url
        hit(host,'#sourceSwitch')
        hit(host,'#roomLive')
        host.fill('#hostRoomId',MP4)
        hit(host,'#hostCreate')
        for p,role in ((host,'host'),(guest,'guest')):
            p.wait_for_function("url=>document.querySelector('#screen video')?.currentSrc===url",arg=MP4)
            self.decoded(p,role+'-mp4')
            assert 'broadcast.invalid' not in p.url
        # Exercise the same standard HTMLMediaElement APIs as native controls.
        # No application, room, clock or delivery state is injected.
        host.locator('#screen video').evaluate('v=>{v.pause();v.currentTime=9.5}')
        guest.wait_for_function("""()=>{
            const v=document.querySelector('#screen video')
            return v.paused&&Math.abs(v.currentTime-9.5)<.45
        }""")
        self.shot(guest,'17-guest-paused')
        host.locator('#screen video').evaluate('v=>v.play()')
        guest.wait_for_function("""()=>{
            const v=document.querySelector('#screen video')
            return !v.paused&&v.currentTime>9.75
        }""")
        hit(host,'#sourceSwitch')
        hit(host,'#roomLive')
        host.fill('#hostRoomId',ROOMS['huya'])
        hit(host,'#hostCreate')
        for p in (host,guest):
            expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
            expect(p.locator('#screen video')).to_have_count(0)
        self.shot(guest,'18-guest-switched')
        hit(host,'#exitArena')
        expect(guest.locator('#failureTitle')).to_have_text('这场同看已结束')
        hit(guest,'#chooseRoom')
        expect(guest.locator('#home')).to_be_visible()
        self.report['together']['direct']=['hls','late join','mp4','pause','seek','play','huya','ended']

    def lobby_movie(self,p,label,replay=False):
        # Check the playing video, not a poster, file name in the HTML or
        # an idle Blob prepared by the loader but never requested.
        video=p.locator('#screen video')
        expect(video).to_have_attribute('data-film','stand')
        if not replay:
            expect(video).to_have_attribute('data-lobby','true')
        p.wait_for_function("""replay=>{
            const v=document.querySelector('#screen video')
            const asset=replay?'reel':'welcome',file=replay?'arena':'welcome'
            const url=window.STAND_ASSETS?.[asset]||new URL('./assets/'+file+'.mp4',location.href).href
            return v?.currentSrc===url&&v.videoWidth>0&&!v.error&&!v.paused&&v.currentTime>.05&&
                v.getVideoPlaybackQuality().totalVideoFrames>=2
        }""",arg=replay)
        data=video.evaluate("""v=>({width:v.videoWidth,height:v.videoHeight,time:v.currentTime,
            frames:v.getVideoPlaybackQuality().totalVideoFrames,lobby:v.dataset.lobby==='true',
            loaded:deskMovieTrace()})""")
        report=self.report['seats']
        report['checks'][label]=data
        assert data['lobby']!=replay,data
        if self.solo:
            assert p.evaluate("STAND_ASSETS.welcome!==STAND_ASSETS.reel")
        else:
            assert '/assets/welcome.mp4' in report['requests'],report
        seen='arena' in data['loaded'] or '/assets/arena.mp4' in report['requests']
        assert 'welcome' in data['loaded'] and seen==replay,report
        self.shot(p,'19-'+label)

    def scene_seat(self,p,label):
        # Discover a currently clickable chair from the public hover hint.
        # Follow up with a real mouse move and click at the same coordinates.
        point=p.evaluate("""()=>{
            const area=document.querySelector('#standPickView'),hint=document.querySelector('#chairHint')
            const candidates={}
            for(let y=Math.round(innerHeight*.48);y<innerHeight-3;y+=10){
                for(let x=20;x<innerWidth-20;x+=12){
                    if(document.elementFromPoint(x,y)!==area)continue
                    area.dispatchEvent(new PointerEvent('pointermove',{clientX:x,clientY:y,pointerType:'mouse'}))
                    const seat=hint.textContent.slice(0,3)
                    if(!hint.hidden&&/^[BCDE]0[3-6]$/.test(seat)&&seat!=='D05')
                        (candidates[seat]??=[]).push([x,y])
                }
            }
            const seat=candidates.E04?'E04':Object.keys(candidates).sort((a,b)=>candidates[b].length-candidates[a].length)[0]
            return seat&&[seat,...candidates[seat][Math.floor(candidates[seat].length/2)]]
        }""")
        assert point,'No clickable scene chair'
        seat,x,y=point
        self.report['seats'][label]={'seat':seat,'point':[x,y]}
        p.mouse.move(x,y)
        expect(p.locator('#chairHint')).to_be_visible()
        expect(p.locator('#chairHint')).to_contain_text(seat)
        self.shot(p,'19-'+label+'-hover')
        p.mouse.click(x,y)
        expect(p.locator('#home')).to_be_hidden()
        expect(p.locator('#seatStatus')).to_have_text(seat+' · 已入座',timeout=14000)
        return seat

    def seats(self,p):
        before=len(self.report['fixtures'])
        self.lobby_movie(p,'welcome')
        if not self.solo:
            hit(p,'#friendsStart')
            expect(p.locator('#createLive')).to_be_visible()
            assert p.evaluate("""document.querySelector('#createLive').compareDocumentPosition(
                document.querySelector('#createFriends')) & Node.DOCUMENT_POSITION_FOLLOWING""")
            p.keyboard.press('Escape')
            expect(p.locator('#standFriends')).to_be_hidden()
        expect(p.locator('#tuneId')).to_have_value('')
        seat=self.scene_seat(p,'blank')
        assert p.evaluate("ARENA_ENTRY.platform==='stand'&&ARENA_ENTRY.roomId==='lobby'")
        expect(p.locator('#startLive')).to_be_hidden()
        self.lobby_movie(p,'seated-welcome')
        assert len(self.report['fixtures'])==before
        hit(p,'#sourceSwitch')
        hit(p,'#roomLive')
        p.fill('#publicRoomId',ROOMS['bili'])
        hit(p,'#publicEnter')
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['bili'])
        expect(p.locator('#watchStatus')).to_have_text('正在播放')
        expect(p.locator('#seatStatus')).to_have_text(seat+' · 已入座')
        self.shot(p,'19-switched-in-place')
        self.leave(p)
        self.lobby_movie(p,'restored')

        p.fill('#tuneId',ROOMS['huya'])
        expect(p.locator('#tunePlatform')).to_have_value('huya')
        hit(p,'#pickStart')
        hit(p,'#seatMap[open] [data-seat=D05]')
        expect(p.locator('#seatStatus')).to_have_text('D05 · 已入座',timeout=14000)
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
        expect(p.locator('#watchStatus')).to_have_text('官方播放器')
        self.shot(p,'19-map-huya-D05')
        self.leave(p)
        self.lobby_movie(p,'after-map')

        p.fill('#tuneId',ROOMS['bili'])
        expect(p.locator('#tunePlatform')).to_have_value('bili')
        seat=self.scene_seat(p,'typed')
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['bili'])
        expect(p.locator('#watchStatus')).to_have_text('正在播放')
        self.shot(p,'19-scene-bili-'+seat)
        self.leave(p)
        self.lobby_movie(p,'after-scene')
        assert [e['url'] for e in self.report['fixtures'][before:]]==[
            EMBEDS['bili'],EMBEDS['huya'],EMBEDS['bili']]
        # Positive control: detect the replay only after explicit selection.
        hit(p,'#sitStart')
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        self.lobby_movie(p,'explicit-replay',replay=True)
        self.leave(p)

    def page_privacy(self,p,phase):
        # Only test data lives in this ephemeral context. Persist the phase
        # names in the report, never a dump of browser state.
        state=p.evaluate("""async()=>({
            url:location.href, history:history.state, room:window.ARENA_ENTRY,
            fields:['inviteLink','copyAddress'].map(id=>document.getElementById(id)?.value),
            storage:[{...localStorage},{...sessionStorage}],cookies:document.cookie,
            clipboard:broadcastTest.copy, dbCount:(await indexedDB.databases()).length
        })""")
        if state['dbCount']:
            state['db']=p.context.storage_state(indexed_db=True)
        assert p.url.split('#')[0]==self.base and not has_website(json.dumps(state)),phase
        if state.get('room'):
            room=state['room']
            assert room['platform']=='stand' and room['roomId']=='lobby'
        assert 'arena' not in p.evaluate('deskMovieTrace()')
        assert not self.report['blocked'],self.report['blocked']
        self.report.setdefault('websitePrivacy',[]).append(phase)

    def replace_video(self,p,selector,field):
        # Auto-detected MP4 must not turn the next pasted webpage into
        # a direct video request. Explicit manual video selection still
        # allows an extensionless media endpoint without fetching here.
        p.select_option(selector,'huya')
        p.fill(field,MP4)
        expect(p.locator(selector)).to_have_value('video')
        p.fill(field,WEBSITE)
        expect(p.locator(selector)).to_have_value('website')
        p.select_option(selector,'video')
        expect(p.locator(field)).to_have_value(WEBSITE)
        p.fill(field,CDN+'/extensionless')
        expect(p.locator(selector)).to_have_value('video')
        p.select_option(selector,'website')
        p.fill(field,WEBSITE)
        self.report.setdefault('replacedVideo',[]).append(field)

    def website(self,p):
        # All three launchers must leave the original page unopened until
        # the explicit link click at the very end of the third visit.
        start=len(self.report['fixtures'])
        for invalid in ('http://stream.example.org/show','https://user@stream.example.org/show'):
            p.select_option('#tunePlatform','website')
            p.fill('#tuneId',invalid)
            hit(p,'#tuneWatch')
            expect(p.locator('#tuneIdError')).to_be_visible()
            expect(p.locator('#home')).to_be_visible()
        for route in ('watch','map','chooser'):
            if route=='chooser':
                p.fill('#tuneId',ROOMS['huya'])
                hit(p,'#liveStart')
                expect(p.locator('#publicRoomId')).to_have_value(ROOMS['huya'])
                p.keyboard.press('Escape')
                p.fill('#tuneId',WEBSITE)
                hit(p,'#liveStart')
                expect(p.locator('#publicRoomId')).to_have_value(WEBSITE)
                expect(p.locator('#publicPlatform')).to_have_value('website')
                self.replace_video(p,'#publicPlatform','#publicRoomId')
                hit(p,'#publicEnter')
            else:
                self.replace_video(p,'#tunePlatform','#tuneId')
                if route=='map':
                    hit(p,'#pickStart')
                    hit(p,'#seatMap[open] [data-seat=D04]')
                else:
                    hit(p,'#tuneWatch')
            expect(p.locator('#home')).to_be_hidden()
            status='D04 · 已入座' if route=='map' else '已入座'
            expect(p.locator('#seatStatus')).to_contain_text(status,timeout=14000)
            expect(p.locator('#screen iframe,#screen video')).to_have_count(0)
            card='#screen .media-slate'
            link=p.locator(card+' a[target=_blank]')
            expect(link).to_have_attribute('href',WEBSITE)
            expect(p.locator(card+' button')).to_be_visible()
            expect(p.locator('#watchStatus')).to_have_text('等待投屏')
            self.shot(p,'20-website-'+route)
            self.page_privacy(p,route)
            assert len(self.report['fixtures'])==start and len(p.context.pages)==1
            if route=='watch':
                hit(p,'#sourceSwitch')
                self.replace_video(p,'#streamPlatform','#streamId')
                expect(p.locator('#official')).to_have_attribute('href',WEBSITE)
                hit(p,'#roomLive')
                expect(p.locator('#publicRoomId')).to_have_value(WEBSITE)
                self.replace_video(p,'#publicPlatform','#publicRoomId')
                hit(p,'#publicEnter')
                expect(link).to_be_visible()
                self.page_privacy(p,'retune')
            if route=='chooser':
                hit(p,'#watchNow')
                self.wake(p)
                self.open_website=True
                try:
                    with p.expect_popup() as opened:
                        link.click()
                    popup=opened.value
                    expect(popup.locator('#signal')).to_be_visible()
                    assert popup.url==WEBSITE and popup.evaluate('window.opener===null')
                    popup.close()
                finally:
                    self.open_website=False
                assert [e['url'] for e in self.report['fixtures'][start:]]==[WEBSITE]
                hit(p,card+' button')
                expect(p.locator('#castFeedback')).to_contain_text('未共享画面')
                expect(link).to_be_visible()
                self.shot(p,'20-website-denied')
                self.page_privacy(p,'after-popup')
            self.leave(p)
        if not self.solo:
            hit(p,'#friendsStart')
            hit(p,'#createLive')
            self.replace_video(p,'#hostPlatform','#hostRoomId')
            hit(p,'#hostCreate')
            expect(p.locator('#standCode')).to_be_visible()
            assert p.input_value('#inviteLink')==self.base+'#join='+p.locator('#standCode').inner_text()
            self.page_privacy(p,'subsequent-invitation')
            hit(p,'#readyWatch')
            expect(p.locator('#screen .media-slate a')).to_have_attribute('href',WEBSITE)
            self.leave(p)
        assert p.evaluate("""broadcastTest.requests.length===1&&!broadcastTest.forbidden.length&&
                           !broadcastTest.tracks.length""")
        p.reload(wait_until='domcontentloaded')
        self.ready(p)
        assert not has_website(p.input_value('#tuneId'))
        self.page_privacy(p,'after-reload')

        # A -> edit B inside the chooser -> watch -> paste A again.
        # The latest explicit edit on the home page must win.
        p.fill('#tuneId',WEBSITE)
        hit(p,'#liveStart')
        expect(p.locator('#publicRoomId')).to_have_value(WEBSITE)
        p.fill('#publicRoomId',ROOMS['douyin'])
        hit(p,'#publicEnter')
        expect(p.locator('#screen .media-slate a')).to_have_attribute('href',ROOMS['douyin'])
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        self.leave(p)
        p.fill('#tuneId',WEBSITE)
        hit(p,'#liveStart')
        self.shot(p,'20-prefill-after-edit')
        expect(p.locator('#publicRoomId')).to_have_value(WEBSITE)
        expect(p.locator('#publicPlatform')).to_have_value('website')
        p.keyboard.press('Escape')
        self.page_privacy(p,'repeated-address')
        assert len(self.report['fixtures'])==start+1

    def website_copy(self,p):
        before=len(self.report['fixtures'])
        self.enter(p,'website')
        hit(p,'#sourceSwitch')
        hit(p,'#copyArena')
        p.wait_for_function('!!broadcastTest.copy')
        assert p.evaluate('broadcastTest.copy').startswith(self.base)
        self.page_privacy(p,'copied-public-address')
        assert len(self.report['fixtures'])==before
        self.leave(p)

    def pins(self,p,label):
        """Save only a normalized official ID, then watch it after a full reload."""
        start=len(self.report['fixtures'])
        proof=self.report.setdefault('pins',{}).setdefault(label,{})
        pin=p.locator('#pinStation')
        saved=p.locator('#savedStations button:not(.station-remove)')
        def storage():
            data=p.evaluate("""()=>({
                pins:JSON.parse(localStorage.getItem('stand.stations.v1')||'[]'),
                stores:JSON.stringify([{...localStorage},{...sessionStorage}])
            })""")
            assert not has_website(data['stores'])
            assert not any(s in data['stores'] for s in ('from=abc','来看这一场','复制打开',
                'm.huya.com','www.huya.com/70123',CDN)), 'Saved a URL or share text'
            return data['pins']
        def saved_huya():
            expect(saved).to_have_count(1)
            expect(saved).to_have_text('虎牙 · 70123')
            expect(saved).to_have_attribute('title','虎牙 · 70123')
            assert storage()==[['huya','70123']]
        def reload_chooser():
            p.reload(wait_until='domcontentloaded')
            self.ready(p)
            hit(p,'#liveStart')
            expect(p.locator('#startLive')).to_be_visible()

        # A pasted caption is not consent to save or follow a channel.
        p.fill('#tuneId','一起来看 https://m.live.bilibili.com/h5/70234?from=abc 分享')
        expect(p.locator('#tunePlatform')).to_have_value('bili')
        expect(p.locator('#tuneId')).to_have_value(ROOMS['bili']+'?from=abc')
        p.fill('#tuneId','')
        hit(p,'#liveStart')
        expect(pin).to_be_disabled()
        expect(p.locator('#savedChannels')).to_be_hidden()
        p.select_option('#publicPlatform','douyin')
        p.fill('#publicRoomId','来看这一场 https://m.huya.com/70123?from=abc 复制打开')
        expect(p.locator('#publicPlatform')).to_have_value('huya')
        expect(p.locator('#publicRoomId')).to_have_value(ROOMS['huya']+'?from=abc')
        expect(pin).to_have_attribute('aria-pressed','false')
        assert not storage()
        hit(p,'#pinStation')
        expect(pin).to_have_attribute('aria-pressed','true')
        expect(p.locator('#pinFeedback')).to_contain_text('已收藏')
        saved_huya()
        proof['stored']=storage()
        self.shot(p,'21-'+label+'-saved')

        # Alternate URL spellings must map back to the same pin. A stream
        # with an arbitrary path, media URL or token is never pinnable.
        p.fill('#publicRoomId',ROOMS['huya'])
        expect(pin).to_have_attribute('aria-pressed','true')
        for kind,url in (('website',WEBSITE),('video',MP4),('video',HLS)):
            p.fill('#publicRoomId',url)
            expect(p.locator('#publicPlatform')).to_have_value(kind)
            expect(pin).to_be_disabled()
            expect(pin).to_have_attribute('aria-pressed','false')
            saved_huya()
        self.shot(p,'21-'+label+'-no-direct-pin')
        reload_chooser()
        saved_huya()
        if not self.solo:
            hit(p,'#startLive [data-tab=guest]')
            expect(saved).to_be_hidden()
            hit(p,'#startLive [data-tab=host]')
            hit(p,'#savedStations button:not(.station-remove)')
            expect(p.locator('#hostPlatform')).to_have_value('huya')
            expect(p.locator('#hostRoomId')).to_have_value('70123')
            expect(p.locator('#hostCreate')).to_be_visible()
            hit(p,'#startLive [data-tab=public]')
        self.shot(p,'21-'+label+'-reloaded')
        assert len(self.report['fixtures'])==start
        assert not p.locator('#screen iframe').count()
        hit(p,'#savedStations button:not(.station-remove)')
        expect(p.locator('#screen iframe')).to_have_attribute('src',EMBEDS['huya'])
        expect(p.frame_locator('#screen iframe').locator('#signal')).to_be_attached()
        expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
        assert p.evaluate("ARENA_ENTRY.platform==='huya'&&ARENA_ENTRY.roomId==='70123'")
        assert 'from=abc' not in p.url
        proof['played']=p.locator('#screen iframe').get_attribute('src')
        self.shot(p,'21-'+label+'-watch')
        self.leave(p)

        hit(p,'#liveStart')
        hit(p,'#savedStations .station-remove')
        expect(p.locator('#pinFeedback')).to_contain_text('已移除')
        expect(p.locator('#savedChannels')).to_be_hidden()
        assert not storage()
        reload_chooser()
        expect(saved).to_have_count(0)
        expect(p.locator('#savedChannels')).to_be_hidden()
        assert not storage()
        assert [e['url'] for e in self.report['fixtures'][start:]]==[EMBEDS['huya']]
        proof.update(removed=True,preloadRequests=0,excluded=['website','mp4','hls'])

    def run(self,case):
        try:
            if case in ('all','live'):
                with self.session('main') as page:
                    self.home(page)
                    self.official(page)
                    self.cards(page)
                    self.direct(page)
                    self.casting_home(page)
                with self.session('unsupported',supported=False) as page:
                    self.unsupported(page)
                if not self.solo:
                    with self.session('host') as host, self.session('guest') as guest:
                        self.together(host,guest)
                        self.together_stream(host,guest)
            if case in ('all','seats'):
                with self.session('seats') as page:
                    self.seats(page)
            if case in ('all','website'):
                with self.session('website') as page:
                    self.website(page)
                if not self.solo:
                    with self.session('website-copy',supported=False) as page:
                        self.website_copy(page)
            if case in ('all','pins'):
                for touch in (False,True):
                    label='pins-touch' if touch else 'pins'
                    with self.session(label,touch=touch) as page:
                        self.pins(page,label)
            assert not self.report['blocked']
            assert not self.report['errors']
            self.report['ok']=True
        except Exception:
            self.report['ok']=False
            self.report['failure']=traceback.format_exc()
            raise
        finally:
            (self.folder/'report.json').write_text(json.dumps(self.report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def main():
    cli=ArgumentParser(description=__doc__)
    cli.add_argument('--output',type=Path,help='Evidence path, default STAND_ARTIFACTS/live-desk')
    cli.add_argument('--variant',choices=['web','single','both'],default='both')
    cli.add_argument('--case',choices=['live','seats','website','pins','all'],default='all')
    args=cli.parse_args()
    if args.output:
        os.environ['STAND_ARTIFACTS']=str(args.output.resolve())
    from preview import ROOT,SINGLE,TEMP,driver,service
    output=TEMP if args.output else TEMP/'live-desk'
    output.mkdir(exist_ok=True,parents=True)
    results={}
    media=fixtures(ROOT/'dist/assets/arena.mp4') if args.case in ('all','live') else {}
    modes=['web','single'] if args.variant=='both' else [args.variant]
    with driver() as browser:
        for mode in modes:
            with (service(ROOT) if mode=='web' else nullcontext(SINGLE.as_uri())) as base:
                suite=Desk(browser,base,output/mode,media)
                try:
                    suite.run(args.case)
                except Exception:
                    traceback.print_exc()
                results[mode]=suite.report
    (output/'live-desk.json').write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    if not all(item.get('ok') for item in results.values()):
        raise SystemExit(1)
    print('PASS',' '.join(results),output/'live-desk.json')


if __name__=='__main__':
    main()
