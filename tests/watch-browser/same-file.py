from preview import *
import shutil, math, re
from playwright.sync_api import expect
folder=sys.argv[1] if len(sys.argv)>1 else 'pair'
film=ROOT/'dist/assets/arena.mp4'
good=TEMP/'privateMovie-Cypress.mp4';bad=TEMP/'differentFile-rejected.mp4'
shutil.copyfile(film,good)
with bad.open('wb') as f:f.write(good.read_bytes()+b'\x00'*80)
with service() as url,driver() as b:
    a=tab(b);b2=tab(b,390,844,True);c=tab(b,1000,720)
    clients=[a,b2,c]
    names=['host','phone','guest']
    errors=[]
    for p,n in zip(clients,names):
        def handle(r,n=n):
            if r.method=='POST' and (any(s in r.url+(r.post_data or '') for s in [good.name,bad.name,'Cypress']) or len(r.post_data_buffer or b'')>20000): errors.append('leak? '+n)
            if 'action=playback' in r.url or 'action=source' in r.url: print(n,r.url.split('action=')[-1][-145:],flush=True)
        p.on('request',handle)
        p.on('pageerror',lambda e:print('Error!',e.stack[:240],flush=True))
        p.set_default_timeout(7500)
    def shot(p,name,delay=140):snap(p,folder+'/'+name,delay)
    def vid(p):return p.locator('#screen video')
    def values(p):return vid(p).evaluate('(v)=>[v.paused,v.currentTime,v.duration,v.dataset.film,v.muted]')
    def seat(p):expect(p.locator('#seatStatus')).to_have_text(re.compile('已入座'),timeout=12500)
    def settled(ps,paused,when=None,tolerance=.45):
        for i in range(36):
            v=[values(p) for p in ps]
            if all(isinstance(x[2],(float,int)) and math.isfinite(x[2]) and x[2]>0 and x[0]==paused and abs(x[1]-(when if when!=None else v[0][1]))<=tolerance for x in v):
                print('sync OK',v,flush=True);return
            a.wait_for_timeout(160)
        raise AssertionError(v)
    def play(p):p.locator('#standTransport [data-transport=play]').click()
    def source(p):p.locator('#sourceSwitch').click()
    def change(p,f):p.locator('#copyInput').set_input_files(f)
    try:
        a.goto(url,wait_until='domcontentloaded')
        enter_stand(a)
        a.locator('[data-hall=football]').click()
        a.locator('#friendsStart').click()
        a.locator('#createFriends').click()
        expect(a.locator('#standCode')).to_be_visible()
        code=a.locator('#standCode').text_content();link=a.locator('#inviteLink').input_value()
        assert link.endswith('#join='+code)
        shot(a,'invite')
        a.locator('#readyWatch').click()
        b2.goto(url,wait_until='domcontentloaded')
        enter_stand(b2)
        b2.locator('#friendsStart').click()
        b2.fill('#codeValue',code.lower())
        b2.locator('#codeEntry button').click()
        for p in [a,b2]:seat(p)
        assert a.locator('#seatStatus').text_content()!=b2.locator('#seatStatus').text_content()
        settled([a,b2],False)
        play(a);settled([a,b2],True)
        shot(b2,'before')
        source(a);shot(a,'source')
        a.locator('#startCopy').click()
        change(a,good)
        expect(b2.locator('#chooseCopy')).to_be_visible(timeout=8000)
        expect(a.locator('#screen [data-film=file]')).to_be_visible()
        assert values(a)[0]
        expect(a.locator('#copyReady')).to_have_text('1/2 就绪')
        shot(b2,'ready')
        b2.locator('#chooseCopy').click()
        change(b2,bad)
        expect(b2.locator('#copyProblem')).to_have_text(re.compile('不符'))
        shot(b2,'reject')
        change(b2,good)
        expect(b2.locator('#screen [data-film=file]')).to_be_visible()
        settled([a,b2],True,0)
        for p in [a,b2]:expect(p.locator('#copyReady')).to_have_text('2/2 就绪')
        play(a); a.wait_for_timeout(750)
        settled([a,b2],False)
        c.goto(link,wait_until='domcontentloaded')
        c.locator('#chooseCopy').click()
        change(c,good)
        expect(c.locator('#screen [data-film=file]')).to_be_visible()
        seat(c)
        settled(clients,False)
        for p in clients:expect(p.locator('#copyReady')).to_have_text('3/3 就绪')
        play(a);settled(clients,True)
        a.locator('#seekFilm').evaluate("e=>{e.value=13.0;e.dispatchEvent(new Event('input'))}")
        settled(clients,True,13,.13)
        for p in [b2,c]:assert p.locator('#seekFilm').is_disabled() and p.locator('#standTransport [data-transport=play]').is_disabled()
        shot(a,'watch');shot(b2,'watchphone')
        b2.locator('#watchNow').click()
        state=values(b2)[4]
        b2.locator('#watchAudio').click()
        assert values(b2)[4]!=state
        b2.locator('#watchBack').click()
        settled(clients,True,13,.13)
        a.locator('#seekFilm').evaluate("e=>{e.value=21.5;e.dispatchEvent(new Event('input'))}")
        play(a)
        a.wait_for_timeout(1200)
        settled(clients,True,22,.1)
        source(a);a.locator('#roomReplay').click()
        for p in clients: expect(p.locator('#screen [data-film=stand]')).to_be_visible()
        settled(clients,False)
        for p in clients:expect(p.locator('#copyReady')).to_be_hidden()
        b2.locator('#chatToggle').click();b2.fill('#msg','一起看台');b2.locator('#msg').press('Enter')
        expect(a.locator('#messages')).to_contain_text('一起看台')
        a.locator('#exitArena').click()
        for p in [b2,c]:expect(p.locator('#failureTitle')).to_have_text('这场同看已结束')
        shot(b2,'ended')
        b2.locator('#chooseRoom').click()
        b2.locator('#friendsStart').click();b2.fill('#codeValue',code);b2.locator('#codeEntry button').click()
        expect(b2.locator('#failureTitle')).to_have_text('没找到这间好友房')
        for p in clients:
            assert not p.problems,p.problems
            assert not p.blocked,p.blocked
        assert not errors,errors
        print('PASS Sync, seek, late join, wrong file, room end, captions, privacy',flush=True)
    except:
        for p,n in zip(clients,names):
            if p.url!='about:blank':
                shot(p,'failure-'+n)
                print(n,p.evaluate('document.body.innerText.slice(0,300)'),flush=True)
        raise

