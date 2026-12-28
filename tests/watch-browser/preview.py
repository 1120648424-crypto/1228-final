from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlsplit
import json, os, sys, subprocess, contextlib,socket,runpy
local_server_args=runpy.run_path(str(Path(__file__).resolve().parents[2]/'tools/node-flags.py'))['local_server_args']
local_reel=runpy.run_path(str(Path(__file__).resolve().parents[1]/'viewer_offline.py'))['local_reel']
enter_stand=runpy.run_path(str(Path(__file__).resolve().parents[1]/'stand_entry.py'))['enter_stand']
ROOT=Path(os.environ.get('STAND_ROOT',Path(__file__).resolve().parents[2])).resolve()
TEMP=Path(os.environ.get('STAND_ARTIFACTS',ROOT/'build'/'browser')).resolve()
TEMP.mkdir(exist_ok=True,parents=True)
SINGLE=Path(os.environ.get('STAND_SINGLE',ROOT/'看台.html')).resolve()
def reserve():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0));return sock.getsockname()[1]
@contextlib.contextmanager
def service(root=ROOT):
    port=reserve()
    env={'PORT':str(port),'HOST':'127.0.0.1','PATH':os.environ['PATH'],'STAND_LOCAL':'1'}
    p=subprocess.Popen(local_server_args(env),cwd=root,env=env,text=True,stdout=subprocess.PIPE)
    try:
        line=p.stdout.readline().strip()
        assert str(port) in line,line
        yield 'http://127.0.0.1:'+str(port)+'/'
    finally:
        p.terminate()
        try:p.wait(5)
        except:p.kill();p.wait()
def options():
    return dict(headless=True,channel=os.environ.get('PLAYWRIGHT_CHANNEL','chrome') or None,
        args=['--mute-audio','--no-proxy-server','--disable-component-update','--disable-sync',
              '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])

@contextlib.contextmanager
def driver():
    with sync_playwright() as pw:
        b=pw.chromium.launch(**options())
        try:yield b
        finally:b.close()
def tab(b,w=1440,h=900,touch=False,dpr=1,*,profile=None,reopen=False):
    view=dict(viewport={'width':w,'height':h},is_mobile=touch,has_touch=touch,
              device_scale_factor=dpr,service_workers='block',locale='zh-CN',accept_downloads=True)
    # A single-file persistence test needs a real (temporary) profile. An
    # in-memory file: storage area can disappear when the renderer changes.
    if profile is not None:
        c=b.browser_type.launch_persistent_context(profile,**options(),**view)
    else:
        c=b.new_context(**view)
    c.route_web_socket('**/*',lambda ws:ws.close())
    if not reopen:local_reel(c)
    p=c.pages[0] if c.pages else c.new_page()
    p.problems=[]
    p.blocked=[]
    def route(r):
        u=urlsplit(r.request.url)
        if u.scheme in ('data','blob','file','about'):return r.continue_()
        if u.hostname!='127.0.0.1':
            p.blocked.append(u.hostname)
            return r.abort()
        return r.continue_()
    c.route('**/*',route)
    p.on('pageerror',lambda x:p.problems.append(str(x)))
    p.on('crash',lambda _:p.problems.append('crash'))
    p.on('console',lambda e:print('console',e.type,e.text[:160],flush=True) if e.type=='error' and not 'ERR_FAILED' in e.text else None)
    p.set_default_timeout(8000)
    return p
def snap(p,name,delay=450):
    p.wait_for_timeout(delay)
    path=TEMP/(name+'.png')
    path.parent.mkdir(parents=True,exist_ok=True)
    p.screenshot(path=path,timeout=15000)
    print('Photo',name,'problems',p.problems,'blocked',list(set(p.blocked))[:6],flush=True)
