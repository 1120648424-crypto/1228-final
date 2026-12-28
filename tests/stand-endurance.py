"""Real-time watch test with one host and two independent visitors.

PLAYWRIGHT_CHANNEL=chrome python -B tests/stand-endurance.py --output <folder>
For a short smoke pass add --seconds 40 --sample 5 --activity 15.
Each run uses only the repository's H.264 reel and localhost SSE. It creates
no real accounts, accepts no device permissions, and does not advance clocks.
"""
import argparse
import contextlib
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import runpy
import statistics
import subprocess
import sys
import time
import traceback
from urllib.parse import urlsplit

from playwright.sync_api import expect

ROOT=Path(__file__).resolve().parents[1]
enter_stand=runpy.run_path(str(ROOT/'tests'/'stand_entry.py'))['enter_stand']
local_server_args=runpy.run_path(str(ROOT/'tools/node-flags.py'))['local_server_args']
sys.dont_write_bytecode=True
sys.path.insert(0,str(ROOT/'tests'/'watch-browser'))

# Observe real media time. Loop-boundary seeks are normal for a short movie.
# Counting timeupdate, rather than requesting frames, keeps the probe idle.
START="""()=>{
 const video=document.querySelector('#screen video[data-film=stand]');
 const start=performance.now();
 const q=video.getVideoPlaybackQuality();
 const stats=window.enduranceRun={video,start,first:video.currentTime,last:video.currentTime,
   lastTick:start,loops:0,ticks:0,maxGap:0,backJumps:0,events:{},
   frames:q.totalVideoFrames,dropped:q.droppedVideoFrames};
 video.addEventListener('timeupdate',()=>{
   const now=performance.now(),time=video.currentTime;
   if(stats.last-time>video.duration*.55)stats.loops++;
   if(time-stats.last>video.duration*.55)stats.backJumps++;
   stats.maxGap=Math.max(stats.maxGap,now-stats.lastTick);
   stats.lastTick=now;stats.last=time;stats.ticks++;
 });
 for(const event of ['pause','playing','waiting','seeking','stalled','emptied','error','abort','ended']){
   video.addEventListener(event,()=>stats.events[event]=(stats.events[event]||0)+1);
 }
}"""

READ="""()=>{
 const s=window.enduranceRun,v=s.video,now=performance.now(),q=v.getVideoPlaybackQuality();
 const r=v.getBoundingClientRect();
 const el=id=>document.getElementById(id);
 return {
   duration:v.duration,time:v.currentTime,elapsed:(now-s.start)/1000,loops:s.loops,
   mediaSeconds:(s.loops-s.backJumps)*v.duration+s.last-s.first,
   timeUpdates:s.ticks,backJumps:s.backJumps,maxTimeupdateGapMs:Math.round(s.maxGap),
   ageMs:Math.round(now-s.lastTick),frames:q.totalVideoFrames-s.frames,
   dropped:q.droppedVideoFrames-s.dropped,events:{...s.events},
   videoWidth:v.videoWidth,videoHeight:v.videoHeight,rate:v.playbackRate,paused:v.paused,
   visible:!document.hidden && r.width>2 && r.height>2 && r.bottom>0 && r.right>0 &&
     r.left<innerWidth && r.top<innerHeight && getComputedStyle(v).visibility==='visible',
   attached:v.isConnected && v===document.querySelector('#screen video'),
   seat:el('seatStatus').textContent.slice(0,3),presence:el('presence').textContent,
   videoNodes:document.querySelectorAll('video').length,canvases:document.querySelectorAll('canvas').length,
   hardware:window.hardwareRequests,contextLosses:window.contextLosses
 };
}"""

SAFE="""(()=>{
 window.hardwareRequests=window.contextLosses=0;
 const deny=async()=>{window.hardwareRequests++;throw new DOMException('No device','NotAllowedError')};
 Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:deny,getDisplayMedia:deny}});
 window.RTCPeerConnection=class {constructor(){window.hardwareRequests++;throw Error('Disabled in test')}};
 document.addEventListener('webglcontextlost',()=>window.contextLosses++,true);
})()"""


