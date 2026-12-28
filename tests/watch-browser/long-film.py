"""Run a real 90-minute timecode reel through resume, bookmarks and same-file sync.

    PLAYWRIGHT_CHANNEL=chrome python -B tests/watch-browser/long-film.py --output /tmp/long

Uses AVFoundation on macOS. Alternatively supply --movie /path/to/clock.mp4
made by LongFixture.swift. Passing --single /path/to/the/local.html additionally
checks the offline edition's local playback in a fresh browser context.
"""
import argparse
from tempfile import TemporaryDirectory
import contextlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import traceback
from urllib.parse import unquote

from playwright.sync_api import expect

sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[2]
PLAY='#standTransport [data-transport=play]'
SIZES=((320,680),(390,844),(568,320))
VALUE=4830
TARGET='1:20:30'
DURATION=5400

# The fixture has an independent binary timestamp in the rendered image.
VIDEO="""()=>{
 const v=document.querySelector('#screen video[data-film=file]');
 if(!v||v.readyState<2||v.seeking)return null;
 const c=document.createElement('canvas');c.width=320;c.height=180;
 const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(v,0,0);
 const line=g.getImageData(0,127,320,1).data;
 let code=0;
 for(let i=0;i<13;i++)if(line[(40+i*20)*4]>128)code+=2**i;
 return {time:v.currentTime,duration:v.duration,rate:v.playbackRate,
    paused:v.paused,stamp:code,width:v.videoWidth,height:v.videoHeight};
}"""

LAYOUT="""()=>{
 const $=id=>document.getElementById(id),box=e=>e.getBoundingClientRect();
 const bar=$('standTransport'),path=bar.querySelector('.film-path');
 const ready=$('copyReady'),timer=$('elapsedFilm'),current=$('filmCurrent'),total=$('filmTotal');
 const row=timer.parentElement,visible=e=>!!e.getClientRects().length;
 const overlap=(a,b)=>Math.min(
    Math.min(box(a).right,box(b).right)-Math.max(box(a).left,box(b).left),
    Math.min(box(a).bottom,box(b).bottom)-Math.max(box(a).top,box(b).top));
 const textSize=e=>{const s=document.createRange();s.selectNodeContents(e);return s.getBoundingClientRect().width};
 const issues=[];
 for(const e of [bar,path,row,ready,timer,current,total]){
   if(!visible(e))continue;
   const r=box(e);
   if(r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5)
     issues.push((e.id||e.className)+' viewport');
   if(e.scrollWidth-e.clientWidth>1)issues.push((e.id||e.className)+' scroll');
   if([ready,current,total].includes(e)){
     if(r.left<box(path).left-1||r.right>box(path).right+1)issues.push(e.id+' outside film path');
     if(textSize(e)>r.width+1)issues.push(e.id+' clipped');
   }
 }
 if(visible(ready)&&overlap(ready,timer)>.5)issues.push('copyReady × elapsedFilm');
 // The clock can be above or beside the range. Check both physical bounds
 // and hit testing near all four edges, for portrait and landscape layouts.
 const rail=$('seekFilm'),b=box(rail),railCenter=b.y+b.height/2;
 if(overlap(timer,rail)>.5)issues.push('timer × rail');
 if(visible(ready)&&overlap(ready,rail)>.5)issues.push('copyReady × rail');
 if(b.left<box(path).left-.5||b.right>box(path).right+.5)issues.push('rail outside film path');
 if(!rail.disabled){
   for(const t of [.1,.5,.9])for(const y of [b.top+2,railCenter,b.bottom-2]){
     const hit=document.elementFromPoint(b.x+b.width*t,y);
     if(hit!==rail)issues.push('rail covered by '+(hit?.id||hit?.tagName));
   }
 }
 if(!timer.disabled){
   const r=box(timer),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
   if(!timer.contains(hit))issues.push('timer covered by '+(hit?.id||hit?.tagName));
 }
 return {size:[innerWidth,innerHeight],elapsed:current.textContent,totalShown:visible(total),
   copyReady:visible(ready)?ready.textContent:null,pathWidth:box(path).width,
   currentWidth:box(current).width,totalWidth:box(total).width,readyWidth:box(ready).width,
   dragClearance:-overlap(timer,rail),timerTitle:timer.title,issues};
}"""


