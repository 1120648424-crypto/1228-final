"""Check a signed Stand.app on loopback. No default browser, LAN or persistent profile."""
import argparse
from contextlib import contextmanager
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import secrets
import select
import socket
import subprocess
import sys
import time
from urllib.parse import urlencode, urlsplit
from stand_entry import enter_stand
from viewer_offline import local_reel

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'/'stand-mac'))
from signature import verify
import node_runtime

HOST = '127.0.0.1'
PREFERRED = 4289


@contextmanager
def occupied():
    # An unrelated service may be running here. Never fetch it or replace it.
    # Fail the test fixture explicitly if the port isn't available to reserve.
    with socket.socket() as sink:
        sink.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sink.bind((HOST, PREFERRED))
            sink.listen(4)
        except OSError as exc:
            raise RuntimeError('验证重启和占用回退时需要本机 4289 端口空闲。') from exc
        yield
        assert not select.select([sink], [], [], 0)[0], '启动器尝试连接已被占用的地址'


def receive(child):
    if not select.select([child.stdout],[],[],17)[0]:
        raise TimeoutError('启动器响应超时')
    data = child.stdout.readline(2048)
    if not data:
        raise RuntimeError('启动器提前退出')
    return json.loads(data)


def connection(port):
    if not isinstance(port,int) or not 1024 <= port <= 65535:
        raise ValueError('Invalid local port')
    return HTTPConnection(HOST,port,timeout=6)


def request(port,path,headers=None,method='GET'):
    assert path.startswith('/') and not path.startswith('//')
    http = connection(port)
    try:
        http.request(method,path,headers=headers or {})
        response = http.getresponse()
        assert response.status not in range(300,400)
        return response.status,response.headers,response.read()
    finally:
        http.close()


def closed(port):
    # Re-bind to confirm cleanup, without sending anything to a new owner.
    end = time.monotonic()+5
    while True:
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            try:
                sock.bind((HOST,port))
                sock.listen(1)
                return
            except OSError:
                pass
        if time.monotonic()>=end:
            raise AssertionError('启动器退出后端口仍在监听')
        time.sleep(0.05)


@contextmanager
def launch(binary,abrupt=False,external=None):
    # On the default path, no installed runtime, developer PATH or shell
    # settings are needed. Each child reports its actual executable choice.
    env={'PATH':'/usr/bin:/bin'}
    if external:env['STAND_NODE']=str(external)
    child = subprocess.Popen([binary,'--self-test','--hold'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,env=env)
    try:
        ready = receive(child)
        assert ready.get('state')=='ready',ready.get('state')
        assert ready.get('embedded') is (external is None),ready
        port = ready['port']
        yield port
        if abrupt:
            child.terminate()  # Simulate losing only the launcher, not its server.
            child.wait(timeout=6)
        else:
            child.stdin.write(b'stop\n')
            child.stdin.flush()
            assert receive(child)=={'state':'stopped'}
            assert child.wait(timeout=6)==0
        closed(port)
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=6)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
        child.stdin.close()
        child.stdout.close()


