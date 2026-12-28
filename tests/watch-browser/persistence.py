"""Verify resume, personal seats, local-only data and ticket downloads end to end."""
import re
import shutil
import struct
from tempfile import TemporaryDirectory
from playwright.sync_api import expect
from preview import ROOT,TEMP,SINGLE,service,driver,tab,snap,enter_stand

movie=TEMP/'private-test-观赛片源.mp4'
shutil.copyfile(ROOT/'dist/assets/arena.mp4',movie)
def run(browser, url, label, w, h,profile=None):
    page=tab(browser,w,h,w<600,profile=profile)
    leaks=[]
    def posted(req):
        if req.method=='POST' and (movie.name in req.url+(req.post_data or '') or len(req.post_data_buffer or b'')>20000):
            leaks.append('sensitive data')
    page.on('request',posted)
    def status(seat=''):
        expect(page.locator('#seatStatus')).to_have_text(re.compile(seat+'.*已入座'),timeout=15000)
    # Keep the single file's strict CSP. Playwright wait_for_function
    # internally uses eval(), while the driver can inspect individual values.
    def until(expression,arg=None):
        for _ in range(120):
            if page.evaluate(expression,arg):return
            page.wait_for_timeout(75)
        raise AssertionError(expression)
    def home():
        page.goto(url,wait_until='domcontentloaded')
        enter_stand(page)
        until("document.querySelector('#screen video[data-lobby=true]')?.currentTime>0")
        expect(page.locator('#heroAudio')).to_be_hidden()
        expect(page.locator('#tuneId')).to_have_value('')
    def select():
        page.locator('#localFilm').set_input_files(movie)
        until("document.querySelector('#screen video[data-film=file]')?.readyState>=2")
    def video():
        return page.locator('#screen video')
    def pause():
        if not video().evaluate("v=>v.paused"):
            page.locator('#standTransport [data-transport=play]').click()
        until("document.querySelector('#screen video').paused")
    def seek(t):
        page.locator('#seekFilm').evaluate("(e,t)=>{e.value=t;e.dispatchEvent(new Event('input'))}",t)
        until("t=>{const v=document.querySelector('#screen video');return !v.seeking&&Math.abs(v.currentTime-t)<.1}",arg=t)
    try:
        home()
        if url.startswith('file:'):
            expect(page.locator('#quickGuide')).to_be_visible()
            expect(page.locator('#homeScheduleBtn')).to_be_hidden()
        else:
            expect(page.locator('#homeScheduleBtn')).to_be_visible()
            page.locator('#homeScheduleBtn').click()
            expect(page.locator('#guideChannels [data-channel]')).to_have_count(5)
            expect(page.locator('#retryFixtures')).to_be_visible()
            page.keyboard.press('Escape')
            if w>=1200:
                expect(page.locator('#quickGuide')).to_be_visible()
            else:
                page.locator('#homeMore').click()
                page.locator('#homeTools [data-guide]').click()
                expect(page.locator('#standGuide')).to_be_visible()
                page.keyboard.press('Escape')
        page.locator('button[data-hall=football]').click()
        page.locator('[data-capacity="6"]').click()
        page.locator('#pickStart').click()
        page.locator('#seatMap [data-seat=B05]').click()
        status('B05')
        until("localStorage.getItem('stand.seat.6')==='B05'")
        expect(video()).to_have_attribute('data-lobby','true')
        expect(page.locator('#standTransport')).to_be_hidden()
        page.locator('#sourceSwitch').click()
        page.locator('#roomReplay').click()
        until("document.querySelector('#screen video[data-film=stand]:not([data-lobby=true])')?.readyState>=2")
        expect(page.locator('#standTransport')).to_be_visible()
        status('B05')
        page.locator('#sourceSwitch').click()
        select()
        status('B05')
        pause()
        seek(9.2)
        page.locator('#saveMoment').click()
        page.locator('#saveMoment').click()
        page.locator('#openMoments').click()
        expect(page.locator('#momentList div')).to_have_count(1)
        expect(page.locator('#momentList')).to_contain_text('00:09')
        snap(page,label+'-ticket')
        with page.expect_download() as event:page.locator('#saveTicket').click()
        download=event.value
        assert 'B05' in download.suggested_filename,download.suggested_filename
        output=TEMP/(label+'-ticket.png')
        download.save_as(output.with_name(label+'-original.png'))
        chunk=download.path().read_bytes()
        assert chunk[:8]==b'\x89PNG\r\n\x1a\n' and struct.unpack('>II',chunk[16:24])==(1440,548)
        page.keyboard.press('Escape')
        page.locator('#exitArena').click()
        assert movie.name not in page.evaluate('JSON.stringify(localStorage)')
        home()
        expect(page.locator('#home')).to_have_attribute('data-reel-mode','local')
        expect(page.locator('button[data-hall=football]')).to_have_attribute('aria-pressed','true')
        expect(page.locator('[data-capacity="6"]')).to_have_attribute('aria-pressed','true')
        if profile is not None:
            # Quit completely after reloading. The restarted browser must
            # recover preferences and positions without an initialization script.
            assert not (leaks or page.blocked or page.problems),(leaks,page.blocked,page.problems)
            page.context.close()
            page=tab(browser,w,h,w<600,profile=profile,reopen=True)
            page.on('request',posted)
            home()
            expect(page.locator('#home')).to_have_attribute('data-reel-mode','local')
            until("localStorage.getItem('stand.seat.6')==='B05'")
        expect(page.locator('button[data-hall=football]')).to_have_attribute('aria-pressed','true')
        expect(page.locator('[data-capacity="6"]')).to_have_attribute('aria-pressed','true')
        select()
        expect(page.locator('#resumeFilm')).to_contain_text('00:09')
        pos=video().evaluate('v=>v.currentTime')
        assert 9.1<=pos<12,pos
        status('B05')
        snap(page,label+'-resume',80)
        page.locator('#resumeFilm button').click()
        assert video().evaluate('v=>v.currentTime')<1
        pause()
        page.locator('#openMoments').click()
        expect(page.locator('#momentList div')).to_have_count(1)
        page.locator('#momentList button').first.click()
        until("()=>{const v=document.querySelector('#screen video');return !v.paused&&v.currentTime>=7.1&&v.currentTime<=8.6}")
        pause()
        page.locator('#openMoments').click()
        page.locator('#momentList button').last.click()
        expect(page.locator('#momentList div')).to_have_count(0)
        page.keyboard.press('Escape')
        seek(21)
        page.locator('#exitArena').click()
        select()
        status('B05')
        expect(page.locator('#resumeFilm')).to_be_hidden()
        assert video().evaluate('v=>v.currentTime')<6.5
        page.locator('#openMoments').click()
        expect(page.locator('#momentList div')).to_have_count(0)
        page.keyboard.press('Escape')
        page.locator('#exitArena').click()
        page.locator('#homeMore').click()
        page.locator('#homeCompanionBtn').click()
        page.locator('#acInput').fill('怎么换座？')
        page.locator('#acInput').press('Enter')
        expect(page.locator('#acLog')).to_contain_text('座位图')
        expect(page.locator('#companionPanel [data-page=api]')).to_be_hidden()
        snap(page,label+'-cat',100)
        assert not (leaks or page.blocked or page.problems),(leaks,page.blocked,page.problems)
        print('PASS',label, 'B05, resume',round(pos,2),'restart, mark, jump, delete, finish, no leaks, PNG',len(chunk), flush=True)
    except BaseException:
        snap(page,label+'-failure',80)
        print(page.evaluate('document.body.innerText.slice(0,400)'))
        raise
    finally:page.context.close()

if __name__=='__main__':
    with service() as url,driver() as browser:
        assert SINGLE.is_file(),SINGLE
        for prefix,site in [('web',url),('file',SINGLE.as_uri())]:
            for w,h in [(1440,900),(390,844)]:
                if prefix=='file':
                    with TemporaryDirectory(prefix='stand-prefs-') as profile:
                        run(browser,site,prefix+str(w),w,h,profile)
                else:
                    run(browser,site,prefix+str(w),w,h)