def fixture(out):
    exe=out/'clockmaker'
    movie=out/'StandClock90min.mp4'
    if movie.exists():
        return movie
    subprocess.run(['swiftc','-O','-module-cache-path',str(out/'module-cache'),
                    str(Path(__file__).with_name('LongFixture.swift')),'-o',str(exe)],check=True,timeout=120)
    subprocess.run([str(exe),str(movie)],check=True,timeout=90)
    return movie


def tap(page,s):
    if isinstance(s,str):
        s=page.locator(s)
    s.tap()


def pick(page,button):
    with page.expect_file_chooser() as event:
        tap(page,button)
    event.value.set_files(movie)


def actor(browser,base,profile=None):
    p=tab(browser,390,844,True,profile=profile)
    p.add_init_script("""(()=>{
      const deny=()=>Promise.reject(new DOMException('Disabled in test','NotAllowedError'));
      Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:deny,getDisplayMedia:deny}});
    })()""")
    def inspect(r):
        if r.method=='POST':
            payload=r.post_data_buffer or b''
            if movie.name in unquote(r.url) or movie.name.encode() in payload or len(payload)>20000:
                report['unexpected'].append('unexpected local file data in HTTP request')
    p.on('request',inspect)
    p.goto(base,wait_until='domcontentloaded')
    enter_stand(p)
    expect(p.locator('#localStart')).to_be_visible()
    return p


def wait_video(p,paused=None,position=None,rate=None,tolerance=.12,stamp=None):
    end=time.monotonic()+8
    while time.monotonic()<end:
        v=p.evaluate(VIDEO)
        if v and (paused is None or v['paused']==paused) and (
                position is None or abs(v['time']-position)<=tolerance) and (
                rate is None or v['rate']==rate) and (stamp is None or stamp==v['stamp']):
            assert abs(v['duration']-DURATION)<.01 and (v['width'],v['height'])==(320,180),v
            return v
        p.wait_for_timeout(70)
    raise AssertionError((v,paused,position,rate,stamp))


def photo(p,name):
    p.wait_for_timeout(120)
    p.screenshot(path=out/(name+'.png'))
    print(name,flush=True)


def seated(p):
    expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=15000)


def pause(p):
    if not wait_video(p)['paused']:
        tap(p,PLAY)
    return wait_video(p,True)


def seek_range(p,value):
    p.locator('#seekFilm').fill(str(value))
    return wait_video(p,True,value,stamp=value)


def tools(p,menu=False):
    if menu:
        tap(p,'#roomMenu')
        tap(p,'#filmMenu')
    else:
        tap(p,'#elapsedFilm')
    expect(p.locator('#filmTools')).to_be_visible()
    expect(p.locator('#filmEnd')).to_have_text('1:30:00')


def jump(p,tag,check_errors=False):
    tools(p)
    if check_errors:
        for bad in ('1:61:00','1:30:01'):
            p.fill('#seekTarget',bad)
            tap(p,'#jumpTarget')
            expect(p.locator('#seekTarget')).to_have_attribute('aria-invalid','true')
            expect(p.locator('#seekError')).to_be_visible()
        photo(p,tag+'-invalid')
    p.fill('#seekTarget',TARGET)
    tap(p,'#jumpTarget')
    expect(p.locator('#filmTools')).to_be_hidden()
    expect(p.locator('#filmCurrent')).to_have_text(TARGET)
    v=wait_video(p,True,VALUE,stamp=VALUE)
    report['video'][tag+'-jump']=v


