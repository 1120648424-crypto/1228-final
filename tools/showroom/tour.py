"""Capture the original GRANDSTAND interface, hall and film at 30 fps.

Use --stride 15 for a storyboard, or omit it to render every frame. The only
clock controls are Playwright's animation clock and advancing the local video
by one frame. All visible objects, menu states, seats and avatars belong to
the real application. Other tabs join over a local room service.
"""
from pathlib import Path
import argparse
from datetime import datetime,timezone,timedelta
import json
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'tests'/'watch-browser'))
from preview import service,driver,tab
from photos import nickname,seated,launch,press,pick,check_lobby

FPS=30
LEAD=3*FPS
FRAMES=36*FPS
CHAPTERS=[(0,'入场片')]+[(i+LEAD,title) for i,title in [
    (0,'选择直播平台'),(87,'选台与投屏'),(200,'从过道走到座位'),(366,'和好友同看'),
    (517,'搞怪动作与快捷语音'),(591,'一起为主队欢呼'),(679,'调暗厅灯'),(832,'留一张纪念票')
]]
def click(page,target):
    # Playwright's actionability checks rely on an advancing page clock.
    # Use the DOM activation after checking the same button is actually visible.
    page.locator(target).evaluate("""el=>{
      if(el.disabled||!el.getClientRects().length)throw Error('不可操作 '+el.id);
      el.click()
    }""")
def hover(page,target):
    r=page.locator(target).bounding_box()
    if not r:raise RuntimeError('未找到 '+target)
    page.mouse.move(r['x']+r['width']/2,r['y']+r['height']/2)
def movieset(p,t):
    p.evaluate("""async time=>{
      const v=document.querySelector('#screen video');
      if(!v||v.readyState<1||v.error)throw Error('回放未加载');
      if(v.paused)await v.play();
      if(!v.dataset.through){
        // Chromium permits keeping a playing video parked between captured
        // frames. On other engines slow it down before the precise seek.
        try{ v.playbackRate=0 }catch{ v.playbackRate=.0625 }
        v.dataset.through='1';
      }
      await new Promise(resolve=>{
        v.addEventListener('seeked',resolve,{once:true});
        v.currentTime=time;
      });
      // Freeze only transient CSS animation clocks alongside the simulated
      // application time, so comments glide at their normal speed in playback.
      const now=performance.now();
      for(const a of document.getAnimations()){
        if(!a.animationName)continue;
        if(a.__take===undefined){
          a.__take=now;
          a.pause();
        }
        if(a.playState==='finished')continue;
        const elapsed=now-a.__take;
        if(elapsed>=a.effect.getComputedTiming().endTime){a.finish();continue}
        a.currentTime=elapsed;
      }
    }""",t)
def clock_boot(browser,url):
    p=tab(browser,1536,864,False,dpr=1.25)
    p.set_default_timeout(14000)
    start=datetime.now(timezone.utc).replace(microsecond=0)
    p.clock.install(time=start)
    p.clock.pause_at(start+timedelta(seconds=12))
    p.goto(url,wait_until='domcontentloaded')
    for _ in range(75):
        p.clock.run_for(32)
        p.wait_for_timeout(50)
        if p.evaluate("!!document.querySelector('#screen video')?.videoWidth"):break
    else:raise RuntimeError('大厅回放未开始')
    p.clock.run_for(280)
    click(p,'#enterStand')
    p.clock.run_for(1320)
    check_lobby(p)
    p.evaluate('document.fonts.ready')
    click(p,'#homeRoleBtn')
    p.fill('#nickname','南风')
    click(p,'#nicknameForm button')
    click(p,'#teamPanel .dismiss')
    p.mouse.click(30,25)
    p.clock.run_for(600)
    click(p,'#homeMore')
    click(p,'#showOpening')
    p.clock.run_for(150)
    assert p.locator('#standOpening').is_visible()
    return p

def wait_until(p,condition,cycles=160):
    for _ in range(cycles):
        if p.evaluate(condition):return
        p.clock.run_for(50)
        p.wait_for_timeout(24)
    raise RuntimeError(condition+' '+p.evaluate("document.body.innerText.slice(0,310)"))

def add_company(b,p,url):
    click(p,'#createFriends')
    wait_until(p,"document.getElementById('shareRoom').hidden===false")
    code=p.locator('#standCode').inner_text()
    assert len(code)==6
    click(p,'#readyWatch')
    wait_until(p,"document.getElementById('seatStatus').textContent.includes('已入座')")
    guests=[]
    for name,size in [('小满',(390,844)),('山海',(1040,740))]:
        g=launch(b,url,*size)
        nickname(g,name)
        press(g,'#friendsStart')
        g.fill('#codeValue',code)
        press(g,'#codeEntry button')
        seated(g)
        guests.append(g)
        p.clock.run_for(150)
    pick(guests[1],'C05')
    wait_until(p,"document.querySelector('#presence').textContent==='3 / 16 人'")
    p.clock.run_for(4800)
    p.wait_for_timeout(130)
    for g in guests:press(g,'#chatToggle')
    return guests

def say(g,message):
    g.fill('#msg',message)
    g.locator('#msg').press('Enter')
def book(p):
    click(p,'#saveMoment')
def when(i):
    # Keep the video clock moving forward through the ticket and the dolly.
    # The seated house reel has a separate timeline.
    if i<158:return .008+(i+LEAD)/FPS
    if i<366:return 16.38+(i-158)/FPS
    if i<409:return 4.73+(i-366)/FPS
    if i<527:return 16.5+(i-380)/FPS
    if i<679:return .13+(i-527)/FPS
    if i<935:return 7.20+(i-679)/FPS
    return 13.92+(i-935)/FPS