def check_files(port,assets):
    status,h,body = request(port,'/arena-mode')
    assert status==200 and body==b'shared'
    assert h['X-Stand-Local']=='1' and h['X-Venue-Rooms']=='1' and h['X-Stand-Models']=='0'
    assert re.fullmatch(r'[0-9a-f]{64}',h['X-Arena-Build'])
    assert h['X-Stand-Reel']=='1'
    assert request(port,'/arena-reel')[0]==404
    assert request(port,'/arena-reel',method='POST')[0]==404
    for filename in ('reel.js','reel-board.js','reel-library.js','reel-catalog.mjs','reel-programme.mjs','reel-fixtures.mjs'):
        status,h,body=request(port,'/'+filename)
        assert status==200 and h['Content-Type'].startswith('text/javascript')
        assert body==(assets/filename).read_bytes()
    status,h,body = request(port,'/')
    assert status==200 and h['Content-Type'].startswith('text/html')
    assert body==(assets/'index.html').read_bytes()
    for filename in ('welcome.mp4','arena.mp4','river.mp4'):
        movie = assets/'assets'/filename
        size = movie.stat().st_size
        for start in (0,size//2,size-1024):
            stop = start+1023
            status,h,body = request(port,'/assets/'+filename,{'Range':f'bytes={start}-{stop}'})
            assert status==206 and h['Content-Type']=='video/mp4'
            assert h['Content-Range']==f'bytes {start}-{stop}/{size}'
            with movie.open('rb') as stream:
                stream.seek(start)
                assert stream.read(1024)==body
    return (assets/'assets'/'arena.mp4').stat().st_size


def event(response,kind):
    for _ in range(100):
        line = response.readline(65536)
        if not line:
            break
        if line.strip()==b'event: '+kind.encode():
            return json.loads(response.readline(65536).removeprefix(b'data: '))
    raise AssertionError('未收到本机房间事件 '+kind)


def check_room(port):
    base = dict(scope='private:'+secrets.token_hex(4).upper(),capacity=6,theme='football',requireHost=1)
    owner = dict(base,session=secrets.token_hex(16),platform='stand',roomId='arena',hostKey=secrets.token_hex(16))
    guest = dict(base,session=secrets.token_hex(16))
    first, second = connection(port), connection(port)
    try:
        first.request('GET','/arena-room/events?'+urlencode(owner))
        primary = first.getresponse()
        leader = event(primary,'room')
        assert leader['hostId']==leader['selfId']
        second.request('GET','/arena-room/events?'+urlencode(guest))
        other = second.getresponse()
        viewer = event(other,'room')
        assert viewer['hostId']==leader['selfId'] and len(viewer['players'])==2
        action = dict(base,session=owner['session'],selfId=leader['selfId'],action='playback',
                      seq=1,paused='true',duration=22,time=8.5)
        assert request(port,'/arena-room/action?'+urlencode(action),method='POST')[0]==204
        assert event(other,'playback')['time']==8.5
        action.update(action='leave')
        assert request(port,'/arena-room/action?'+urlencode(action),method='POST')[0]==204
        assert event(other,'ended')=={}
    finally:
        first.close()
        second.close()


def check_browser(binary):
    from playwright.sync_api import sync_playwright
    errors=[]
    blocked=[]
    base = f'http://{HOST}:{PREFERRED}/'
    stream='document.querySelector("#screen video[data-film]")'
    play='#standTransport [data-transport=play]'
    sample=binary.parents[1]/'Resources/Service/dist/assets/arena.mp4'
    seated="()=>document.querySelector('#seatStatus').textContent==='C05 · 已入座'"
    def welcome(page):
        enter_stand(page)
        page.wait_for_function("""()=>{
          const v=document.querySelector('#screen video[data-lobby=true]')
          return v?.currentTime>.05 && !v.paused && v.currentSrc.endsWith('/assets/welcome.mp4')
        }""")
        assert page.is_visible('#landingOptions #heroToggle') and not page.is_visible('#heroAudio')
        assert not page.input_value('#tuneId').strip()
    def replay(page):
        page.wait_for_function("""()=>{
          const v=document.querySelector('#screen video[data-film=stand]:not([data-lobby=true])')
          return v?.readyState>=2 && v.currentSrc.endsWith('/assets/arena.mp4')
        }""")
        page.wait_for_selector('#standTransport:visible')
    def seek(page,seconds):
        if not page.evaluate('()=>'+stream+'.paused'):
            page.click(play)
        page.eval_on_selector('#seekFilm',"""(el,seconds)=>{
          el.value=seconds
          el.dispatchEvent(new Event('input',{bubbles:true}))
        }""",seconds)
        page.wait_for_function('t=>{const v='+stream+';return v.paused&&Math.abs(v.currentTime-t)<.05}',arg=seconds)
    def block(route):
        target=urlsplit(route.request.url)
        if target.scheme in ('blob','data','about'):
            return route.continue_()
        if target.scheme!='http' or target.hostname!=HOST or target.port!=port:
            blocked.append('blocked')
            return route.abort()
        return route.continue_()

    with sync_playwright() as api:
        browser=api.chromium.launch(channel='chrome',headless=True,args=[
            '--mute-audio','--no-proxy-server','--disable-background-networking',
            '--disable-component-update','--disable-sync',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        def tab(mobile, context=None):
            if context is None:
                context=browser.new_context(viewport={'width':390,'height':844} if mobile else {'width':1220,'height':800},
                    is_mobile=mobile,has_touch=mobile,service_workers='block',accept_downloads=False,locale='zh-CN')
                context.route('**/*',block)
                local_reel(context)
                context.route_web_socket('**/*',lambda ws:ws.close())
            page=context.new_page()
            page.on('pageerror',lambda error:errors.append(type(error).__name__))
            page.set_default_timeout(22000)
            return page
        def first_visit():
            host=tab(False)
            host.goto(base,wait_until='domcontentloaded')
            welcome(host)
            host.click('button[data-hall=football]')
            host.click('button[data-capacity="6"]')
            host.click('#pickStart')
            host.click('#seatMap button[data-seat=C05]')
            host.wait_for_function(seated)
            assert host.is_visible('#screen video[data-lobby=true]') and not host.is_visible('#standTransport')
            host.click('#sourceSwitch')
            host.click('#roomReplay')
            replay(host)
            assert host.evaluate(seated)
            movie=host.evaluate('()=>{const v='+stream+';return [v.videoWidth,v.videoHeight,v.duration]}')
            assert movie[0]>0 and movie[1]>0 and movie[2]>6
            seek(host,5)
            host.click('#saveMoment')
            host.click('#openMoments')
            assert '00:05' in host.inner_text('#momentList')
            host.click('#momentPanel [data-close]')
            host.set_input_files('#localFilm', sample)
            host.wait_for_function('()=>document.querySelector("#screen video[data-film=file]")?.readyState>=2')
            seek(host,8.5)
            host.click('#exitArena')
            context=host.context
            host.close()
            return context,movie

        def return_visit(context):
            host=tab(False,context)
            host.goto(base,wait_until='domcontentloaded')
            welcome(host)
            host.wait_for_selector('button[data-hall=football][aria-pressed=true]')
            host.wait_for_selector('button[data-capacity="6"][aria-pressed=true]')
            host.click('#sitStart')
            host.wait_for_function(seated)
            replay(host)
            host.click('#openMoments')
            assert '00:05' in host.inner_text('#momentList')
            host.click('#momentList button:first-child')
            host.wait_for_function('()=>{const v='+stream+';return !v.paused&&v.currentTime>=2.95&&v.currentTime<4}')
            # Sample the media clock in-page as the seek starts. With headed
            # playback it may have advanced by the time Python regains control.
            times=host.evaluate_handle("""()=>{
                const times=[];
                document.addEventListener('seeking',event=>{
                  if(event.target.matches?.('#screen video[data-film=file]'))
                    times.push(event.target.currentTime);
                },true);
                return times;
            }""")
            host.set_input_files('#localFilm', sample)
            host.wait_for_selector('#resumeFilm:visible')
            assert '00:08' in host.inner_text('#resumeFilm')
            host.wait_for_function('a=>a.length>0',arg=times)
            resumed=times.json_value()[0]
            times.dispose()
            assert abs(resumed-8.5)<.15, resumed
            host.wait_for_function('()=>{const v='+stream+';return !v.seeking&&v.readyState>=2&&v.currentTime>=8.45}')
            host.click('#exitArena')
            host.click('#friendsStart')
            host.click('#createFriends')
            host.wait_for_selector('#standCode:visible')
            link=host.input_value('#inviteLink')
            assert re.fullmatch(re.escape(base)+r'#join=[A-Z0-9]{4,16}',link)
            host.click('#readyWatch')
            replay(host)
            seek(host,5)
            observed=host.evaluate('()=>'+stream+'.currentTime')
            guest=tab(True)
            guest.goto(link,wait_until='domcontentloaded')
            guest.wait_for_function('t=>{const v='+stream+';return v?.paused&&Math.abs(v.currentTime-t)<0.1}',arg=observed)
            assert guest.locator('#seekFilm').is_disabled()
            assert guest.locator(play).is_disabled()
            host.click(play)
            guest.wait_for_function('t=>{const v='+stream+';return !v.paused&&v.currentTime>t+.15}',arg=observed)
            host.click('#exitArena')
            guest.wait_for_selector('#standProblem[open]')
            assert '结束' in guest.inner_text('#failureTitle')
            guest.context.close()
            context.close()
            return observed,resumed

        try:
            with launch(binary) as port:
                assert port==PREFERRED
                context,movie=first_visit()
            # Same isolated browser storage, new tab, fresh process. An origin
            # on a temporary port must not see the previous session's bookmark.
            with occupied(), launch(binary) as port:
                assert port!=PREFERRED
                other=tab(False,context)
                other.goto(f'http://{HOST}:{port}/',wait_until='domcontentloaded')
                welcome(other)
                other.click('#sitStart')
                replay(other)
                other.click('#openMoments')
                other.wait_for_selector('#momentPanel[open]')
                assert not other.locator('#momentList button').count()
                other.close()
            with launch(binary) as port:
                assert port==PREFERRED
                observed,position=return_visit(context)
            assert not errors,errors
            assert not blocked,'验收页尝试加载非本机资源，已拦截'
            return dict(movie=movie,paired=True,pausedAt=observed,resumed=True,ended=True,
                        restored=['football','6 seats','C05','00:05 bookmark'],localResume=round(position,3),
                        temporaryIsolated=True,
                        errors=len(errors),blocked=len(blocked))
        finally:
            browser.close()


def check(app,browser):
    app=app.absolute()
    binary=app/'Contents/MacOS/Stand'
    service=app/'Contents/Resources/Service'
    assert binary.is_file() and os.access(binary,os.X_OK)
    report={'signature':verify(app),'embeddedRuntime':node_runtime.check(app/'Contents')}
    from shutil import which
    external=which('node')
    if external:
        major=int(subprocess.check_output([external,'-p',"process.versions.node.split('.')[0]"],text=True))
        if major>=24 and not Path(external).samefile(app/'Contents/Helpers/node'):
            with launch(binary,external=external) as port:
                check_files(port,service/'dist')
            report['selectedExternalNode']=major
    missing=subprocess.run([binary,'--self-test'],env=dict(os.environ,STAND_NODE='/__stand_missing__/node'),
                           capture_output=True,timeout=18)
    assert missing.returncode==66 and json.loads(missing.stdout)=={'state':'noNode'}
    report['nodeMissing']=True
    with occupied(), launch(binary) as fallback:
        assert fallback!=PREFERRED
        check_files(fallback,service/'dist')
    report['occupiedFallback']=fallback
    report['ownerRequests']=0
    with launch(binary) as first:
        assert first==PREFERRED
        report['movieBytes']=check_files(first,service/'dist')
        check_room(first)
        report['room']=True
        with launch(binary,abrupt=True) as second:
            assert first!=second
            check_files(second,service/'dist')
        check_files(first,service/'dist')
        report['isolated']=report['parentLossCleanup']=True
    with launch(binary) as restarted:
        assert restarted==first
        check_files(restarted,service/'dist')
    report['localPorts']=[first,restarted]
    if browser:
        report['browser']=check_browser(binary)
    report['cleanStop']=True
    print(json.dumps(report,ensure_ascii=False,indent=2))


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('app',type=Path)
    cli.add_argument('--browser',action='store_true',help='Add isolated headless Chrome with Python Playwright')
    args=cli.parse_args()
    check(args.app,args.browser)