def speed(p,tag):
    tools(p,menu=True)
    option=p.locator('#filmTools button[data-rate="1.5"]')
    tap(p,option)
    expect(option).to_have_attribute('aria-pressed','true')
    expect(p.locator('#speedValue')).to_have_text('1.5×')
    photo(p,tag+'-speed')
    tap(p,'#filmTools .stand-primary[data-close]')
    wait_video(p,True,VALUE,rate=1.5)
    expect(p.locator('#elapsedFilm')).to_have_attribute('data-length','long')


def sizes(p,tag,shared=False,guest=False):
    for w,h in SIZES:
        key=tag+'-'+str(w)
        p.set_viewport_size({'width':w,'height':h})
        photo(p,key)
        r=p.evaluate(LAYOUT)
        report['layouts'][key]=r
        assert r['elapsed']==TARGET and '1:30:00' in r['timerTitle'],r
        assert r['copyReady']==('2/2 就绪' if shared else None),r
        if r['issues']:
            report['unexpected'].append([key,r['issues']])
        if guest:
            expect(p.locator('#elapsedFilm')).to_be_disabled()
            expect(p.locator('#seekFilm')).to_be_disabled()
            continue
        tools(p)
        expect(p.locator('#filmAt')).to_have_text(TARGET)
        p.fill('#seekTarget',TARGET)
        photo(p,key+'-settings')
        dialog=p.locator('#filmTools')
        fit=dialog.evaluate('d=>[d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight]')
        r['settingsOverflowXY']=fit
        if fit[0]>1:
            report['unexpected'].append([key,'settings horizontal overflow'])
        tap(p,'#jumpTarget')
        expect(dialog).to_be_hidden()
        wait_video(p,True,VALUE,stamp=VALUE)
    p.set_viewport_size({'width':390,'height':844})


def progress(p):
    raw=p.evaluate("localStorage.getItem('stand.positions.v1')")
    return json.loads(raw or '[]')


def check_private(p):
    assert movie.name not in p.evaluate('JSON.stringify(localStorage)') and movie.name not in unquote(p.url)
    assert not p.problems and not p.blocked,(p.problems,p.blocked)


def local(p,tag):
    pick(p,'#localStart')
    seated(p)
    pause(p)
    report['video'][tag+'-range']=seek_range(p,3604)
    jump(p,tag,True)
    tap(p,'#saveMoment')
    tap(p,'#saveMoment')
    tap(p,'#openMoments')
    expect(p.locator('#momentList div')).to_have_count(1)
    expect(p.locator('#momentList')).to_contain_text(TARGET)
    photo(p,tag+'-bookmark')
    tap(p,'#momentPanel [data-close]')
    speed(p,tag)
    sizes(p,tag)
    resume=4608
    seek_range(p,resume)
    tap(p,'#exitArena')
    assert progress(p)[0][1:]==[resume,DURATION],progress(p)
    check_private(p)
    p.reload(wait_until='domcontentloaded')
    enter_stand(p)
    pick(p,'#localStart')
    expect(p.locator('#resumeFilm')).to_contain_text('1:16:48')
    v=pause(p)
    assert resume<=v['time']<resume+2 and v['stamp']==resume,v
    report['video'][tag+'-resume']=v
    photo(p,tag+'-resume')
    seated(p)
    tap(p,'#openMoments')
    expect(p.locator('#momentList')).to_contain_text(TARGET)
    tap(p,'#momentList div button:first-child')
    report['video'][tag+'-bookmarkStart']=wait_video(p,False,VALUE-2,tolerance=1.3,stamp=VALUE-2)
    pause(p)
    tap(p,'#exitArena')
    expect(p.locator('#home')).to_be_visible()
    check_private(p)