def film(browser,url,args):
    p=clock_boot(browser,url)
    visitors=[]
    folder=args.directory.resolve()
    folder.mkdir(parents=True,exist_ok=False)
    (folder/'frames').mkdir()
    states=[]
    t=0
    frames=[]
    for frame in range(FRAMES):
        i=frame-LEAD
        stamp=round((frame+1)*1000/FPS)
        p.clock.run_for(stamp-t)
        t=stamp
        if i==-86:click(p,'#entryAudio')
        if i==-53:hover(p,'#enterStand')
        if i==-34:click(p,'#enterStand')
        if i==0:check_lobby(p)
        if i==42:hover(p,'#tuneShortcuts [data-tune=cctv]')
        if i==51:click(p,'#tuneShortcuts [data-tune=cctv]')
        if i==79:hover(p,'#liveStart')
        if i==87:click(p,'#liveStart')
        if i==126:hover(p,'#liveDirectory a:nth-child(5)')
        if i==151:
            click(p,'#startLive [data-close]')
            # The catalogue demonstrates the actual CCTV-5 address. Leave it
            # unselected for the walk to E04 so the same film keeps playing.
            assert p.locator('#tuneId').input_value()=='cctv5'
            click(p,'#tuneShortcuts [data-tune=huya]')
            assert not p.locator('#tuneId').input_value()
        if i==158:click(p,'[data-hall=football]')
        if i==187:hover(p,'#pickStart')
        if i==200:
            click(p,'#pickStart')
            assert p.locator('#screen video[data-lobby]').count()==1
            wait_until(p,"document.querySelector('#seatMap[open] [data-seat=E04]:not(:disabled)')!==null")
        if i==224:hover(p,'#seatMap [data-seat=E04]')
        if i==247:click(p,'#seatMap [data-seat=E04]')
        if i==248:p.mouse.move(6,58)
        if i==319:
            assert 'E04 · 已入座' in p.locator('#seatStatus').text_content(),p.locator('#seatStatus').text_content()
        if i==327:click(p,'#viewToggle')
        if i==366:
            click(p,'#exitArena')
            click(p,'[data-hall=esports]')
            click(p,'#tuneShortcuts [data-tune=huya]')
            click(p,'#friendsStart')
        if i==409:
            visitors=add_company(browser,p,url)
            if p.locator('#viewToggle').get_attribute('aria-pressed')!='true':click(p,'#viewToggle')
            click(p,'#openSeatMap')
        if i==454:click(p,'#closeSeatMap')
        if i==463:
            click(p,'#fanToggle');click(p,'[data-tab-f=social]')
            wait_until(p,"document.getElementById('fPeople').textContent.includes('小满')")
        if i==516:click(p,'#fanPanel .dismiss')
        if i==517:click(p,'#extraReactions')
        if i==521:say(visitors[0],'南风，快看右边！')
        if i==530:hover(p,'#reactionMenu [data-type=dance]')
        if i==544:click(p,'#reactionMenu [data-type=dance]')
        if i==540:say(visitors[1],'这球漂亮！')
        if i==550:hover(p,'#voiceShortcuts button:nth-child(2)')
        if i==557:click(p,'#voiceShortcuts button:nth-child(2)')
        if i==578:hover(p,'button[data-type=cheer]')
        if i==591:click(p,'button[data-type=cheer]')
        if i==609:book(p)
        if i==652:p.mouse.move(6,58)
        if i==679:
            r=p.locator('#dimStand').bounding_box()
            p.mouse.click(r['x']+r['width']/2,r['y']+r['height']/2)
        if i==809:assert p.is_visible('#wakeStand'),p.evaluate("([document.body.className,document.activeElement.id,document.querySelector(':focus-visible')?.id])")
        if i==832:
            p.mouse.move(261,133);p.keyboard.press('Escape')
        if i==837:book(p)
        if i==857:click(p,'#openMoments')
        if i==935:
            click(p,'#momentPanel [data-close]');click(p,'#exitArena');p.mouse.click(32,30)
        if i in (366,935):
            wait_until(p,"document.querySelector('#screen video')?.readyState>=2")
            check_lobby(p)
        if i==935:click(p,'#reelNext')
        capture=frame%args.stride==0
        if not capture:continue
        movieset(p,when(i))
        if p.problems or p.blocked:raise RuntimeError([p.problems,p.blocked])
        f='frames/%04d.jpg'%frame
        p.screenshot(path=folder/f,type='jpeg',quality=96,timeout=18000)
        frames.append(f)
        if i%30==0:
            data=p.evaluate("""()=>{
              const v=document.querySelector('#screen video');
              return {time:v?.currentTime, rate:v?.playbackRate,signal:v?.dataset.lobby?'本地混剪':v?'项目内置节目':'官方频道投屏引导', room:window.ARENA_ENTRY?.mode || '大厅',
               seat:document.querySelector('#seatStatus')?.textContent, comments:document.querySelectorAll('.danmu').length,
               overlay:document.querySelector('dialog[open],aside:not([hidden]),:popover-open')?.id||'',
               light:document.body.classList.contains('dim-quiet')};
            }""")
            print(frame,data,flush=True)
            states.append([frame,data])
    (folder/'frames.txt').write_text('\n'.join(frames)+'\n',encoding='utf8')
    (folder/'details.json').write_text(json.dumps({'fps':FPS,'frames':len(frames),'chapters':CHAPTERS,'states':states},ensure_ascii=False,indent=2),encoding='utf8')
    for page in [*visitors,p]:
        assert not page.problems and not page.blocked,(page.problems,page.blocked)
        page.context.close()
    print('PASS',len(frames),'screenshots',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--stride',type=int,default=1)
    args=parser.parse_args()
    with service() as url,driver() as b:film(b,url,args)

