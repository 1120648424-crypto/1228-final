"""Reproduce real product screenshots using isolated viewers and the built-in programme."""
import argparse
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'tests'/'watch-browser'))
from preview import service,driver,tab,enter_stand
from playwright.sync_api import expect


def found(p,s):return p.locator(s)
def press(p,s):found(p,s).click()
def seated(p):expect(found(p,'#seatStatus')).to_contain_text('已入座',timeout=14000)
def frame(p,seconds):
    found(p,'#screen video').evaluate("""async (v,t)=>{
      v.playbackRate=1;
      if(v.paused)await v.play();
      await new Promise(resolve=>{
        v.addEventListener('seeked',resolve,{once:true});
        v.currentTime=t;
      });
    }""",seconds)
    p.wait_for_timeout(65)
def nickname(p,name):
    press(p,'#homeRoleBtn')
    found(p,'#nickname').fill(name)
    press(p,'#nicknameForm button')
    press(p,'#teamPanel .dismiss')
def shoot(p,name,delay=90,time=None):
    if delay:p.wait_for_timeout(delay)
    if time!=None:frame(p,time)
    assert not p.blocked and not p.problems,(p.problems,p.blocked)
    p.screenshot(path=out/(name+'.jpg'),type='jpeg',quality=94,timeout=20000)
    print(name,flush=True)
def pick(p,label):
    press(p,'#openSeatMap')
    press(p,'#seatMap button[data-seat='+label+']')
    expect(found(p,'#seatStatus')).to_contain_text(label+' · 已入座',timeout=15000)
def check_lobby(p):
    # preview.tab selects the local reel before navigation. Refuse a capture
    # if a player overlay or a different source has replaced our local cut.
    found(p,'#screen video').evaluate("""v=>{
      if(localStorage.getItem('stand.reel.mode.v1')!=='local' ||
         v.dataset.lobby!=='true' || v.dataset.reelPhase!=='local' ||
         v.videoWidth!==1920 || v.videoHeight!==1080 || !v.muted ||
         v.currentSrc!==new URL('./assets/welcome.mp4',location.href).href ||
         document.querySelector('#screen iframe'))throw Error('大厅须播放本地 1080p 混剪');
    }""")
def launch(b,url,width,height,dpr=1,entry=None):
    p=tab(b,width,height,width<520,dpr=dpr)
    p.set_default_timeout(12000)
    p.goto(url,wait_until='domcontentloaded')
    p.wait_for_function("document.querySelector('#screen video')?.currentTime>.18")
    if entry:
        expect(found(p,'#screen video')).to_have_attribute('data-reel-phase','opening')
        shoot(p,entry,0,.018)
    enter_stand(p)
    check_lobby(p)
    return p
def mobile_lobby(b,url):
    phone=launch(b,url,390,844,2,'mobile-entry')
    shoot(phone,'mobile-lobby',520,8.45)
    return phone

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--lobby-only',action='store_true',help='Refresh the entrance and lobby without reshooting seated viewers.')
    args=parser.parse_args()
    out=args.output.resolve()
    out.mkdir(parents=True,exist_ok=False)
    with service() as url,driver() as b:
        a=launch(b,url,1600,1000,entry='entry')
        shoot(a,'lobby',680,4.06)
        press(a,'#liveStart')
        shoot(a,'channels',320,5.01)
        press(a,'#startLive [data-close]')
        press(a,'button[data-hall=football]')
        shoot(a,'football',220,19.48)
        press(a,'button[data-hall=basketball]')
        press(a,'button[data-capacity="6"]')
        shoot(a,'club',230,8.48)
        if args.lobby_only:
            a.context.close()
            mobile_lobby(b,url).context.close()
            sys.exit(0)
        press(a,'button[data-hall=esports]')
        press(a,'button[data-capacity="16"]')
        nickname(a,'南风')
        press(a,'#friendsStart')
        shoot(a,'private',300,2.1)
        press(a,'#createFriends')
        expect(found(a,'#standCode')).to_be_visible()
        code=found(a,'#standCode').inner_text()
        press(a,'#readyWatch')
        seated(a)
        phone=mobile_lobby(b,url)
        nickname(phone,'小满')
        press(phone,'#friendsStart')
        phone.fill('#codeValue',code)
        press(phone,'#codeEntry button')
        seated(phone)
        expect(found(a,'#presence')).to_have_text('2 / 16 人')
        c=launch(b,url,1024,690)
        nickname(c,'山海')
        c.goto(url+'#join='+code)
        seated(c)
        pick(c,'C05')
        expect(found(a,'#presence')).to_have_text('3 / 16 人')
        a.wait_for_timeout(3400)
        shoot(a,'friends',250,2.16)
        shoot(phone,'mobile-seat',50)
        press(a,'#openSeatMap')
        shoot(a,'seats',320)
        press(a,'#closeSeatMap')
        press(a,'#fanToggle')
        press(a,'[data-tab-f=social]')
        expect(found(a,'#fPeople')).to_contain_text('小满')
        shoot(a,'clubhouse',430)
        press(a,'#fanPanel .dismiss')
        for visitor,message in [(phone,'南风，看右边！'),(c,'这球漂亮！')]:
            press(visitor,'#chatToggle')
            visitor.fill('#msg',message)
            visitor.locator('#msg').press('Enter')
            expect(found(a,'#messages')).to_contain_text(message)
        press(a,'#chatToggle')
        a.fill('#msg','一起给他们加油！')
        a.locator('#msg').press('Enter')
        shoot(a,'chat',540,2.1)
        press(a,'#chatClose')
        a.wait_for_timeout(1400)
        press(a,'button[data-type=cheer]')
        shoot(a,'wave',560,2.18)
        # Capture the actual shortcut panel, gesture tray and first-person rig.
        press(a,'#extraReactions')
        shoot(a,'gags',260,3.05)
        a.keyboard.press('Escape')
        press(a,'#browsePhrases')
        press(a,'#phraseFilters [data-filter=voice]')
        shoot(a,'voices',260,3.46)
        a.keyboard.press('Escape')
        if a.locator('#viewToggle').get_attribute('aria-pressed')=='true':press(a,'#viewToggle')
        a.wait_for_timeout(560)
        press(a,'#smokeAction')
        shoot(a,'gesture',920,4.1)
        a.wait_for_timeout(2450)
        if a.locator('#viewToggle').get_attribute('aria-pressed')!='true':press(a,'#viewToggle')
        for visitor in [phone,c]:
            if visitor.locator('#chatPanel').is_visible():press(visitor,'#chatClose')
        a.wait_for_timeout(1800)
        expect(found(a,'#chatPanel')).to_be_hidden()
        press(a,'#dimStand')
        expect(found(a,'#wakeStand')).to_be_visible(timeout=7800)
        shoot(a,'lights',570,11.9)
        a.mouse.move(116,155)
        a.keyboard.press('Escape')
        press(a,'#standTransport [data-transport=play]')
        for t in (2.3,11.8,19.2):
            a.locator('#seekFilm').evaluate("(e,t)=>{e.value=t;e.dispatchEvent(new Event('input'))}",t)
            press(a,'#saveMoment')
        press(a,'#openMoments')
        shoot(a,'ticket',330)
        with a.expect_download() as event:press(a,'#saveTicket')
        event.value.save_as(out/'ticket.png')
        for p in (c,phone,a):
            assert not p.problems and not p.blocked,(p.problems,p.blocked)
            p.context.close()