def same_file(host,guest):
    original=progress(host)
    tap(host,'#friendsStart')
    tap(host,'#createFriends')
    expect(host.locator('#standCode')).to_be_visible()
    code=host.locator('#standCode').inner_text()
    tap(host,'#readyWatch')
    tap(guest,'#friendsStart')
    guest.fill('#codeValue',code)
    tap(guest,'#codeEntry button')
    for page in (host,guest):
        seated(page)
    tap(host,'#sourceSwitch')
    tap(host,'#startCopy')
    pick(host,'#pickCopy')
    expect(host.locator('#copyReady')).to_have_text('1/2 就绪')
    expect(guest.locator('#chooseCopy')).to_be_visible()
    assert wait_video(host,True,0)['stamp']==0
    tap(guest,'#chooseCopy')
    expect(guest.locator('#copyFileInfo')).to_contain_text('1:30:00')
    pick(guest,'#pickCopy')
    for p in (host,guest):
        expect(p.locator('#copyReady')).to_have_text('2/2 就绪')
        assert wait_video(p,True,0)['stamp']==0
    seek_range(host,3604)
    report['video']['guest-range']=wait_video(guest,True,3604,stamp=3604)
    jump(host,'shared')
    report['video']['guest-jump']=wait_video(guest,True,VALUE,stamp=VALUE)
    speed(host,'shared')
    wait_video(guest,True,VALUE,1.5)
    sizes(host,'host',True)
    sizes(guest,'guest',True,True)
    tap(host,PLAY)
    wait_video(guest,False,rate=1.5)
    start=time.monotonic()
    early=wait_video(host,False,rate=1.5)
    host.wait_for_timeout(3500)
    late=wait_video(host,False,rate=1.5)
    observed=(late['time']-early['time'])/(time.monotonic()-start)
    assert 1.32<observed<1.68,observed
    report['observedRate']=round(observed,4)
    tap(host,PLAY)
    stopped=wait_video(host,True,rate=1.5)
    report['video']['host-paused']=stopped
    # At an arbitrary fractional pause the decoder can show either adjacent
    # frame of our two-second fixture. A deliberate exact seek must match.
    peer=wait_video(guest,True,stopped['time'],1.5)
    report['video']['guest-paused']=peer
    for v in (peer,stopped):
        assert abs(v['stamp']-v['time'])<=2.01,v
    jump(host,'shared-after-speed')
    report['video']['guest-after-speed']=wait_video(guest,True,VALUE,1.5,stamp=VALUE)
    assert progress(host)==original and not progress(guest)
    tap(host,'#exitArena')
    expect(guest.locator('#standProblem')).to_be_visible()
    tap(guest,'#chooseRoom')
    for page in (host,guest):
        check_private(page)


def main():
    global out,movie,report,tab,enter_stand
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--movie',type=Path)
    cli.add_argument('--output',type=Path,required=True)
    cli.add_argument('--single',type=Path)
    args=cli.parse_args()
    out=args.output.resolve()
    out.mkdir(exist_ok=True,parents=True)
    os.environ['STAND_ARTIFACTS']=str(out)
    os.environ.setdefault('STAND_ROOT',str(ROOT))
    from preview import driver,service,tab,enter_stand
    movie=args.movie.resolve() if args.movie else fixture(out)
    assert movie.is_file()
    report={'movieBytes':movie.stat().st_size,'video':{},'layouts':{},'unexpected':[]}
    pages=[]
    try:
        with service() as base,driver() as browser,TemporaryDirectory(prefix='stand-film-') as profile:
            try:
                host=actor(browser,base)
                pages.append(host)
                local(host,'public')
                guest=actor(browser,base)
                pages.append(guest)
                same_file(host,guest)
                for p in pages:
                    p.context.close()
                pages.clear()
                if args.single:
                    offline=actor(browser,args.single.resolve().as_uri(),profile)
                    pages.append(offline)
                    local(offline,'single')
                    offline.context.close()
                    pages.clear()
                assert not report['unexpected'],report['unexpected']
                report['ok']=True
            except Exception:
                for i,page in enumerate(pages):
                    with contextlib.suppress(Exception):
                        photo(page,'error-'+str(i))
                        print(page.evaluate('document.body.innerText.slice(-440)'),flush=True)
                        print(page.evaluate(VIDEO),flush=True)
                    with contextlib.suppress(Exception):page.context.close()
                raise
    except Exception:
        report.update(ok=False,error=traceback.format_exc())
        raise
    finally:
        (out/'long-film.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')


if __name__=='__main__':
    main()

