"""Lobby reel integration in isolated Chrome. All off-site requests stop here.

Run with the same STAND_ROOT, STAND_SINGLE and STAND_ARTIFACTS as preview.py.
The actual lobby film decodes locally. Only the third-party player document and
the fixture providers are simulated. These checks never need a platform login.
"""
from datetime import datetime, timezone, timedelta
import base64
import json
import re
import time
from urllib.parse import urlsplit, parse_qs

from playwright.sync_api import expect
from preview import TEMP, SINGLE, service, driver, enter_stand

PLAYER='player.bilibili.com'
PREVIEW='BV13wQwBHETi'
CORS={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
BILIBILI='https://player.bilibili.com/player.html'
NETWORK=('sportscore.com','prod.comp.smoba.qq.com',PLAYER)

def utc(ts):
    return datetime.fromtimestamp(ts/1000,tz=timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')

def china(ts):
    zone=timezone(timedelta(hours=8))
    return datetime.fromtimestamp(ts/1000,tz=zone).strftime('%Y-%m-%d %H:%M:%S')

def answer(route,body):
    return route.fulfill(status=200,content_type='application/json',headers=CORS,
                         body=json.dumps(body,ensure_ascii=False))

class Providers:
    def __init__(self,variant):
        self.variant=variant
        self.calls=[]
        self.blocked=[]
        self.clock=int(time.time())*1000
        self.broken=False
        self.advertise=True
        self.rounds=0
        self.games=[
            dict(id='premier-1',league='英超',left='曼联',right='诺丁汉森林',
                 sport='football',source='SportScore',ts=self.clock+120000),
            dict(id='nba-1',league='NBA',left='火箭',right='雷霆',
                 sport='basketball',source='SportScore',ts=self.clock+3600000),
            dict(id='esports-123',league='KPL春季赛',left='重庆狼队',right='苏州KSG',
                 sport='esports',source='腾讯电竞',ts=self.clock+7200000),
        ]

    def matches(self,args):
        sport,date=args['sport'][0],args['date'][0]
        names=('Houston Rockets','Oklahoma City Thunder') if sport=='basketball' else ('Manchester United','Nottingham Forest')
        stamp=utc(next(g['ts'] for g in self.games if g['sport']==sport))
        row=dict(competition_slug=args['competition'][0],status='upcoming',status_text='Not started',
                 home=names[0],away=names[1],home_slug=names[0].lower().replace(' ','-'),
                 away_slug=names[1].lower().replace(' ','-'),time=stamp)
        rows=[row,dict(row,away='Cancelled game',status='cancelled')] if stamp[:10]==date else []
        return dict(sport=sport,date=date,matches=rows)

    def route(self,r):
        req=r.request
        url=urlsplit(req.url)
        host=url.hostname
        args=parse_qs(url.query)
        if url.scheme in ('blob','file','data','about'):return r.continue_()
        if host=='127.0.0.1':
            if url.path!='/arena-reel':return r.continue_()
            self.rounds+=1
            self.calls.append('calendar')
            assert self.variant=='web' and req.method=='POST' and req.headers.get('x-stand-reel')=='1'
            assert not url.query and not req.post_data
            clips=[dict(bvid=PREVIEW,gameId='esports-123',title='重庆狼队对苏州KSG赛前预告',
                        author='哔哩哔哩王者荣耀赛事',seconds=203,published=self.clock-90000)] if self.advertise else []
            games=self.games+[dict(self.games[0],id='cancelled',cancelled=True,left='取消'),
                              dict(self.games[0],id='started',ts=self.clock-1,left='已开赛')]
            return answer(r,dict(asOf=self.clock,games=games,clips=clips,unavailable=[]))
        if url.scheme!='https' or host not in NETWORK:
            self.blocked.append((host,req.resource_type))
            return r.abort()
        if host!=PLAYER:
            assert self.variant=='single' and req.method=='GET'
            self.calls.append('calendar')
            assert not any(x in req.headers for x in ('cookie','authorization','referer'))
            if host=='sportscore.com' and url.path=='/api/v1/fixtures/':
                return answer(r,self.matches(args))
            if host=='prod.comp.smoba.qq.com' and url.path=='/leaguesite/leagues/open':
                self.rounds+=1
                return answer(r,dict(code=200,results=[dict(league_id=1234,league_type_name='kpl',
                    league_name='KPL春季赛',status=1,start_time=china(self.clock-86400000),end_time=china(self.clock+86400000))]))
            assert host=='prod.comp.smoba.qq.com' and url.path=='/leaguesite/matches/open' and args=={'league_id':['1234']}
            return answer(r,dict(code=200,results=[dict(league_id=1234,status=0,match_id=123,
                start_time=china(self.games[-1]['ts']),camp1=dict(team_name='重庆狼队'),camp2=dict(team_name='苏州KSG'))]))
        assert url.path=='/player.html' and re.fullmatch(r'BV[0-9A-Za-z]{10}',args['bvid'][0])
        assert args['autoplay']==['1']
        if 'muted' in args:
            assert args['muted']==['1'] and args['danmaku']==['0'] and int(args['t'][0])>=0
            assert not any(x in req.headers for x in ('cookie','authorization','referer'))
            self.calls.append(req.method+' '+args['bvid'][0])
            if req.method=='HEAD':
                return r.fulfill(status=503 if self.broken else 200,headers=CORS,content_type='text/html')
        else:
            assert req.method=='GET' and len(args)==2
            self.calls.append('room '+args['bvid'][0])
        return r.fulfill(status=200,content_type='text/html',headers=CORS,
             body='<!doctype html><body style="background:#235;color:#fff"><p id="signal">test player</p>')

def wait_phase(p,kind):
    p.wait_for_function("kind=>document.querySelector('#screen video')?.dataset.reelPhase===kind",arg=kind,timeout=16500)

def active_base(p):
    p.wait_for_function("""()=>{const v=document.querySelector('#screen video');
        return v?.readyState>=2 && !v.paused && v.muted && v.currentTime>.05;}""",timeout=14000)

def player(p):
    wait_phase(p,'film')
    frame=p.locator('#screen iframe.on-air')
    expect(frame).to_have_count(1)
    expect(p.locator('#screen video')).to_have_js_property('paused',True)
    expect(p.frame_locator('#screen iframe.on-air').locator('#signal')).to_be_visible()
    return parse_qs(urlsplit(frame.get_attribute('src')).query)

def open_menu(p):
    p.locator('#reelOpen').click()
    expect(p.locator('#reelLibrary')).to_be_visible()
    assert p.locator('#reelLibrary').evaluate("d=>d.scrollWidth<=d.clientWidth+1&&d.offsetWidth<=innerWidth")

def mode(p,value):
    item=p.locator('#reelLibrary [data-reel-mode="'+value+'"]')
    item.click()
    expect(item).to_have_attribute('aria-pressed','true')

def close_menu(p):
    p.locator('#reelDone').click()
    expect(p.locator('#reelLibrary')).to_be_hidden()

def step_clock(p,seconds):
    p.evaluate('s=>{window.testShift+=s*1000}',seconds)

def lobby(p):
    expect(p.locator('#home')).to_be_visible()
    expect(p.locator('#tuneWatch')).to_be_visible()
    active_base(p)
    expect(p.locator('#screen video')).to_have_js_property('videoWidth',1920)
    expect(p.locator('#screen video')).to_have_js_property('videoHeight',1080)

def read_matchup(p,variant):
    # Check the composited pixels. The CSSOM can report both names fully
    # visible even when a mobile compositor omits the inner animation layer.
    start=time.monotonic()
    counts=[]
    for ms in (420,610,745,1180):
        remaining=ms-(time.monotonic()-start)*1000
        if remaining>0:p.wait_for_timeout(remaining)
        rect=p.locator('.rt-versus').bounding_box()
        assert rect and min(rect.values())>0,rect
        shot=p.screenshot(clip=rect,scale='css',type='png')
        number=p.evaluate("""async encoded=>{
          const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0))
          const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}))
          const {width:w,height:h}=image
          const context=new OffscreenCanvas(w,h).getContext('2d')
          context.drawImage(image,0,0);image.close()
          const d=context.getImageData(0,0,w,h).data, n=[0,0]
          for(let i=0;i<d.length;i+=4){
            const x=(i/4%w)/w
            if((x<.42||x>.58)&&d[i]>190&&d[i+1]>190&&d[i+2]>190)n[x>.5?1:0]++
          }
          return n
        }""",base64.b64encode(shot).decode('ascii'))
        (TEMP/f'{variant}-teams-{ms}.png').write_bytes(shot)
        assert min(number)>5,(ms,number,rect)
        counts.append(number)
    return counts

def check_game(p,providers,report):
    lobby(p)
    wait_phase(p,'preview')
    expect(p.locator('#reelCredit')).to_be_visible()
    expect(p.locator('#reelCredit')).to_have_attribute('href','https://sportscore.com/')
    expect(p.locator('.rt-versus b')).to_have_text(['曼联','诺丁汉森林'])
    report['visibleTeamPixels']=read_matchup(p,providers.variant)
    timer=p.locator('.rt-time em')
    start=timer.inner_text()
    expect(timer).not_to_have_text(start,timeout=2600)
    assert timer.inner_text()<start
    report['clock']=True
    p.locator('#heroToggle').click()
    expect(p.locator('.rt-game')).to_have_count(0)
    expect(p.locator('#reelCredit')).to_be_hidden()
    expect(p.locator('#reelNow')).to_have_text('赛前预告')
    p.locator('#heroToggle').click()
    expect(p.locator('#reelCredit')).to_be_visible()
    expect(p.locator('#reelNow')).to_contain_text('曼联')
    open_menu(p)
    expect(p.locator('#reelSchedule')).to_be_visible()
    expect(p.locator('#reelGames button')).to_have_count(3)
    expect(p.locator('#reelProvider')).to_be_visible()
    expect(p.locator('#reelGames b')).to_have_text(['曼联 对 诺丁汉森林','火箭 对 雷霆','重庆狼队 对 苏州KSG'])
    # Kickoff inside a visible preview, with the drawer still open.
    step_clock(p,130)
    expect(p.locator('#reelGames button')).to_have_count(2,timeout=3000)
    expect(p.locator('.reel-trailer')).to_have_count(0)
    expect(p.locator('#reelCredit')).to_be_hidden()
    report['removeAtKickoff']=True
    if providers.variant=='web':
        kpl=p.locator('#reelGames button[data-id="esports-123"]')
        expect(kpl).to_contain_text('官方预告')
        kpl.click()
        wait_phase(p,'preview')
        expect(p.locator('.rt-label')).to_contain_text('官方预告即将播放')
        expect(p.locator('#reelCredit')).to_be_hidden()
        assert player(p)['bvid']==[PREVIEW]
        expect(p.locator('#reelNow')).to_contain_text('官方预告')
        open_menu(p)
        p.locator('#reelUpcoming').click()
        providers.advertise=False
        p.locator('#reelUpdate').click()
        expect(kpl).to_contain_text('看台预告')
        expect(p.locator('#screen iframe.on-air')).to_have_count(0)
        assert providers.rounds==2
        report['trailerAndWithdrawal']=True
    else:
        expect(p.locator('#reelGames button span')).to_have_text(['看台预告','看台预告'])
        assert providers.rounds==1
    p.locator('#reelLineup').click()
    expect(p.locator('#reelOnline')).to_be_visible()
    expect(p.locator('#reelList>div')).to_have_count(15)
    rows=p.locator('#reelList>div').evaluate_all("""rows=>rows.map(r=>({
        id:r.dataset.bvid,category:r.querySelector('b').innerText,link:r.querySelector('a').href}))""")
    assert len(set(x['id'] for x in rows))==15
    assert all(x['link']=='https://www.bilibili.com/video/'+x['id']+'/' for x in rows)
    report['programmes']=len(rows)
    assert [x['category'] for x in rows]==['电竞','NBA','足球']*5
    for name,category in [('esports','电竞'),('football','足球'),('basketball','NBA')]:
        mode(p,name)
        expect(p.locator('#reelList b')).to_have_text([category]*5)
    p.locator('#reelTrailer').click()
    expect(p.locator('#reelTrailer')).to_have_attribute('aria-checked','false')
    expect(p.locator('#reelUpcoming')).to_be_hidden()
    p.locator('#reelList>div').first.locator('button').first.click()
    first=player(p)
    assert first['bvid']==[rows[1]['id']]
    p.wait_for_timeout(1120)
    p.locator('#heroToggle').click()
    expect(p.locator('#screen iframe')).to_have_count(0)
    expect(p.locator('#heroToggle')).to_have_attribute('aria-label','播放')
    expect(p.locator('#screen video')).to_have_js_property('paused',True)
    p.locator('#heroToggle').click()
    resumed=player(p)
    assert resumed['bvid']==first['bvid'] and int(resumed['t'][0])>int(first['t'][0])
    report['resume']=True
    return rows

def check_auto_retry(p,providers,rows,report):
    # Restart the standard sequence. The first transfer fails under the
    # automatic slate while the match clock and local film still run.
    p.locator('#heroToggle').click()
    open_menu(p)
    mode(p,'auto')
    providers.broken=True
    count=len(providers.calls)
    p.locator('#reelTrailer').click()
    close_menu(p)
    wait_phase(p,'preview')
    active_base(p)
    first=rows[0]['id']
    for _ in range(24):
        if 'HEAD '+first in providers.calls[count:]:break
        p.wait_for_timeout(125)
    assert providers.calls[count:].count('HEAD '+first)==1
    p.wait_for_timeout(300)
    providers.broken=False
    assert player(p)['bvid']==[first]
    attempts=[v for v in providers.calls[count:] if v.startswith(('HEAD ','GET '))]
    assert attempts==['HEAD '+first,'HEAD '+first,'GET '+first],attempts
    report['retryAfterOutage']=True

def check_seat(p,providers,rows,report):
    mobile=providers.variant=='single'
    if mobile:
        open_menu(p)
        p.locator('#reelSkip').click()
    else:
        p.locator('#reelNext').click()
    assert player(p)['bvid']==[rows[4]['id']]
    # The archive link goes to the complete official title, starting at zero.
    open_menu(p)
    p.locator('#reelList>div').nth(2).locator('button').last.click()
    expect(p.locator('#home')).to_be_hidden()
    expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
    expect(p.locator('#screen .reel-film,.reel-trailer')).to_have_count(0)
    expect(p.locator('#screen iframe')).to_have_attribute('src',BILIBILI+'?bvid='+rows[7]['id']+'&autoplay=1')
    expect(p.frame_locator('#screen iframe').locator('#signal')).to_be_visible()
    assert providers.calls[-1]=='room '+rows[7]['id']
    assert p.evaluate("()=>window.ARENA_ENTRY.platform==='bvideo'")
    count=len(providers.calls)
    p.wait_for_timeout(1500)
    assert len(providers.calls)==count
    report['seat']=True
    p.mouse.move(90,115)
    if p.locator('body.watch-focus').count():p.locator('#watchBack').click()
    if p.locator('#panel').is_visible():p.locator('#close').click()
    p.locator('#exitArena').click()
    lobby(p)
    expect(p.locator('#home')).to_have_attribute('data-reel-mode','basketball')
    expect(p.locator('#screen iframe')).to_have_count(0)
    p.locator('#heroToggle').click()
    p.locator('#tuneId').fill('https://www.bilibili.com/video/BV1G23456XYZ/')
    p.locator('#tuneWatch').click()
    expect(p.locator('#home')).to_be_hidden()
    expect(p.locator('#seatStatus')).to_contain_text('已入座',timeout=14000)
    expect(p.locator('#screen iframe')).to_have_attribute('src',BILIBILI+'?bvid=BV1G23456XYZ&autoplay=1')
    expect(p.locator('.reel-trailer,.reel-film')).to_have_count(0)
    report['tune']=True
    p.mouse.move(90,115)
    if p.locator('body.watch-focus').count():p.locator('#watchBack').click()
    if p.locator('#panel').is_visible():p.locator('#close').click()
    p.locator('#exitArena').click()
    expect(p.locator('#screen video')).to_have_attribute('data-reel-state','paused')
    expect(p.locator('#screen video')).to_have_js_property('paused',True)
    p.locator('#heroToggle').click()
    lobby(p)
    report['rememberTransport']=True

def check_failures(p,providers,report):
    providers.broken=True
    open_menu(p)
    p.locator('#reelSkip').click()
    wait_phase(p,'fallback')
    expect(p.locator('#screen iframe')).to_have_count(0)
    active_base(p)
    assert providers.calls[-1].startswith('HEAD ')
    report['preflightFailure']=True
    providers.broken=False
    open_menu(p)
    mode(p,'auto')
    p.locator('#reelSkip').click()
    expect(p.locator('#screen iframe.reel-film')).to_have_count(1)
    p.context.set_offline(True)
    wait_phase(p,'fallback')
    expect(p.locator('#screen iframe')).to_have_count(0)
    active_base(p)
    open_menu(p)
    p.locator('#reelTrailer').click()
    expect(p.locator('#reelTrailer')).to_have_attribute('aria-checked','true')
    expect(p.locator('#reelHealth')).to_contain_text('已离线')
    p.context.set_offline(False)
    expect(p.locator('#reelGames button')).to_have_count(2,timeout=5500)
    report['reconnected']=True
    mode(p,'river')
    close_menu(p)
    wait_phase(p,'river')
    active_base(p)
    expect(p.locator('#reelNext')).to_be_hidden()
    open_menu(p)
    mode(p,'local')
    expect(p.locator('#reelTrailer')).to_be_disabled()
    expect(p.locator('#reelTabs')).to_be_hidden()
    close_menu(p)
    wait_phase(p,'local')
    lobby(p)
    before=len(providers.calls)
    p.reload(wait_until='domcontentloaded')
    enter_stand(p)
    lobby(p)
    wait_phase(p,'local')
    open_menu(p)
    p.locator('#reelSkip').click()
    wait_phase(p,'local')
    p.wait_for_function("()=>document.querySelector('#screen video').currentTime>=8")
    expect(p.locator('#reelNow')).to_contain_text('篮球')
    p.wait_for_timeout(2000)
    assert len(providers.calls)==before
    report['savedLocalOnly']=True

def exercise(b,url,variant):
    mobile=variant=='single'
    c=b.new_context(viewport={'width':320,'height':670} if mobile else {'width':1390,'height':894},
        locale='zh-CN',timezone_id='Asia/Shanghai',is_mobile=mobile,has_touch=mobile,
        service_workers='block',reduced_motion='no-preference')
    c.add_init_script("""if(self===top){
        const real=Date.now.bind(Date);
        window.testShift=0;
        Date.now=()=>real()+window.testShift;
    }""")
    providers=Providers(variant)
    c.route('**/*',providers.route)
    c.route_web_socket('**/*',lambda ws:ws.close())
    page=c.new_page()
    page.set_default_timeout(10000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)[:132]))
    page.on('crash',lambda _:errors.append('page crash'))
    report=dict(layout='320x670' if mobile else '1390x894')
    try:
        page.goto(url,wait_until='domcontentloaded')
        active_base(page)
        assert not providers.calls,providers.calls
        enter_stand(page)
        rows=check_game(page,providers,report)
        check_seat(page,providers,rows,report)
        check_failures(page,providers,report)
        if not mobile:
            open_menu(page)
            mode(page,'auto')
            page.locator('#reelTrailer').click()
            close_menu(page)
            check_auto_retry(page,providers,rows,report)
        assert not errors and not providers.blocked,(errors,providers.blocked)
        report.update(pageErrors=errors,unexpected=providers.blocked,calendarRounds=providers.rounds)
        print('PASS',variant,report,flush=True)
        return report
    except Exception:
        print('FAILED',variant,report,providers.calls,providers.blocked,errors,flush=True)
        try:page.screenshot(path=TEMP/(variant+'-reel-failure.jpg'),type='jpeg',timeout=3000)
        except Exception:pass
        raise
    finally:
        c.close()

if __name__=='__main__':
    with service() as url,driver() as browser:
        result={k:exercise(browser,u,k) for k,u in [('web',url),('single',SINGLE.as_uri())]}
    (TEMP/'reel.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