@contextlib.contextmanager
def service():
    env={'HOST':'127.0.0.1','PORT':'0','STAND_LOCAL':'1','PATH':os.environ['PATH']}
    with subprocess.Popen(local_server_args(env),
                          cwd=os.environ.get('STAND_ROOT',ROOT),env=env,stdout=subprocess.PIPE,text=True) as child:
        try:
            port=int(child.stdout.readline().split()[-1])
            assert 0<port<65536
            yield 'http://127.0.0.1:'+str(port)+'/',child.pid
        finally:
            child.terminate()
            try:
                child.wait(5)
            except subprocess.TimeoutExpired:
                child.kill()


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def own_memory(cdp,pid):
    """Best-effort RSS from test child PIDs only. Shared mappings can be counted twice."""
    items=cdp.send('SystemInfo.getProcessInfo')['processInfo']
    ids={int(p['id']):p['type'] for p in items if p['id']>0}
    ids[pid]='local-service'
    try:
        raw=subprocess.run(['ps','-p',','.join(map(str,ids)),'-o','pid=,rss='],
            text=True,timeout=4,capture_output=True,check=False)
        result={}
        for line in raw.stdout.splitlines():
            number,kb=map(int,line.split())
            kind=ids[number]
            result[kind]=round(result.get(kind,0)+kb/1024,2)
        return result
    except (OSError,subprocess.TimeoutExpired):
        return {}


def act(page,selector):
    obj=page.locator(selector) if isinstance(selector,str) else selector
    if page.touch:
        obj.tap()
    else:
        obj.click()


def setup(tab,browser,base,role,w,h):
    page=tab(browser,w,h,touch=w<500)
    page.touch=w<500
    page.role=role
    page.add_init_script(SAFE)
    page.net={'streams':0,'closed':0,'room':0,'pulse':0,'playback':0,'httpErrors':[]}
    page.session=dev=page.context.new_cdp_session(page)
    dev.send('Network.enable',{'maxTotalBufferSize':524288,'maxResourceBufferSize':262144})
    ids=set()

    def start(event):
        path=urlsplit(event['request']['url']).path
        if path=='/arena-room/events':
            page.net['streams']+=1
            ids.add(event['requestId'])

    def sse(event):
        if event['requestId'] not in ids:
            return
        key=event['eventName']
        if key in ('room','pulse','playback'):
            page.net[key]+=1

    def end(event):
        request=event['requestId']
        if request in ids:
            page.net['closed']+=1
            ids.remove(request)

    def response(r):
        if r.status>=400:
            page.net['httpErrors'].append([urlsplit(r.url).path,r.status])

    dev.on('Network.requestWillBeSent',start)
    dev.on('Network.eventSourceMessageReceived',sse)
    dev.on('Network.loadingFinished',end)
    dev.on('Network.loadingFailed',end)
    page.on('response',response)
    page.goto(base,wait_until='domcontentloaded')
    enter_stand(page)
    act(page,'button[data-hall=football]')
    act(page,'[data-capacity="16"]')
    return page


def seat(page,label=None):
    expect(page.locator('#seatStatus')).to_contain_text(
        (label+' · ' if label else '')+'已入座',timeout=16000)
    return page.locator('#seatStatus').text_content()[:3]


def join(pages):
    host=pages[0]
    for page in pages:
        act(page,'#friendsStart')
        if page==host:
            act(host,'#createFriends')
            expect(host.locator('#standCode')).to_be_visible()
            code=host.locator('#standCode').inner_text()
            act(host,'#readyWatch')
        else:
            page.fill('#codeValue',code)
            act(page,'#codeEntry button')
        seat(page)
    for page in pages:
        expect(page.locator('#presence')).to_have_text('3 / 16 人')
        page.wait_for_function("""()=>{
          const v=document.querySelector('#screen video[data-film=stand]');
          return v && v.videoWidth===1280 && v.currentTime>0.05 && !v.paused && v.readyState>=2;
        }""")
    host.bring_to_front()
    assert len({seat(page) for page in pages})==3


def cycle(pages,n,out):
    host=pages[0]
    actor=pages[1+n%2]
    choice=('B06','C06') if actor==pages[1] else ('B03','C03')
    dest=choice[(n//2)%2]
    assert dest not in {seat(page) for page in pages}
    actor.keyboard.press('k')
    act(actor,'#seatMap [data-seat="'+dest+'"]')
    seat(actor,dest)
    act(actor,'#roomMenu')
    act(actor,'#roomSocial')
    act(actor,actor.locator('#spectatorList button').first)
    act(actor,actor.locator('#spectatorList').get_by_role('button',name='击掌',exact=True))
    expect(host.locator('#fanToast')).to_contain_text('击掌')
    reply={}
    if n==0:
        # Returns appear after the handshake animation. Check the real, lit
        # view before dimming the toolbar or moving the reply into a panel.
        expect(host.locator('#gestureReply')).to_be_visible()
        clearance=host.evaluate("""()=>{
            const box=id=>document.getElementById(id).getBoundingClientRect();
            return box('standTransport').top-box('gestureReply').bottom;
        }""")
        host.screenshot(path=out/'high-five.png')
        assert clearance>=0,'return action covers the film controls'
        act(host,'#gestureReply')
        expect(host.locator('#gestureReply')).to_be_hidden()
        reply={'replyClearancePx':clearance}
    host.keyboard.press('l')
    expect(host.locator('#dimStand')).to_have_attribute('aria-pressed','true')
    expect(host.locator('#wakeStand')).to_be_visible(timeout=8500)
    if n==0:
        expect(host.locator('#standTransport')).to_have_css('opacity','0')
        expect(host.locator('#standMessage')).to_be_hidden()
        expect(host.locator('#fanToast')).to_be_hidden()
        host.screenshot(path=out/'dim.png')
    host.mouse.move(160+n%100,145)
    expect(host.locator('#wakeStand')).to_be_hidden()
    host.keyboard.press('Escape')
    expect(host.locator('#dimStand')).to_have_attribute('aria-pressed','false')
    act(actor,'#watchNow')
    expect(actor.locator('#watchBar')).to_be_visible()
    act(actor,'#watchBack')
    seat(actor,dest)
    return {'actor':actor.role,'seat':dest,'highFive':True,'dimAndWake':True,'focusAndBack':True,**reply}


def sample(page,collect):
    dev=page.session
    if collect:
        dev.send('HeapProfiler.collectGarbage')
    info=page.evaluate(READ)
    heap=dev.send('Runtime.getHeapUsage')
    usage={k:round(v/1048576,2) for k,v in heap.items()}
    info.update(heapMiB=usage,dom=dev.send('Memory.getDOMCounters'),network=dict(page.net))
    return info


def summarize(rows):
    data={}
    for name in rows[0]['pages']:
        samples=[x['pages'][name] for x in rows]
        checkpoints=[x['pages'][name] for x in rows if x['collected']]
        last=samples[-1]
        def limits(measure):
            values=list(map(measure,checkpoints))
            return {'first':values[0],'last':values[-1],'peak':max(values),'delta':round(values[-1]-values[0],2)}
        data[name]={
            'elapsed':round(last['elapsed'],3),'mediaSeconds':round(last['mediaSeconds'],3),
            'loops':last['loops'],'frames':last['frames'],'dropped':last['dropped'],
            'displayedFrames':last['frames']-last['dropped'],
            'dropPercent':round(last['dropped']*100/max(1,last['frames']),3),
            'visibleRate':round((last['frames']-last['dropped'])/max(.01,last['elapsed']),3),
            'visibleSamples':sum(s['visible'] for s in samples),'samples':len(samples),
            'maxGapMs':last['maxTimeupdateGapMs'],'events':last['events'],
            'network':last['network'],'seats':sorted({s['seat'] for s in samples}),
            'heapMiBAfterGC':limits(lambda s:s['heapMiB']['usedSize']),
            'nodesAfterGC':limits(lambda s:s['dom']['nodes']),
            'listenersAfterGC':limits(lambda s:s['dom']['jsEventListeners']),
            'heapMiBPeak':max(s['heapMiB']['usedSize'] for s in samples),
            'contextLosses':last['contextLosses'],
        }
    return data


def trends(rows):
    # Raw clocks are read successively. Subtract each client's sampling time
    # and use the short way across the looping 22-second cut.
    drifts=[]
    for row in rows:
        frames=list(row['pages'].values())
        duration=frames[0]['duration']
        phases=[s['time']-s['elapsed'] for s in frames]
        drifts.extend(abs((p-phases[0]+duration/2)%duration-duration/2) for p in phases[1:])
    result={}
    for kind in rows[0]['rssMiB']:
        values=[r['rssMiB'][kind] for r in rows if kind in r['rssMiB']]
        size=max(1,len(values)//5)
        result[kind]={'firstFifthMedian':statistics.median(values[:size]),
                      'lastFifthMedian':statistics.median(values[-size:]),'peak':max(values)}
    return {'rssMiB':result,'maxClockDifferenceMs':round(max(drifts)*1000),
            'medianClockDifferenceMs':round(statistics.median(drifts)*1000)}


def leave(pages,browser):
    host,visitor,remaining=pages
    act(visitor,'#exitArena')
    expect(host.locator('#presence')).to_have_text('2 / 16 人')
    act(host,'#exitArena')
    expect(remaining.locator('#standProblem')).to_be_visible()
    act(remaining,'#chooseRoom')
    result={}
    for p in pages:
        expect(p.locator('#home')).to_be_visible()
        p.wait_for_function("()=>document.querySelector('#screen video[data-film=stand]')?.videoWidth>0")
        p.wait_for_timeout(100)
        result[p.role]={'network':dict(p.net),'oldRoomFrames':p.locator('#screen iframe').count(),
          'errors':p.problems,'blocked':p.blocked,'oldVideoRemoved':p.evaluate('!enduranceRun.video.isConnected')}
    for p in pages:
        p.context.close()
    result['activeContexts']=len(browser.contexts)
    return result


def watch(options,browser,tab,base,pid,report):
    out=options.output
    cdp=browser.new_browser_cdp_session()
    pages=[setup(tab,browser,base,*s) for s in [('host',1060,670),('touch',390,772),('guest',790,550)]]
    report.update(start=stamp(),browser=browser.version,seconds=options.seconds,actions=[],samples=0)
    rows=[]
    try:
        join(pages)
        pages[0].screenshot(path=out/'start.png')
        for page in pages:
            page.evaluate(START)
        origin=time.monotonic()
        next_sample=next_gc=0
        next_activity=3
        report['playbackStart']=stamp()
        with (out/'samples.jsonl').open('w',encoding='utf-8') as journal:
            while True:
                elapsed=time.monotonic()-origin
                final=elapsed>=options.seconds
                if final or elapsed>=next_sample:
                    collect=final or elapsed>=next_gc
                    row={'elapsed':round(elapsed,3),'collected':collect,
                         'pages':{p.role:sample(p,collect) for p in pages},
                         'rssMiB':own_memory(cdp,pid)}
                    rows.append(row)
                    journal.write(json.dumps(row,ensure_ascii=False)+'\n')
                    journal.flush()
                    if collect:
                        next_gc=elapsed+min(300,max(12,options.seconds//6))-.5
                    next_sample+=options.sample
                    report['samples']=len(rows)
                    if collect or len(rows)%4==0:
                        print(stamp(),round(elapsed),'s',[(k,v['loops'],v['frames'],v['heapMiB']['usedSize'],
                          v['network']['pulse']) for k,v in row['pages'].items()],flush=True)
                    for name,status in row['pages'].items():
                        assert status['attached'] and status['rate']==1 and not status['paused'],(name,status)
                        assert status['ageMs']<8000 and not status['contextLosses'],(name,status)
                        assert not status['hardware'] and status['presence']=='3 / 16 人',(name,status)
                        assert not status['events'].get('error') and not status['network']['httpErrors'],(name,status)
                    assert any(v['visible'] for v in row['pages'].values()),row
                    if final:
                        break
                if elapsed>=next_activity and options.seconds-elapsed>8:
                    event=cycle(pages,len(report['actions']),out)
                    event.update(elapsed=round(elapsed,2))
                    report['actions'].append(event)
                    print('interaction',event,flush=True)
                    next_activity+=options.activity
                    continue
                wake=min(next_sample,options.seconds)
                if next_activity<options.seconds-8:
                    wake=min(wake,next_activity)
                pages[0].wait_for_timeout(max(10,(wake-(time.monotonic()-origin))*1000))
        report['wallSeconds']=round(time.monotonic()-origin,3)
        report['playbackEnd']=stamp()
        report['summary']=summarize(rows)
        report['measurements']=trends(rows)
        pages[0].screenshot(path=out/'end.png')
        report['release']=leave(pages,browser)
        pages=[]
        for name,s in report['summary'].items():
            assert s['mediaSeconds']>=.96*s['elapsed'] and s['frames']>=10*s['elapsed'],(name,s)
            assert s['loops']>=math.floor(options.seconds/rows[0]['pages'][name]['duration'])-1
            net=report['release'][name]['network']
            assert report['release'][name]['oldVideoRemoved']
            assert net['streams']==net['closed']==1,net
            assert net['pulse']>=max(1,options.seconds//15-1) and net['playback']>0,net
            assert not report['release'][name]['errors'] and not report['release'][name]['blocked']
        assert report['release']['activeContexts']==0 and report['actions']
    except Exception:
        for page in pages:
            with contextlib.suppress(Exception):
                page.screenshot(path=out/(page.role+'-failure.png'))
        raise
    finally:
        if rows and not report.get('summary'):
            report['summary']=summarize(rows)
        for p in pages:
            with contextlib.suppress(Exception):
                p.context.close()


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--output',required=True,type=Path)
    cli.add_argument('--seconds',type=int,default=1800)
    cli.add_argument('--sample',type=int,default=15)
    cli.add_argument('--activity',type=int,default=150)
    options=cli.parse_args()
    if options.seconds<30 or options.sample<2 or options.activity<12:
        cli.error('Use --seconds >= 30, --sample >= 2 and --activity >= 12')
    options.output.mkdir(parents=True,exist_ok=True)
    os.environ['STAND_ARTIFACTS']=str(options.output)
    os.environ.setdefault('STAND_ROOT',str(ROOT))
    from preview import driver,tab
    report={}
    try:
        with service() as (base,pid),driver() as browser:
            watch(options,browser,tab,base,pid,report)
        report['ok']=True
    except Exception:
        report.update(ok=False,error=traceback.format_exc())
        raise
    finally:
        report['end']=stamp()
        (options.output/'stand-endurance.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')


if __name__=='__main__':
    main()

